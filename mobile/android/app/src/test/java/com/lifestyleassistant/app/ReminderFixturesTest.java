package com.lifestyleassistant.app;

import static org.junit.Assert.*;

import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.junit.runners.Parameterized;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@RunWith(Parameterized.class)
public class ReminderFixturesTest {
    @Parameterized.Parameters(name = "{0}")
    public static List<Path> cases() throws Exception {
        Path directory = Path.of(ReminderFixturesTest.class.getResource("/reminders").toURI());
        try (var files = Files.list(directory)) {
            var cases = files.filter(p -> p.toString().endsWith(".json")).sorted().toList();
            assertFalse(cases.isEmpty());
            return cases;
        }
    }

    @Parameterized.Parameter public Path path;

    private static long ms(JSONObject obj, String key) throws Exception {
        return Instant.parse(obj.getString(key)).toEpochMilli();
    }

    @Test public void matchesWebClient() throws Exception {
        JSONObject input = new JSONObject(new String(Files.readAllBytes(path), java.nio.charset.StandardCharsets.UTF_8));
        JSONObject expected = input.getJSONObject("expected");
        ZoneId zone = ZoneId.of(input.getString("zone"));
        if (input.has("event")) {
            JSONObject event = input.getJSONObject("event");
            SleepGuardRules session = new SleepGuardRules(ms(event, "start"), ms(event, "end"),
                event.getBoolean("unlocked"), event.getString("deviceLabel"), zone);
            assertEquals(event.getString("nightKey"), session.night().toString());
            JSONObject entries = input.getJSONObject("entries");
            JSONObject night = entries.optJSONObject(session.night().toString());
            JSONObject morning = entries.optJSONObject(session.night().plusDays(1).toString());
            var decision = session.decide(night == null ? null : night.optString("bedtime"));
            assertEquals(expected.getString("decision"), decision.name());
            var fields = session.fields(decision, morning == null ? 0 : morning.optDouble("disruptedMin", 0),
                morning == null ? "" : morning.optString("sleepNote"));
            JSONObject wanted = expected.getJSONObject("fields");
            assertEquals(wanted.length(), fields.size());
            for (var field : fields.entrySet()) {
                if (field.getValue() instanceof Number n) {
                    assertEquals(wanted.getDouble(field.getKey()), n.doubleValue(), 0);
                } else {
                    assertEquals(wanted.get(field.getKey()), field.getValue());
                }
            }
            return;
        }

        // The bridge sends resolved clocks. JS checks them against prefs and objectives.
        ReminderTimes times = new ReminderTimes(ms(input, "now"), zone);
        assertEquals(expected.getString("night"), times.night().toString());
        JSONObject clocks = expected.getJSONObject("clocks");
        Set<String> logged = new HashSet<>();
        var keys = input.getJSONArray("logged");
        for (int i = 0; i < keys.length(); i++) logged.add(keys.getString(i));
        for (var names = clocks.keys(); names.hasNext();) {
            String name = names.next();
            LocalTime clock = LocalTime.parse(clocks.getString(name));
            long next = times.next(clock.getHour(), clock.getMinute(),
                name.startsWith("sleepGuard") ? Collections.emptySet() : logged);
            assertEquals(name, ms(expected.getJSONObject("next"), name), next);
        }
        LocalTime start = LocalTime.parse(clocks.getString("sleepGuardStart"));
        LocalTime end = LocalTime.parse(clocks.getString("sleepGuardEnd"));
        assertEquals(expected.getBoolean("inside"),
            times.withinWindow(start.getHour(), start.getMinute(), end.getHour(), end.getMinute()));
    }
}
