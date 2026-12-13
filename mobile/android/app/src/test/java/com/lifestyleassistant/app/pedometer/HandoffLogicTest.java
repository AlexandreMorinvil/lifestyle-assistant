package com.lifestyleassistant.app.pedometer;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.TimeZone;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/**
 * JVM unit tests for {@link HandoffLogic} (durable snapshot sequencing, idempotent crash replay,
 * generation suppression after day clear, epoch transitions, and shared Move fixture parity).
 */
public class HandoffLogicTest {

    @Test
    public void dateConversionsRoundTripAndRejectMalformedKeys() {
        assertEquals("2026-06-10", HandoffLogic.dateIntToKey(20260610));
        assertEquals(20260610, HandoffLogic.dateKeyToInt("2026-06-10"));
        assertEquals(-1, HandoffLogic.dateKeyToInt("not-a-date"));
        assertEquals(-1, HandoffLogic.dateKeyToInt("2026-13-01"));
        assertEquals(-1, HandoffLogic.dateKeyToInt(null));
    }

    @Test
    public void durableHandoffIsMonotonicAndReplaysIdempotentlyUntilAcked() {
        HandoffLogic logic = new HandoffLogic();

        HandoffLogic.DayEntry s1 = logic.recordSnapshot(20260610, 1, 500, 300_000L, "complete", "UTC", "2026-06-10T09:00:00Z");
        HandoffLogic.DayEntry s2 = logic.recordSnapshot(20260610, 1, 1200, 720_000L, "complete", "UTC", "2026-06-10T09:10:00Z");
        // Lower value in same epoch/generation must never regress cumulative measured steps
        HandoffLogic.DayEntry s3 = logic.recordSnapshot(20260610, 1, 900, 500_000L, "complete", "UTC", "2026-06-10T09:11:00Z");

        assertEquals(1L, s1.seq);
        assertEquals(2L, s2.seq);
        assertEquals(3L, s3.seq);
        assertEquals(1200, s3.measuredSteps);
        assertEquals(720_000L, s3.activeDurationMs);

        // Drain before ack (simulating crash before acknowledgeSnapshots): second drain returns the same snapshot
        List<HandoffLogic.DayEntry> firstDrain = logic.drainPending(0L);
        List<HandoffLogic.DayEntry> replayDrain = logic.drainPending(0L);
        assertEquals(1, firstDrain.size());
        assertEquals(1, replayDrain.size());
        assertEquals(3L, replayDrain.get(0).seq);
        assertEquals(1200, replayDrain.get(0).measuredSteps);

        // Acknowledge up to seq 3 -> pending queue empties cleanly
        assertEquals(1, logic.acknowledge(3L));
        assertTrue(logic.drainPending(0L).isEmpty());

        // Subsequent step increments advance seq past ackedSeq and drain again
        HandoffLogic.DayEntry s4 = logic.recordSnapshot(20260610, 1, 1500, 900_000L, "complete", "UTC", "2026-06-10T09:20:00Z");
        assertEquals(4L, s4.seq);
        List<HandoffLogic.DayEntry> nextDrain = logic.drainPending(3L);
        assertEquals(1, nextDrain.size());
        assertEquals(1500, nextDrain.get(0).measuredSteps);
    }

    @Test
    public void mirrorDayClearAdvancesGenerationWipesMeasuredAndSuppressesOldPending() {
        HandoffLogic logic = new HandoffLogic();
        logic.recordSnapshot(20260610, 1, 2400, 1_440_000L, "complete", "UTC", "2026-06-10T11:00:00Z");
        assertEquals(1, logic.drainPending(0L).size());

        int newGen = logic.mirrorDayClear(20260610, 1, "2026-06-10T11:05:00Z");
        assertEquals(1, newGen);
        assertTrue("Cleared day must not emit unacked old-generation snapshots", logic.drainPending(0L).isEmpty());

        HandoffLogic.DayEntry cleared = logic.getDay(20260610);
        assertNotNull(cleared);
        assertEquals(1, cleared.generation);
        assertEquals(0, cleared.measuredSteps);
        assertEquals(0L, cleared.activeDurationMs);

        // Resuming after clear emits new generation 1 snapshots cleanly
        HandoffLogic.DayEntry resumed = logic.recordSnapshot(20260610, 1, 300, 180_000L, "complete", "UTC", "2026-06-10T12:00:00Z");
        assertEquals(1, resumed.generation);
        assertEquals(300, resumed.measuredSteps);
    }

