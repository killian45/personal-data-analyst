package com.personaldataanalyst.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.util.Log;

import androidx.core.app.NotificationManagerCompat;

import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

import java.util.TimeZone;
import java.util.UUID;

/**
 * A value button was tapped (on the phone or the watch). Saves the tap on
 * the phone (CheckInStore) with its own identifier, the moment and the
 * timezone, then removes the notification. The app is not opened: it turns
 * the tap into an entry the next time it starts or comes back to the screen.
 */
public class CheckInTapReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String habitId = intent.getStringExtra(CheckInNotifier.EXTRA_HABIT_ID);
        String valueJson = intent.getStringExtra(CheckInNotifier.EXTRA_VALUE_JSON);
        if (habitId == null || valueJson == null) return;
        try {
            JSONObject tap = new JSONObject();
            tap.put("id", UUID.randomUUID().toString());
            tap.put("at", System.currentTimeMillis());
            tap.put("timezone", TimeZone.getDefault().getID());
            tap.put("habitId", habitId);
            String reminderId = intent.getStringExtra(CheckInNotifier.EXTRA_REMINDER_ID);
            if (reminderId != null) tap.put("reminderId", reminderId);
            tap.put("value", new JSONTokener(valueJson).nextValue());
            tap.put("label", intent.getStringExtra(CheckInNotifier.EXTRA_LABEL));
            tap.put("button", intent.getIntExtra(CheckInNotifier.EXTRA_BUTTON, -1));
            CheckInStore.appendTap(context, tap.toString());
            NotificationManagerCompat.from(context).cancel(habitId, CheckInNotifier.NOTIFICATION_ID);
        } catch (JSONException | java.io.IOException error) {
            // The notification stays, so the user can tap again.
            Log.e("CheckIn", "Could not save the check-in", error);
        }
    }
}
