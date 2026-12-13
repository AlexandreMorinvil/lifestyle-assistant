package com.lifestyleassistant.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.Set;

/** Converts the wall clocks resolved from preferences and objectives by computeReminderSchedule
 * into device alarms. Rebuild each date in the zone, even on 23- and 25-hour days. */
final class ReminderTimes {
    private final long nowMs;
    private final ZoneId zone;

    ReminderTimes(long nowMs, ZoneId zone) {
        this.nowMs = nowMs;
        this.zone = zone;
    }

    static LocalDate night(long ms, ZoneId zone) {
        ZonedDateTime time = Instant.ofEpochMilli(ms).atZone(zone);
        return time.toLocalDate().minusDays(time.getHour() < 12 ? 1 : 0);
    }

    LocalDate night() {
        return night(nowMs, zone);
    }

    static boolean valid(int hour, int minute) {
        return hour >= 0 && hour < 24 && minute >= 0 && minute < 60;
    }

    long next(int hour, int minute, Set<String> skipNights) {
        LocalTime clock = LocalTime.of(hour, minute);
        LocalDate date = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate();
        while (true) {
            // atZone, like JS Date, advances a nonexistent time by the gap and picks the earlier overlap.
            long trigger = date.atTime(clock).atZone(zone).toInstant().toEpochMilli();
            if (trigger > nowMs + 5_000 && !skipNights.contains(night(trigger, zone).toString())) {
                return trigger;
            }
            date = date.plusDays(1);
        }
    }

    boolean withinWindow(int startHour, int startMinute, int endHour, int endMinute) {
        if (!valid(startHour, startMinute) || !valid(endHour, endMinute)) return false;
        LocalTime now = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalTime();
        LocalTime start = LocalTime.of(startHour, startMinute);
        LocalTime end = LocalTime.of(endHour, endMinute);
        return start.isAfter(end)
            ? !now.isBefore(start) || now.isBefore(end)
            : !now.isBefore(start) && now.isBefore(end);
    }
}
