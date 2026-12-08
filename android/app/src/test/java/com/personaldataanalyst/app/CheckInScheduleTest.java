package com.personaldataanalyst.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** Hand-calculated next check-in times (Phase 2). Run: ./gradlew testDebugUnitTest */
public class CheckInScheduleTest {

    private static final ZoneId PARIS = ZoneId.of("Europe/Paris");

    private static long utc(String iso) {
        return Instant.parse(iso).toEpochMilli();
    }

    private static List<LocalTime> times(String... texts) {
        return CheckInSchedule.parseTimes(Arrays.asList(texts));
    }

    @Test
    public void laterTodayWhenATimeIsStillAhead() {
        // 03/12/2026 10:00 in Paris (UTC+1) = 09:00Z; next 20:00 Paris = 19:00Z.
        assertEquals(Long.valueOf(utc("2026-12-03T19:00:00Z")),
            CheckInSchedule.nextTrigger(times("08:00", "20:00"), PARIS, utc("2026-12-03T09:00:00Z")));
    }

    @Test
    public void tomorrowsFirstTimeAfterTheLastOne() {
        // 21:00 Paris = 20:00Z; next is 04/12 08:00 Paris = 07:00Z.
        assertEquals(Long.valueOf(utc("2026-12-04T07:00:00Z")),
            CheckInSchedule.nextTrigger(times("20:00", "08:00"), PARIS, utc("2026-12-03T20:00:00Z")));
    }

    @Test
    public void strictlyAfterNow() {
        // Exactly 20:00 Paris: that one is happening now, the next is tomorrow.
        assertEquals(Long.valueOf(utc("2026-12-04T19:00:00Z")),
            CheckInSchedule.nextTrigger(times("20:00"), PARIS, utc("2026-12-03T19:00:00Z")));
    }

    @Test
    public void skippedHourInSpringMovesForward() {
        // 28/03/2027: Paris jumps from 02:00 to 03:00 (UTC+1 → UTC+2).
        // 02:30 does not exist → 03:30 CEST = 01:30Z.
        assertEquals(Long.valueOf(utc("2027-03-28T01:30:00Z")),
            CheckInSchedule.nextTrigger(times("02:30"), PARIS, utc("2027-03-27T23:00:00Z")));
    }

    @Test
    public void repeatedHourInAutumnUsesTheFirstOne() {
        // 25/10/2026: 02:00–03:00 happens twice in Paris. First 02:30 is CEST (UTC+2) = 00:30Z.
        assertEquals(Long.valueOf(utc("2026-10-25T00:30:00Z")),
            CheckInSchedule.nextTrigger(times("02:30"), PARIS, utc("2026-10-24T22:00:00Z")));
    }

    @Test
    public void followsTheCurrentTimezoneAfterTravel() {
        // Same moment (09:00Z) in New York (UTC-5) is 04:00; next 08:00 New York = 13:00Z.
        assertEquals(Long.valueOf(utc("2026-12-03T13:00:00Z")),
            CheckInSchedule.nextTrigger(times("08:00"), ZoneId.of("America/New_York"), utc("2026-12-03T09:00:00Z")));
    }

    @Test
    public void noTimeNoAlarm() {
        assertNull(CheckInSchedule.nextTrigger(Collections.<LocalTime>emptyList(), PARIS, utc("2026-12-03T09:00:00Z")));
    }

    @Test
    public void onlyStrictTwentyFourHourTimesAreRead() {
        assertEquals(LocalTime.of(23, 59), CheckInSchedule.parseTime("23:59"));
        assertNull(CheckInSchedule.parseTime("7:00"));
        assertNull(CheckInSchedule.parseTime("24:00"));
        assertNull(CheckInSchedule.parseTime("12:60"));
        assertNull(CheckInSchedule.parseTime(null));
        assertEquals(2, times("08:00", "bad", "20:00").size());
    }

    @Test
    public void moreThanTwoHoursLateIsSkipped() {
        // Paris 20:00 = 19:00Z. Alarm seen at 21:00Z: exactly 2 h late, still shown.
        long due = utc("2026-12-03T19:00:00Z");
        long now = due + 2L * 60 * 60 * 1000;
        assertEquals(Long.valueOf(due), CheckInSchedule.latestDue(times("20:00"), PARIS, CheckInSchedule.windowStart(0, now), now));
        // One millisecond later: skipped.
        assertNull(CheckInSchedule.latestDue(times("20:00"), PARIS, CheckInSchedule.windowStart(0, now + 1), now + 1));
    }

    @Test
    public void aLateAlarmStillShowsACheckInDueMeanwhile() {
        // Mood 08:00, water 08:15 (Paris = 07:00Z, 07:15Z); the 08:00 alarm comes at 08:20.
        long lastHandled = utc("2026-12-03T06:00:00Z");
        long now = utc("2026-12-03T07:20:00Z");
        long start = CheckInSchedule.windowStart(lastHandled, now);
        assertEquals(Long.valueOf(utc("2026-12-03T07:00:00Z")), CheckInSchedule.latestDue(times("08:00", "19:00"), PARIS, start, now));
        assertEquals(Long.valueOf(utc("2026-12-03T07:15:00Z")), CheckInSchedule.latestDue(times("08:15", "16:00"), PARIS, start, now));
        // Medication 12:00 is not due yet.
        assertNull(CheckInSchedule.latestDue(times("12:00"), PARIS, start, now));
    }

