package com.lifestyleassistant.app.pedometer;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Pure Java date conversion and durable handoff state machine (zero Android framework imports)
 * so generation suppression, monotonic sequence progression, pause/clear hygiene, and idempotent
 * ack/replay can be verified directly in JVM JUnit tests.
 */
public final class HandoffLogic {

    /** Mutable per-day handoff state mirrored by {@code PedometerDbHelper.day_handoff}. */
    public static final class DayEntry {
        public final int dateInt;
        public int generation;
        public int sourceEpoch;
        public long seq;
        public long ackedSeq;
        public int measuredSteps;
        public long activeDurationMs;
        public String coverageKind;
        public String tz;
        public String updatedAtIso;

        public DayEntry(int dateInt) {
            this.dateInt = dateInt;
            this.coverageKind = "complete";
            this.tz = "UTC";
            this.updatedAtIso = "";
        }

        public DayEntry copy() {
            DayEntry c = new DayEntry(dateInt);
            c.generation = generation;
            c.sourceEpoch = sourceEpoch;
            c.seq = seq;
            c.ackedSeq = ackedSeq;
            c.measuredSteps = measuredSteps;
            c.activeDurationMs = activeDurationMs;
            c.coverageKind = coverageKind;
            c.tz = tz;
            c.updatedAtIso = updatedAtIso;
            return c;
        }
    }

    private final Map<Integer, DayEntry> days = new HashMap<>();
    private long nextSeq = 0L;

    /** Records a cumulative measured snapshot for {@code dateInt} at {@code sourceEpoch}. */
    public synchronized DayEntry recordSnapshot(
            int dateInt,
            int sourceEpoch,
            int measuredSteps,
            long activeDurationMs,
            String coverageKind,
            String tz,
            String updatedAtIso
    ) {
        int safeEpoch = Math.max(1, sourceEpoch);
        int safeSteps = Math.max(0, measuredSteps);
        long safeDur = Math.max(0L, activeDurationMs);

        DayEntry entry = days.get(dateInt);
        if (entry == null) {
            entry = new DayEntry(dateInt);
            days.put(dateInt, entry);
        }

        if (entry.sourceEpoch == safeEpoch) {
            entry.measuredSteps = Math.max(entry.measuredSteps, safeSteps);
            entry.activeDurationMs = Math.max(entry.activeDurationMs, safeDur);
        } else {
            entry.sourceEpoch = safeEpoch;
            entry.measuredSteps = safeSteps;
            entry.activeDurationMs = safeDur;
        }
        nextSeq += 1L;
        entry.seq = nextSeq;
        entry.coverageKind = coverageKind != null ? coverageKind : "complete";
        entry.tz = (tz != null && !tz.isEmpty()) ? tz : "UTC";
        entry.updatedAtIso = updatedAtIso != null ? updatedAtIso : "";
        return entry.copy();
    }

    /** Drains all unacknowledged snapshots with {@code seq > ackedSeq && seq > afterSeq}, ordered by {@code seq ASC}. */
    public synchronized List<DayEntry> drainPending(long afterSeq) {
        long floor = Math.max(0L, afterSeq);
        List<DayEntry> out = new ArrayList<>();
        for (DayEntry e : days.values()) {
            if (e.sourceEpoch > 0 && e.seq > e.ackedSeq && e.seq > floor) {
                out.add(e.copy());
            }
        }
        out.sort(Comparator.comparingLong(a -> a.seq));
        return out;
    }

    /** Marks all snapshots with {@code seq <= upToSeq} as acknowledged. */
    public synchronized int acknowledge(long upToSeq) {
        if (upToSeq <= 0L) {
            return 0;
        }
        int count = 0;
        for (DayEntry e : days.values()) {
            if (e.seq <= upToSeq && e.ackedSeq < e.seq) {
                e.ackedSeq = e.seq;
                count++;
            }
        }
        return count;
    }

    /**
     * Mirrors a confirmed day clear: advances {@code generation}, resets measured totals to 0,
     * and suppresses any unacked snapshot from the cleared generation so it can never resurrect.
     */
    public synchronized int mirrorDayClear(int dateInt, int minGeneration, String nowIso) {
        DayEntry entry = days.get(dateInt);
        if (entry == null) {
            entry = new DayEntry(dateInt);
            days.put(dateInt, entry);
        }
        entry.generation = Math.max(entry.generation + 1, Math.max(1, minGeneration));
        entry.measuredSteps = 0;
        entry.activeDurationMs = 0L;
        entry.ackedSeq = entry.seq;
        entry.updatedAtIso = nowIso != null ? nowIso : "";
        return entry.generation;
    }

    public synchronized DayEntry getDay(int dateInt) {
        DayEntry entry = days.get(dateInt);
        return entry != null ? entry.copy() : null;
    }

    /** Formats {@code YYYYMMDD} as {@code "YYYY-MM-DD"}. */
    public static String dateIntToKey(int dateInt) {
        int year = dateInt / 10000;
        int month = (dateInt / 100) % 100;
        int day = dateInt % 100;
        return String.format(Locale.US, "%04d-%02d-%02d", year, month, day);
    }

    /** Parses {@code "YYYY-MM-DD"} into {@code YYYYMMDD}, or returns -1 if invalid. */
    public static int dateKeyToInt(String dateKey) {
        if (dateKey == null || dateKey.length() != 10 || dateKey.charAt(4) != '-' || dateKey.charAt(7) != '-') {
            return -1;
        }
        try {
            int year = Integer.parseInt(dateKey.substring(0, 4));
            int month = Integer.parseInt(dateKey.substring(5, 7));
            int day = Integer.parseInt(dateKey.substring(8, 10));
            if (year < 1970 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
                return -1;
            }
            return year * 10000 + month * 100 + day;
        } catch (NumberFormatException ignored) {
            return -1;
        }
    }
}
