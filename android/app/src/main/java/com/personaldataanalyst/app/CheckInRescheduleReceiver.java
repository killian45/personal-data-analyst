package com.personaldataanalyst.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Android forgets alarms when the phone restarts and when the app is
 * updated; a clock or timezone change moves the next local time. Each of
 * these sets the next check-in again (nothing happens when they are off).
 */
public class CheckInRescheduleReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
            || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
            || Intent.ACTION_TIMEZONE_CHANGED.equals(action)
            || Intent.ACTION_TIME_CHANGED.equals(action)) {
            CheckInNotifier.scheduleNext(context);
        }
    }
}
