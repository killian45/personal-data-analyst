package com.personaldataanalyst.app;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.service.notification.StatusBarNotification;
import android.view.View;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.ZoneId;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Check-ins (Phase 2, user requests 2026-12-03 and 2026-12-04; reminders
 * with flexible repetition, batch 2026-12-07 phase 5): a list of
 * reminders, several per habit possible, each with its own times, days
 * (CheckInSchedule.Rule) and 1 to 5 buttons. Schedules the next reminder
 * and shows one notification per habit with its value buttons.
 * Settings saved by an older version (one item per habit, no "reminderId"
 * and no "schedule") still work: every day, the habit id as reminder id.
 *
 * - Phone: a custom layout with the buttons in one row (a standard
 *   notification shows at most three buttons).
 * - Watch: the same buttons as watch-only actions (WearableExtender);
 *   watches do not show custom layouts.
 * - Each habit's notification has the habit id as tag: a new check-in
 *   replaces only an unanswered one of the same habit.
 * - A tap goes to CheckInTapReceiver (the app does not open).
 * - Alarms: one pending alarm, at the earliest time of all habits;
 *   AlarmManager.setAndAllowWhileIdle (no exact-alarm permission; may come
 *   a few minutes late, also works while the phone is idle). When it
 *   fires, every habit with a check-in since the last one handled (and
 *   not more than 2 hours ago) is shown. Android forgets alarms on restart
 *   and app update: CheckInRescheduleReceiver sets the next one again.
 */
final class CheckInNotifier {

    static final String CHANNEL_ID = "check_ins";
    static final int NOTIFICATION_ID = 4201;
    static final String EXTRA_HABIT_ID = "habitId";
    static final String EXTRA_REMINDER_ID = "reminderId";
    static final String EXTRA_VALUE_JSON = "valueJson";
    static final String EXTRA_LABEL = "label";
    static final String EXTRA_BUTTON = "button";
    static final int MAX_BUTTONS = 5;

    private static final int[] BUTTON_IDS = {
        R.id.checkin_button_1, R.id.checkin_button_2, R.id.checkin_button_3, R.id.checkin_button_4, R.id.checkin_button_5,
    };

    /** One reminder (see src/checkIns/checkInPlugin.ts). */
    static final class Item {
        String reminderId = "";
        String habitId = "";
        List<String> times = new ArrayList<>();
        /** Null when the saved schedule is not valid: the reminder sends nothing. */
        CheckInSchedule.Rule rule = CheckInSchedule.Rule.DAILY;
        List<String> labels = new ArrayList<>();
        /** Each value as JSON text: a number, true, or a quoted label. */
        List<String> valuesJson = new ArrayList<>();
        String title = "";
        String text = "";

        boolean usable() {
            return !habitId.isEmpty() && !labels.isEmpty() && !CheckInSchedule.parseTimes(times).isEmpty() && rule != null;
        }
    }

    /** The settings sent by the app. */
    static final class Config {
        boolean enabled;
        String channelName = "Check-ins";
        List<Item> items = new ArrayList<>();

        /**
         * The reminder with this id. Settings saved by an older version have
         * no reminder ids: the app calls their reminders "v1-<habit id>"
         * (src/checkIns/checkInSettings.ts), so that name, or the bare
         * habit id, finds the habit's item.
         */
        Item item(String id) {
            for (Item item : items) if (item.reminderId.equals(id)) return item;
            String habitId = id.startsWith("v1-") ? id.substring(3) : id;
            for (Item item : items) if (item.habitId.equals(habitId)) return item;
            return null;
        }

        boolean hasUsable(String habitId) {
            for (Item item : items) if (item.habitId.equals(habitId) && item.usable()) return true;
            return false;
        }
    }

    private CheckInNotifier() {}

    static Config readConfig(Context context) {
        String json = CheckInStore.readConfig(context);
        if (json == null) return null;
        try {
            JSONObject object = new JSONObject(json);
            Config config = new Config();
            config.enabled = object.optBoolean("enabled", false);
            config.channelName = object.optString("channelName", "Check-ins");
            JSONArray items = object.optJSONArray("items");
            if (items != null) {
                for (int i = 0; i < items.length(); i++) config.items.add(readItem(items.getJSONObject(i)));
            }
            return config;
        } catch (JSONException error) {
            return null;
        }
    }

