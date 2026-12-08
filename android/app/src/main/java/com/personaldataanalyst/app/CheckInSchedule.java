package com.personaldataanalyst.app;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.format.ResolverStyle;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;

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
 *
 * Which days (batch 2026-12-07 phase 5): each reminder has a Rule, checked
 * on the phone's local calendar date of the time: every day; chosen
 * weekdays; every N days from a start date; every N weeks (weeks Monday–
 * Sunday, counted from the start date's week) on chosen weekdays, never
 * before the start date; chosen days of the month (a day a month does not
 * have, e.g. the 31st or 29 February, is skipped that month).
 */
final class CheckInSchedule {

    /** A check-in delivered later than this (phone asleep or off) is skipped. */
    static final long TOO_LATE_MS = 2L * 60 * 60 * 1000;
    /** An unanswered notification disappears after this long. */
    static final long TIMEOUT_MS = 3L * 60 * 60 * 1000;

    private static final DateTimeFormatter HH_MM =
        DateTimeFormatter.ofPattern("HH:mm").withResolverStyle(ResolverStyle.STRICT);

    /** Far enough to find the next 29 February (once every four years, sometimes eight). */
    static final int SEARCH_DAYS = 366 * 8 + 2;

    private CheckInSchedule() {}

    /** On which local dates a reminder fires. Built only through the factories below (all checked). */
    static final class Rule {
        enum Kind { DAILY, WEEKDAYS, EVERY_N_DAYS, EVERY_N_WEEKS, MONTH_DAYS }

        final Kind kind;
        /** ISO weekdays 1 (Monday)–7 (Sunday), or days of the month 1–31. */
        final Set<Integer> days;
        final int every;
        final LocalDate from;

        private Rule(Kind kind, Set<Integer> days, int every, LocalDate from) {
            this.kind = kind;
            this.days = Collections.unmodifiableSet(new TreeSet<>(days));
            this.every = every;
            this.from = from;
        }

        static final Rule DAILY = new Rule(Kind.DAILY, Collections.<Integer>emptySet(), 1, null);

        private static boolean within(Set<Integer> days, int low, int high) {
            if (days == null || days.isEmpty()) return false;
            for (Integer day : days) if (day == null || day < low || day > high) return false;
            return true;
        }

        /** Null when not valid (the reminder then sends nothing). */
        static Rule weekdays(Set<Integer> days) {
            return within(days, 1, 7) ? new Rule(Kind.WEEKDAYS, days, 1, null) : null;
        }

        static Rule everyNDays(int every, LocalDate from) {
            return every >= 2 && every <= 30 && from != null ? new Rule(Kind.EVERY_N_DAYS, Collections.<Integer>emptySet(), every, from) : null;
        }

        static Rule everyNWeeks(int every, Set<Integer> days, LocalDate from) {
            return every >= 1 && every <= 12 && from != null && within(days, 1, 7) ? new Rule(Kind.EVERY_N_WEEKS, days, every, from) : null;
        }

        static Rule monthDays(Set<Integer> days) {
            return within(days, 1, 31) ? new Rule(Kind.MONTH_DAYS, days, 1, null) : null;
        }

        boolean occursOn(LocalDate date) {
            switch (kind) {
                case DAILY:
                    return true;
                case WEEKDAYS:
                    return days.contains(date.getDayOfWeek().getValue());
                case EVERY_N_DAYS:
                    return !date.isBefore(from) && ChronoUnit.DAYS.between(from, date) % every == 0;
                case EVERY_N_WEEKS: {
                    if (date.isBefore(from) || !days.contains(date.getDayOfWeek().getValue())) return false;
                    LocalDate startMonday = from.minusDays(from.getDayOfWeek().getValue() - 1);
                    LocalDate monday = date.minusDays(date.getDayOfWeek().getValue() - 1);
                    return ChronoUnit.WEEKS.between(startMonday, monday) % every == 0;
                }
                case MONTH_DAYS:
                    // A 31 in a 30-day month never matches: that month is skipped.
                    return days.contains(date.getDayOfMonth());
                default:
                    return false;
            }
        }
    }

    /** "yyyy-mm-dd"; null when not a real date. */
    static LocalDate parseDate(String text) {
        if (text == null || !text.matches("\\d{4}-\\d{2}-\\d{2}")) return null;
        try {
            return LocalDate.parse(text);
        } catch (DateTimeParseException error) {
            return null;
        }
    }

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
        return nextTrigger(times, Rule.DAILY, zone, nowMs);
    }

    /**
     * The first check-in strictly after nowMs on a day the rule allows, or
     * null when there is none (no time, or no such day within SEARCH_DAYS).
     */
    static Long nextTrigger(List<LocalTime> times, Rule rule, ZoneId zone, long nowMs) {
        if (times.isEmpty() || rule == null) return null;
        LocalDate today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate();
        Long best = null;
        // The first allowed day with a time still ahead wins (a skipped
        // hour pushed past midnight is still found on the following days).
        for (int day = 0; day <= SEARCH_DAYS; day++) {
            LocalDate date = today.plusDays(day);
            if (!rule.occursOn(date)) continue;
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
        return latestDue(times, Rule.DAILY, zone, afterMs, nowMs);
    }

    /** Same, only on days the rule allows. */
    static Long latestDue(List<LocalTime> times, Rule rule, ZoneId zone, long afterMs, long nowMs) {
        if (times.isEmpty() || rule == null || nowMs <= afterMs) return null;
        LocalDate today = Instant.ofEpochMilli(nowMs).atZone(zone).toLocalDate();
        Long best = null;
        // Yesterday too: a check-in at 23:30 seen at 00:20.
        for (int day = -2; day <= 0; day++) {
            LocalDate date = today.plusDays(day);
            if (!rule.occursOn(date)) continue;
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
