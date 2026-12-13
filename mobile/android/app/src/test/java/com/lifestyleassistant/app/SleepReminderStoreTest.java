package com.lifestyleassistant.app;

import static org.junit.Assert.*;

import java.time.Instant;
import java.util.Map;
import org.junit.Test;

public class SleepReminderStoreTest {
    @Test public void readsTrimmedBedtimesAndIgnoresMalformedStorage() {
        assertTrue(SleepReminderStore.parseBedtimes("bad json").isEmpty());
        assertEquals(Map.of("a", "01:05"), SleepReminderStore.parseBedtimes(
            "{\"a\":\" 01:05 \",\"b\":null,\"c\":\" \",\"d\":123}"));
    }

    @Test public void sendsUtcEditTimeWithOriginalFields() throws Exception {
        String edit = "2026-12-09T14:25:16.345Z";
        var body = SleepReminderStore.patchBody(Map.of("bedtime", "22:25"), Instant.parse(edit).toEpochMilli());
        assertEquals(edit, body.getString("clientUpdatedAt"));
        assertEquals("22:25", body.getJSONObject("fields").getString("bedtime"));
    }
}
