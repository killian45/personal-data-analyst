package com.personaldataanalyst.app;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONException;

import java.io.IOException;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * Check-ins (Phase 2): the app's settings, the notification
 * permission (Android 13+, asked only when the user turns check-ins on),
 * and the taps saved on the phone (read, then removed once saved).
 * Wrapper: src/checkIns/checkInPlugin.ts.
 */
@CapacitorPlugin(
    name = "CheckIns",
    permissions = { @Permission(strings = { Manifest.permission.POST_NOTIFICATIONS }, alias = "notifications") }
)
public class CheckInPlugin extends Plugin {

    private String notificationState() {
        if (NotificationManagerCompat.from(getContext()).areNotificationsEnabled()) return "granted";
        // Before Android 13 there is nothing to ask: notifications were turned off in Settings.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return "denied";
        return getPermissionState("notifications") == PermissionState.DENIED ? "denied" : "prompt";
    }

    @PluginMethod
    public void getState(PluginCall call) {
        JSObject result = new JSObject();
        result.put("notifications", notificationState());
        call.resolve(result);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU || "granted".equals(notificationState())) {
            getState(call);
            return;
        }
        requestPermissionForAlias("notifications", call, "permissionCallback");
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        getState(call);
    }

    /** Saves the settings (JSON text) and sets the next alarm; resolves { nextAt } (UTC ms or null). */
    @PluginMethod
    public void configure(PluginCall call) {
        String config = call.getString("config");
        if (config == null) {
            call.reject("Missing settings.");
            return;
        }
        CheckInStore.writeConfig(getContext(), config);
        CheckInNotifier.Config parsed = CheckInNotifier.readConfig(getContext());
        if (parsed == null) {
            call.reject("Unreadable settings.");
            return;
        }
        CheckInNotifier.ensureChannel(getContext(), parsed.channelName);
        // Times already passed today are not shown now: only those to come.
        CheckInStore.writeLastHandled(getContext(), System.currentTimeMillis());
        if (CheckInNotifier.usable(parsed)) CheckInNotifier.cancelRemoved(getContext(), parsed);
        else CheckInNotifier.cancelAll(getContext());
        Long next = CheckInNotifier.scheduleNext(getContext());
        JSObject result = new JSObject();
        result.put("nextAt", next);
        call.resolve(result);
    }

    /** Shows one reminder's notification now (to try it): { reminderId }. */
    @PluginMethod
    public void showNow(PluginCall call) {
        String reminderId = call.getString("reminderId", "");
        JSObject result = new JSObject();
        result.put("shown", CheckInNotifier.showNow(getContext(), reminderId == null ? "" : reminderId));
        call.resolve(result);
    }

    @PluginMethod
    public void readTaps(PluginCall call) {
        try {
            JSArray lines = new JSArray();
            for (String line : CheckInStore.readTaps(getContext())) lines.put(line);
            JSObject result = new JSObject();
            result.put("lines", lines);
            call.resolve(result);
        } catch (IOException error) {
            call.reject("Could not read the check-ins saved on the phone.", error);
        }
    }

    @PluginMethod
    public void removeTaps(PluginCall call) {
        JSArray array = call.getArray("lines");
        if (array == null) {
            call.reject("Missing lines.");
            return;
        }
        try {
            List<String> list = array.toList();
            Set<String> lines = new HashSet<>(list);
            CheckInStore.removeTaps(getContext(), lines);
            call.resolve();
        } catch (JSONException | IOException error) {
            call.reject("Could not update the check-ins saved on the phone.", error);
        }
    }

    /** "Delete all data on this device": check-ins off, settings and unsaved taps removed. */
    @PluginMethod
    public void clearAll(PluginCall call) {
        try {
            CheckInNotifier.cancelAll(getContext());
            CheckInStore.clearConfig(getContext());
            CheckInStore.clearTaps(getContext());
            call.resolve();
        } catch (IOException error) {
            call.reject("Could not delete the check-ins saved on the phone.", error);
        }
    }

    /** Opens this app's page in Android Settings (notifications or battery). */
    @PluginMethod
    public void openSettings(PluginCall call) {
        String which = call.getString("which", "app");
        Intent intent;
        if ("notifications".equals(which)) {
            intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getContext().getPackageName()));
        }
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
