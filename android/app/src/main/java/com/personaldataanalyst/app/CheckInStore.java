package com.personaldataanalyst.app;

import android.annotation.SuppressLint;
import android.content.Context;
import android.content.SharedPreferences;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;

/**
 * Storage of the mood check-ins on the phone (app-private, never synced,
 * Android backup disabled):
 * - SharedPreferences "check_ins", key "config": the settings chosen in the
 *   app (JSON text written by the app: enabled, habitId, times, buttons,
 *   texts). Kept here so check-ins work while the app is closed.
 * - key "lastHandledAt": until when (UTC ms) check-ins were handled, so an
 *   alarm shows each check-in once.
 * - check-ins/taps.jsonl: one JSON line per tapped button, appended at the
 *   tap. A line is removed only after the app has saved it as an entry (or
 *   the user discarded it): nothing is lost if the phone is offline or the
 *   app is closed.
 * Lines are kept exactly as written; the app validates them.
 */
final class CheckInStore {

    private static final String PREFS = "check_ins";
    private static final String CONFIG_KEY = "config";
    private static final String LAST_HANDLED_KEY = "lastHandledAt";
    private static final Object LOCK = new Object();

    private CheckInStore() {}

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static String readConfig(Context context) {
        return prefs(context).getString(CONFIG_KEY, null);
    }

    // commit(), not apply(): the alarm is set right after from these settings.
    @SuppressLint("ApplySharedPref")
    static void writeConfig(Context context, String json) {
        prefs(context).edit().putString(CONFIG_KEY, json).commit();
    }

    // commit(), not apply(): the alarm is set right after from these settings.
    @SuppressLint("ApplySharedPref")
    static void clearConfig(Context context) {
        prefs(context).edit().remove(CONFIG_KEY).remove(LAST_HANDLED_KEY).commit();
    }

    static long readLastHandled(Context context) {
        return prefs(context).getLong(LAST_HANDLED_KEY, 0L);
    }

    static void writeLastHandled(Context context, long atMs) {
        prefs(context).edit().putLong(LAST_HANDLED_KEY, atMs).apply();
    }

    private static File tapsFile(Context context) throws IOException {
        File dir = new File(context.getFilesDir(), "check-ins");
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("Could not create the check-ins folder");
        return new File(dir, "taps.jsonl");
    }

    static void appendTap(Context context, String line) throws IOException {
        synchronized (LOCK) {
            try (Writer writer = new OutputStreamWriter(new FileOutputStream(tapsFile(context), true), StandardCharsets.UTF_8)) {
                writer.write(line.replace('\n', ' ') + "\n");
            }
        }
    }

    static List<String> readTaps(Context context) throws IOException {
        synchronized (LOCK) {
            return readLines(tapsFile(context));
        }
    }

    /** Removes these exact lines (one occurrence each); other lines stay. */
    static void removeTaps(Context context, Set<String> lines) throws IOException {
        synchronized (LOCK) {
            File file = tapsFile(context);
            List<String> kept = new ArrayList<>();
            for (String line : readLines(file)) {
                if (!lines.contains(line)) kept.add(line);
            }
            // Written to a new file first, then swapped: a crash never
            // leaves a half-written file.
            File next = new File(file.getParentFile(), "taps.jsonl.new");
            try (Writer writer = new OutputStreamWriter(new FileOutputStream(next, false), StandardCharsets.UTF_8)) {
                for (String line : kept) writer.write(line + "\n");
            }
            if (!next.renameTo(file)) throw new IOException("Could not update the check-ins file");
        }
    }

    /** "Delete all data on this device": the taps not yet saved go too. */
    static void clearTaps(Context context) throws IOException {
        synchronized (LOCK) {
            File file = tapsFile(context);
            if (file.exists() && !file.delete()) throw new IOException("Could not delete the check-ins file");
        }
    }

    private static List<String> readLines(File file) throws IOException {
        List<String> lines = new ArrayList<>();
        if (!file.exists()) return lines;
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(new FileInputStream(file), StandardCharsets.UTF_8))) {
            String line;
            while ((line = reader.readLine()) != null) {
                if (!line.trim().isEmpty()) lines.add(line);
            }
        }
        return lines;
    }
}
