package com.lifestyleassistant.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** A completed screen session. Mirrors applySleepGuardEvent in public/shared/reminders.js. */
record SleepGuardRules(long start, long end, boolean unlocked, String deviceLabel, ZoneId zone) {
    enum Decision { IGNORE, UPDATE_BEDTIME, LOG_INTERRUPTION }

    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm", Locale.US);
    private static final DateTimeFormatter BEDTIME = DateTimeFormatter.ofPattern("H:mm", Locale.US)
        .withResolverStyle(ResolverStyle.STRICT);

    LocalDate night() {
        return ReminderTimes.night(start, zone);
    }

    private String clock(long ms) {
        return CLOCK.format(Instant.ofEpochMilli(ms).atZone(zone));
    }

    Decision decide(String loggedBedtime) {
        if (loggedBedtime == null || end < start) return Decision.IGNORE;
        LocalTime time;
        try {
            time = LocalTime.parse(loggedBedtime.trim(), BEDTIME);
        } catch (DateTimeParseException invalid) {
            return Decision.IGNORE;
        }
        LocalDate date = time.getHour() < 12 ? night().plusDays(1) : night();
        long bed = date.atTime(time).atZone(zone).toInstant().toEpochMilli();
        long elapsed = start - bed;
        if (elapsed > 60 * 60_000L) return Decision.LOG_INTERRUPTION;
        if (unlocked && elapsed >= -5 * 60_000L && end > bed && !clock(end).equals(loggedBedtime.trim())) {
            return Decision.UPDATE_BEDTIME;
        }
        return Decision.IGNORE;
    }

    private long minutes() {
        return Math.round(Math.round((end - start) / 1000.0) / 60.0);
    }

    String note() {
        if (!unlocked) return deviceLabel + " screen checked at " + clock(start) + " during the night (not unlocked)";
        if (minutes() < 1) return deviceLabel + " unlocked for <1 min during the night (" + clock(start) + ")";
        return deviceLabel + " unlocked for " + minutes() + " min during the night (" + clock(start) + "–" + clock(end) + ")";
    }

    Map<String, Object> fields(Decision decision, double previousMinutes, String previousNote) {
        Map<String, Object> result = new HashMap<>();
        if (decision == Decision.UPDATE_BEDTIME) {
            result.put("bedtime", clock(end));
        } else if (decision == Decision.LOG_INTERRUPTION) {
            String prefix = previousNote == null ? "" : previousNote.trim();
            result.put("disrupted", true);
            result.put("disruptedMin", previousMinutes + (unlocked ? Math.max(1, minutes()) : minutes()));
            result.put("sleepNote", prefix.isEmpty() ? note() : prefix + " · " + note());
        }
        return result;
    }
}
