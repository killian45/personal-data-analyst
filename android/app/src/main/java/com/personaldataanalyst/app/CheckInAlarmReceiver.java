package com.personaldataanalyst.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * A check-in time has come (alarm set by CheckInNotifier): shows the
 * notification of each habit due since the last alarm, unless check-ins
 * were turned off or it is more than 2 hours late (phone asleep or
 * switched off); then sets the next alarm.
 */
public class CheckInAlarmReceiver extends BroadcastReceiver {

    @Override
    public void onReceive(Context context, Intent intent) {
        CheckInNotifier.showDue(context);
        CheckInNotifier.scheduleNext(context);
    }
}
