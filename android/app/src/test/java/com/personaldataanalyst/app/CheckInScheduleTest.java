package com.personaldataanalyst.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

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
}
