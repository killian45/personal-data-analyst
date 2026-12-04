package com.personaldataanalyst.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.util.ArrayList;
import java.util.List;

/**
 * When check-ins are due (Phase 2, user requests 2026-12-03 and 2026-12-04).
 * Pure Java (no Android classes) so it is tested on the computer
 * (src/test/.../CheckInScheduleTest.java).
 *
 * Times are wall-clock times in the phone's current timezone ("20:00"
 * stays 20:00 after travel or a clock change). java.time resolves the
 * clock-change days: a time that does not exist (skipped hour in spring)
 * moves forward by the length of the gap; a time that happens twice
 * (autumn) uses the first occurrence.
 */
final class CheckInSchedule {

    /** A check-in delivered later than this (phone asleep or off) is skipped. */
    static final long TOO_LATE_MS = 2L * 60 * 60 * 1000;
    /** An unanswered notification disappears after this long. */
    static final long TIMEOUT_MS = 3L * 60 * 60 * 1000;

    private static final DateTimeFormatter HH_MM =
        DateTimeFormatter.ofPattern("HH:mm").withResolverStyle(ResolverStyle.STRICT);

    private CheckInSchedule() {}

    /** "HH:mm" (24-hour, two digits each); null when not a valid time. */
    static LocalTime parseTime(String text) {
        if (text == null || !text.matches("\\d{2}:\\d{2}")) return null;
        try {
            return LocalTime.parse(text, HH_MM);
        } catch (DateTimeParseException error) {
            return null;
        }
    }

    static List<LocalTime> parseTimes(List<String> texts) {
        List<LocalTime> times = new ArrayList<>();
        for (String text : texts) {
            LocalTime time = parseTime(text);
            if (time != null) times.add(time);
        }
        return times;
    }

    /**
     * The first check-in strictly after nowMs (UTC milliseconds), or null
     * when there is no time.
     */
    static Long nextTrigger(List<LocalTime> times, ZoneId zone, long nowMs) {
        if (times.isEmpty()) return null;
        LocalDate today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate();
        Long best = null;
        // Today and tomorrow are enough (every time occurs once a day);
        // the day after covers a skipped hour pushed past midnight.
        for (int day = 0; day <= 2; day++) {
            LocalDate date = today.plusDays(day);
            for (LocalTime time : times) {
                long at = ZonedDateTime.of(date, time, zone).toInstant().toEpochMilli();
                if (at > nowMs && (best == null || at < best)) best = at;
            }
            if (best != null) return best;
        }
        return best;
    }

    /**
     * The latest check-in strictly after afterMs and at or before nowMs, or
     * null. Used when an alarm fires: every habit with a check-in in that
     * window is shown (alarms may come a few minutes late, so a check-in
     * between the alarm's time and now is not missed). The caller limits
     * the window to TOO_LATE_MS, so older check-ins are skipped.
     */
    static Long latestDue(List<LocalTime> times, ZoneId zone, long afterMs, long nowMs) {
        if (times.isEmpty() || nowMs <= afterMs) return null;
        LocalDate today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate();
        Long best = null;
        // Yesterday too: a check-in at 23:30 seen at 00:20.
        for (int day = -2; day <= 0; day++) {
            LocalDate date = today.plusDays(day);
            for (LocalTime time : times) {
                long at = ZonedDateTime.of(date, time, zone).toInstant().toEpochMilli();
                if (at > afterMs && at <= nowMs && (best == null || at > best)) best = at;
            }
        }
        return best;
    }

    /**
     * Start (exclusive) of the window of check-ins still worth showing at
     * nowMs: after the last one handled, and not more than 2 hours late
     * (exactly 2 hours late is still shown).
     */
    static long windowStart(long lastHandledMs, long nowMs) {
        return Math.max(lastHandledMs, nowMs - TOO_LATE_MS - 1);
    }
}