    @Test
    public void midnightAndRebootFixtureRebaselinesWithoutLosingDaySubtotal() throws Exception {
        InputStream stream = getClass().getClassLoader().getResourceAsStream("move/midnight-and-reboot.json");
        assertNotNull("Expected shared fixture move/midnight-and-reboot.json on test classpath", stream);
        String json = new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        JSONObject fixture = new JSONObject(json);
        JSONArray seq = fixture.getJSONArray("hardwareSensorSequence");
        assertTrue("Fixture should specify hardwareSensorSequence", seq.length() >= 5);

        TimeZone tz = TimeZone.getTimeZone(fixture.getString("zone"));
        Map<Integer, int[]> hourlyByDate = new HashMap<>();
        Map<Integer, long[]> durByDate = new HashMap<>();
        StepAccumulator.Storage memStorage = new StepAccumulator.Storage() {
            @Override
            public void addHourlyDelta(int dateInt, int hour, long deltaSteps, long deltaDurationMs) {
                ensureDayRows(dateInt);
                hourlyByDate.get(dateInt)[hour] += (int) deltaSteps;
                durByDate.get(dateInt)[hour] += deltaDurationMs;
            }

            @Override
            public void ensureDayRows(int dateInt) {
                hourlyByDate.computeIfAbsent(dateInt, k -> new int[24]);
                durByDate.computeIfAbsent(dateInt, k -> new long[24]);
            }

            @Override
            public void pruneZeroStepPastDays(int todayDateInt) {
            }

            @Override
            public StepAccumulator.DaySnapshot loadDay(int dateInt) {
                int[] s = hourlyByDate.get(dateInt);
                long[] d = durByDate.get(dateInt);
                return s != null && d != null ? new StepAccumulator.DaySnapshot(dateInt, s, d) : null;
            }
        };

        long firstWallMs = Instant.parse(seq.getJSONObject(0).getString("timestamp")).toEpochMilli();
        StepAccumulator accumulator = new StepAccumulator(memStorage, null, firstWallMs, tz);
        HardwareStepProcessor hw = new HardwareStepProcessor();
        HandoffLogic handoff = new HandoffLogic();

        for (int i = 0; i < seq.length(); i++) {
            JSONObject step = seq.getJSONObject(i);
            long wallMs = Instant.parse(step.getString("timestamp")).toEpochMilli();
            long rawCounter = step.getLong("rawCounter");
            boolean rebooted = step.getBoolean("rebooted");
            int expectedDelta = step.getInt("expectedDelta");
            int expectedDayMeasured = step.getInt("expectedDayMeasured");
            String expectedDateKey = step.getString("dateKey");

            if (rebooted) {
                hw.resetBaseline();
            }
            HardwareStepProcessor.StepResult res = hw.onStepCounterEvent(rawCounter, wallMs, 600L);
            assertEquals("Delta mismatch at step " + i, expectedDelta, res.deltaSteps);

            StepAccumulator.Snapshot snap = accumulator.addSteps(res.deltaSteps, res.durationMs, wallMs);
            assertEquals("DateKey mismatch at step " + i, expectedDateKey, HandoffLogic.dateIntToKey(snap.todayDateInt));
            assertEquals("Day measured mismatch at step " + i, expectedDayMeasured, snap.todaySteps);

            if (snap.todaySteps > 0) {
                HandoffLogic.DayEntry h = handoff.recordSnapshot(
                        snap.todayDateInt, 1, snap.todaySteps, snap.todayDurationMs, "complete", tz.getID(), step.getString("timestamp")
                );
                assertEquals(expectedDayMeasured, h.measuredSteps);
            }
        }
    }
}