    @Test
    public void aCheckInAlreadyHandledIsNotShownAgain() {
        long handled = utc("2026-12-03T07:00:00Z");
        assertNull(CheckInSchedule.latestDue(times("08:00"), PARIS, handled, utc("2026-12-03T07:05:00Z")));
    }

    @Test
    public void lateEveningCheckInSeenAfterMidnight() {
        // 23:30 Paris on 03/12 = 22:30Z; seen at 00:20 Paris (23:20Z).
        long now = utc("2026-12-03T23:20:00Z");
        assertEquals(Long.valueOf(utc("2026-12-03T22:30:00Z")), CheckInSchedule.latestDue(times("23:30"), PARIS, CheckInSchedule.windowStart(0, now), now));
    }

    // ── Which days (batch 2026-12-07 phase 5). Dates checked by hand:
    // 07/12/2026 is a Monday, 10/12 a Thursday, 13/12 a Sunday.

    private static Set<Integer> days(Integer... values) {
        return new HashSet<>(Arrays.asList(values));
    }

    private static LocalDate date(String iso) {
        return LocalDate.parse(iso);
    }

    private static Long next(String time, CheckInSchedule.Rule rule, String nowIso) {
        return CheckInSchedule.nextTrigger(times(time), rule, PARIS, utc(nowIso));
    }

    @Test
    public void everyTwoDaysFromTheStartDate() {
        CheckInSchedule.Rule rule = CheckInSchedule.Rule.everyNDays(2, date("2026-12-07"));
        // Tue 08/12 10:00 Paris: not a day → Wed 09/12 20:00 Paris = 19:00Z.
        assertEquals(Long.valueOf(utc("2026-12-09T19:00:00Z")), next("20:00", rule, "2026-12-08T09:00:00Z"));
        // Mon 07/12 22:00 Paris (after its 20:00) → Wed 09/12.
        assertEquals(Long.valueOf(utc("2026-12-09T19:00:00Z")), next("20:00", rule, "2026-12-07T21:00:00Z"));
        // Never before the start date: from 01/12 the first is 07/12.
        assertEquals(Long.valueOf(utc("2026-12-07T19:00:00Z")), next("20:00", rule, "2026-12-01T09:00:00Z"));
        assertTrue(rule.occursOn(date("2026-12-31")));  // 24 days after
        assertFalse(rule.occursOn(date("2027-01-01")));
    }

    @Test
    public void everyTwoDaysCountsCalendarDaysAcrossTheClockChange() {
        // From Sat 27/03/2027 08:00 CET (07:00Z); Paris moves to CEST on 28/03.
        // Next is Mon 29/03 08:00 CEST = 06:00Z (wall clock kept, not 48 h).
        CheckInSchedule.Rule rule = CheckInSchedule.Rule.everyNDays(2, date("2027-03-27"));
        assertEquals(Long.valueOf(utc("2027-03-29T06:00:00Z")), next("08:00", rule, "2027-03-27T08:00:00Z"));
    }

    @Test
    public void mondaysAndThursdays() {
        CheckInSchedule.Rule rule = CheckInSchedule.Rule.weekdays(days(1, 4));
        // Tue 08/12 → Thu 10/12 20:00 Paris = 19:00Z.
        assertEquals(Long.valueOf(utc("2026-12-10T19:00:00Z")), next("20:00", rule, "2026-12-08T09:00:00Z"));
        // Thu 10/12 21:00 Paris → Mon 14/12.
        assertEquals(Long.valueOf(utc("2026-12-14T19:00:00Z")), next("20:00", rule, "2026-12-10T20:00:00Z"));
    }

    @Test
    public void everyThreeWeeksOnSunday() {
        // Start Mon 07/12: weeks counted from Mon 07/12. Sundays 13/12 (week 0) yes,
        // 20/12 and 27/12 no, 03/01/2027 (week 3) yes.
        CheckInSchedule.Rule rule = CheckInSchedule.Rule.everyNWeeks(3, days(7), date("2026-12-07"));
        assertEquals(Long.valueOf(utc("2026-12-13T19:00:00Z")), next("20:00", rule, "2026-12-08T09:00:00Z"));
        assertEquals(Long.valueOf(utc("2027-01-03T19:00:00Z")), next("20:00", rule, "2026-12-13T20:00:00Z"));
        assertFalse(rule.occursOn(date("2026-12-20")));
        assertFalse(rule.occursOn(date("2026-12-27")));
        // Starting on the Sunday itself gives the same weeks.
        assertEquals(rule.occursOn(date("2027-01-24")), CheckInSchedule.Rule.everyNWeeks(3, days(7), date("2026-12-13")).occursOn(date("2027-01-24")));
    }