    private static Item readItem(JSONObject object) throws JSONException {
        Item item = new Item();
        item.habitId = object.optString("habitId", "");
        item.reminderId = object.optString("reminderId", item.habitId);
        JSONArray times = object.optJSONArray("times");
        if (times != null) for (int i = 0; i < times.length(); i++) item.times.add(times.getString(i));
        // Missing schedule (settings saved before 2026-12-07): every day, as before.
        JSONObject schedule = object.optJSONObject("schedule");
        item.rule = schedule == null ? CheckInSchedule.Rule.DAILY : readRule(schedule);
        JSONArray buttons = object.optJSONArray("buttons");
        if (buttons != null) {
            for (int i = 0; i < buttons.length() && i < MAX_BUTTONS; i++) {
                JSONObject button = buttons.getJSONObject(i);
                item.labels.add(button.getString("label"));
                Object value = button.get("value");
                item.valuesJson.add(value instanceof String ? JSONObject.quote((String) value) : String.valueOf(value));
            }
        }
        item.title = object.optString("title", "");
        item.text = object.optString("text", "");
        return item;
    }

    private static Set<Integer> readDays(JSONObject schedule) throws JSONException {
        JSONArray array = schedule.optJSONArray("days");
        if (array == null) return null;
        Set<Integer> days = new HashSet<>();
        for (int i = 0; i < array.length(); i++) {
            Object day = array.get(i);
            if (!(day instanceof Integer)) return null;
            days.add((Integer) day);
        }
        return days;
    }

    /** The saved schedule; null when it is not valid (the reminder then sends nothing). */
    static CheckInSchedule.Rule readRule(JSONObject schedule) throws JSONException {
        switch (schedule.optString("kind", "")) {
            case "daily":
                return CheckInSchedule.Rule.DAILY;
            case "weekdays":
                return CheckInSchedule.Rule.weekdays(readDays(schedule));
            case "everyNDays":
                return CheckInSchedule.Rule.everyNDays(schedule.optInt("every", 0), CheckInSchedule.parseDate(schedule.optString("from", null)));
            case "everyNWeeks":
                return CheckInSchedule.Rule.everyNWeeks(schedule.optInt("every", 0), readDays(schedule), CheckInSchedule.parseDate(schedule.optString("from", null)));
            case "monthDays":
                return CheckInSchedule.Rule.monthDays(readDays(schedule));
            default:
                return null;
        }
    }

    static boolean usable(Config config) {
        if (config == null || !config.enabled) return false;
        for (Item item : config.items) if (item.usable()) return true;
        return false;
    }

    static void ensureChannel(Context context, String name) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_DEFAULT);
        manager.createNotificationChannel(channel);
    }

    private static PendingIntent alarmIntent(Context context) {
        Intent intent = new Intent(context, CheckInAlarmReceiver.class);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Cancels the pending alarm and sets the next one (if check-ins are on). Returns its time or null. */
    static Long scheduleNext(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        alarms.cancel(alarmIntent(context));
        Config config = readConfig(context);
        if (!usable(config)) return null;
        ZoneId zone = ZoneId.systemDefault();
        long now = System.currentTimeMillis();
        Long next = null;
        for (Item item : config.items) {
            if (!item.usable()) continue;
            Long at = CheckInSchedule.nextTrigger(CheckInSchedule.parseTimes(item.times), item.rule, zone, now);
            if (at != null && (next == null || at < next)) next = at;
        }
        if (next == null) return null;
        alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next, alarmIntent(context));
        return next;
    }

    /**
     * An alarm fired: shows every reminder with a check-in since the last
     * one handled (at most 2 hours ago; one notification per habit, the
     * first due reminder of the list), then remembers that all up to now are
     * handled.
     */
    static void showDue(Context context) {
        Config config = readConfig(context);
        long now = System.currentTimeMillis();
        if (usable(config)) {
            long start = CheckInSchedule.windowStart(CheckInStore.readLastHandled(context), now);
            Set<String> shownHabits = new HashSet<>();
            for (Item item : config.items) {
                if (!item.usable() || shownHabits.contains(item.habitId)) continue;
                if (CheckInSchedule.latestDue(CheckInSchedule.parseTimes(item.times), item.rule, ZoneId.systemDefault(), start, now) != null) {
                    show(context, config, item);
                    shownHabits.add(item.habitId);
                }
            }
        }
        CheckInStore.writeLastHandled(context, now);
    }

    /** Removes every check-in notification (check-ins off, or all data deleted). */
    static void cancelAll(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        alarms.cancel(alarmIntent(context));
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (shown.getId() == NOTIFICATION_ID) manager.cancel(shown.getTag(), NOTIFICATION_ID);
        }
    }

    /** Removes the notifications of habits no longer in the list. */
    static void cancelRemoved(Context context, Config config) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (shown.getId() != NOTIFICATION_ID) continue;
            if (config == null || shown.getTag() == null || !config.hasUsable(shown.getTag())) manager.cancel(shown.getTag(), NOTIFICATION_ID);
        }
    }

    private static PendingIntent tapIntent(Context context, Item item, int index) {
        Intent intent = new Intent(context, CheckInTapReceiver.class);
        // A distinct address per reminder and button, so each keeps its own extras.
        intent.setData(new Uri.Builder().scheme("pda-checkin").authority("tap").appendPath(item.habitId).appendPath(item.reminderId).appendPath(String.valueOf(index)).build());
        intent.putExtra(EXTRA_HABIT_ID, item.habitId);
        intent.putExtra(EXTRA_REMINDER_ID, item.reminderId);
        intent.putExtra(EXTRA_VALUE_JSON, item.valuesJson.get(index));
        intent.putExtra(EXTRA_LABEL, item.labels.get(index));
        intent.putExtra(EXTRA_BUTTON, index);
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static RemoteViews buttonsView(Context context, Item item, boolean withQuestion) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.checkin_notification);
        views.setTextViewText(R.id.checkin_question, item.title);
        views.setViewVisibility(R.id.checkin_question, withQuestion ? View.VISIBLE : View.GONE);
        for (int i = 0; i < BUTTON_IDS.length; i++) {
            if (i < item.labels.size()) {
                views.setViewVisibility(BUTTON_IDS[i], View.VISIBLE);
                views.setTextViewText(BUTTON_IDS[i], item.labels.get(i));
                views.setOnClickPendingIntent(BUTTON_IDS[i], tapIntent(context, item, i));
            } else {
                views.setViewVisibility(BUTTON_IDS[i], View.GONE);
            }
        }
        return views;
    }

    /** Shows this reminder's check-in now, from the saved settings (to try it). False when it cannot be shown. */
    static boolean showNow(Context context, String reminderId) {
        Config config = readConfig(context);
        Item item = config == null ? null : config.item(reminderId);
        if (item == null || item.habitId.isEmpty() || item.labels.isEmpty()) return false;
        return show(context, config, item);
    }

    /** Shows (or replaces) the habit's check-in notification for this reminder. False when it cannot be shown. */
    private static boolean show(Context context, Config config, Item item) {
        NotificationManagerCompat manager = NotificationManagerCompat.from(context);
        if (!manager.areNotificationsEnabled()) return false;
        ensureChannel(context, config.channelName);

        NotificationCompat.WearableExtender watch = new NotificationCompat.WearableExtender();
        for (int i = 0; i < item.labels.size(); i++) {
            watch.addAction(new NotificationCompat.Action.Builder(0, item.labels.get(i), tapIntent(context, item, i)).build());
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_checkin)
            .setContentTitle(item.title)
            .setContentText(item.text)
            .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
            .setCustomContentView(buttonsView(context, item, false))
            .setCustomBigContentView(buttonsView(context, item, true))
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setTimeoutAfter(CheckInSchedule.TIMEOUT_MS)
            .setAutoCancel(true)
            .extend(watch);
        try {
            manager.notify(item.habitId, NOTIFICATION_ID, builder.build());
            return true;
        } catch (SecurityException error) {
            // Notification permission withdrawn meanwhile.
            return false;
        }
    }
}