    @Test
    public void everyNWeeksNeverBeforeTheStartDate() {
        // Start Wed 09/12, every week on Monday: Mon 07/12 is in the first week but before the start.
        CheckInSchedule.Rule rule = CheckInSchedule.Rule.everyNWeeks(1, days(1), date("2026-12-09"));
        assertEquals(Long.valueOf(utc("2026-12-14T19:00:00Z")), next("20:00", rule, "2026-12-06T09:00:00Z"));
    }

    @Test
    public void firstAndFifteenthOfTheMonth() {
        CheckInSchedule.Rule rule = CheckInSchedule.Rule.monthDays(days(1, 15));
        // 15/12 21:00 Paris → 01/01/2027 20:00 CET = 19:00Z.
        assertEquals(Long.valueOf(utc("2027-01-01T19:00:00Z")), next("20:00", rule, "2026-12-15T20:00:00Z"));
        assertEquals(Long.valueOf(utc("2026-12-15T19:00:00Z")), next("20:00", rule, "2026-12-08T09:00:00Z"));
    }

    @Test
    public void aDayMissingInAMonthIsSkippedThatMonth() {
        // The 31st: after 31/01/2027 comes 31/03 (February has no 31st), 20:00 CEST = 18:00Z.
        assertEquals(Long.valueOf(utc("2027-03-31T18:00:00Z")), next("20:00", CheckInSchedule.Rule.monthDays(days(31)), "2027-01-31T20:00:00Z"));
        // The 29th: none in February 2027 → 29/03/2027 20:00 CEST = 18:00Z.
        assertEquals(Long.valueOf(utc("2027-03-29T18:00:00Z")), next("20:00", CheckInSchedule.Rule.monthDays(days(29)), "2027-01-29T20:00:00Z"));
        // 2028 is a leap year: 29/02/2028 20:00 CET = 19:00Z.
        assertEquals(Long.valueOf(utc("2028-02-29T19:00:00Z")), next("20:00", CheckInSchedule.Rule.monthDays(days(29)), "2028-01-29T20:00:00Z"));
    }

    @Test
    public void clockChangeDaysWithChosenWeekdays() {
        // Both clock changes in Paris fall on a Sunday.
        CheckInSchedule.Rule sundays = CheckInSchedule.Rule.weekdays(days(7));
        // 28/03/2027: 02:30 does not exist → 03:30 CEST = 01:30Z.
        assertEquals(Long.valueOf(utc("2027-03-28T01:30:00Z")), next("02:30", sundays, "2027-03-27T23:00:00Z"));
        // 25/10/2026: 02:30 happens twice → the first, CEST = 00:30Z.
        assertEquals(Long.valueOf(utc("2026-10-25T00:30:00Z")), next("02:30", sundays, "2026-10-24T22:00:00Z"));
    }

    @Test
    public void lateAlarmWindowOnlyOnAllowedDays() {
        // Thursdays at 20:00 (Thu 10/12 = 19:00Z): exactly 2 h late still shown, later skipped.
        CheckInSchedule.Rule thursdays = CheckInSchedule.Rule.weekdays(days(4));
        long due = utc("2026-12-10T19:00:00Z");
        long now = due + CheckInSchedule.TOO_LATE_MS;
        assertEquals(Long.valueOf(due), CheckInSchedule.latestDue(times("20:00"), thursdays, PARIS, CheckInSchedule.windowStart(0, now), now));
        assertNull(CheckInSchedule.latestDue(times("20:00"), thursdays, PARIS, CheckInSchedule.windowStart(0, now + 1), now + 1));
        // Same moment, Fridays only: nothing due on a Thursday.
        assertNull(CheckInSchedule.latestDue(times("20:00"), CheckInSchedule.Rule.weekdays(days(5)), PARIS, CheckInSchedule.windowStart(0, due + 60000), due + 60000));
    }

    @Test
    public void invalidRulesSendNothing() {
        assertNull(CheckInSchedule.Rule.weekdays(days()));
        assertNull(CheckInSchedule.Rule.weekdays(days(0, 3)));
        assertNull(CheckInSchedule.Rule.everyNDays(1, date("2026-12-07")));
        assertNull(CheckInSchedule.Rule.everyNDays(31, date("2026-12-07")));
        assertNull(CheckInSchedule.Rule.everyNDays(2, null));
        assertNull(CheckInSchedule.Rule.everyNWeeks(13, days(1), date("2026-12-07")));
        assertNull(CheckInSchedule.Rule.monthDays(days(32)));
        assertNull(CheckInSchedule.nextTrigger(times("20:00"), null, PARIS, utc("2026-12-08T09:00:00Z")));
        assertNull(CheckInSchedule.parseDate("2027-02-29"));
        assertEquals(date("2028-02-29"), CheckInSchedule.parseDate("2028-02-29"));
    }
}
