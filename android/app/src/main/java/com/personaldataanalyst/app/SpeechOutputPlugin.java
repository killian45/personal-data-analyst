package com.personaldataanalyst.app;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Reads a text aloud with Android's text-to-speech (voice logging: the
 * check screen's recap, docs/VOICE_LOGGING_PLAN.md).
 *
 * Privacy: only voices installed on the phone are used (a voice that
 * needs the network is never chosen), so the text never leaves the phone.
 * Without an installed voice for the language, speak() fails with
 * "noOfflineVoice" and nothing is read.
 *
 * speak() resolves when the reading ends: { completed: true }, or
 * { completed: false } when it was stopped or replaced by another one.
 */
@CapacitorPlugin(name = "SpeechOutput")
public class SpeechOutputPlugin extends Plugin {

    private final Handler main = new Handler(Looper.getMainLooper());
    private TextToSpeech tts;
    /** null: starting; true: ready; false: text-to-speech is not available. */
    private Boolean ready;
    private final List<Runnable> waiting = new ArrayList<>();
    private PluginCall current;
    private String currentId;
    private int counter = 0;

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        String language = call.getString("language", "en-US");
        if (text == null || text.trim().isEmpty()) {
            call.resolve(result(true));
            return;
        }
        main.post(() -> whenReady(call, () -> startSpeaking(call, text, language)));
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            stopCurrent();
            call.resolve();
        });
    }

    private void whenReady(PluginCall call, Runnable then) {
        if (Boolean.TRUE.equals(ready)) {
            then.run();
            return;
        }
        if (Boolean.FALSE.equals(ready)) {
            call.reject("Text-to-speech is not available on this phone.", "unavailable");
            return;
        }
        waiting.add(then);
        if (tts != null) return;
        tts = new TextToSpeech(getContext(), status -> main.post(() -> {
            ready = status == TextToSpeech.SUCCESS;
            List<Runnable> toRun = new ArrayList<>(waiting);
            waiting.clear();
            if (Boolean.TRUE.equals(ready)) {
                tts.setOnUtteranceProgressListener(new Progress());
                for (Runnable runnable : toRun) runnable.run();
            } else {
                call.reject("Text-to-speech is not available on this phone.", "unavailable");
            }
        }));
    }

    private void startSpeaking(PluginCall call, String text, String language) {
        Voice voice = offlineVoice(Locale.forLanguageTag(language));
        if (voice == null) {
            call.reject("No voice for this language is installed on the phone.", "noOfflineVoice");
            return;
        }
        stopCurrent();
        tts.setVoice(voice);
        counter += 1;
        currentId = "recap-" + counter;
        current = call;
        String limited = text.length() > TextToSpeech.getMaxSpeechInputLength()
            ? text.substring(0, TextToSpeech.getMaxSpeechInputLength())
            : text;
        int status = tts.speak(limited, TextToSpeech.QUEUE_FLUSH, new Bundle(), currentId);
        if (status != TextToSpeech.SUCCESS) {
            current = null;
            currentId = null;
            call.reject("The text could not be read aloud.", "failed");
        }
    }

    /** An installed voice (no network needed) for the language, same country first. */
    private Voice offlineVoice(Locale wanted) {
        Set<Voice> voices = tts.getVoices();
        if (voices == null) return null;
        Voice best = null;
        int bestScore = -1;
        for (Voice voice : voices) {
            if (voice.isNetworkConnectionRequired()) continue;
            if (voice.getFeatures() != null && voice.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
            Locale locale = voice.getLocale();
            if (locale == null || !locale.getLanguage().equals(wanted.getLanguage())) continue;
            int score = voice.getQuality() + (locale.getCountry().equals(wanted.getCountry()) ? 1000 : 0);
            if (score > bestScore) {
                best = voice;
                bestScore = score;
            }
        }
        return best;
    }

    /** Stops the reading in progress; its speak() resolves with completed: false. */
    private void stopCurrent() {
        PluginCall call = current;
        current = null;
        currentId = null;
        if (tts != null && Boolean.TRUE.equals(ready)) tts.stop();
        if (call != null) call.resolve(result(false));
    }

    private void finish(String utteranceId, boolean completed, boolean failed) {
        main.post(() -> {
            if (current == null || !utteranceId.equals(currentId)) return;
            PluginCall call = current;
            current = null;
            currentId = null;
            if (failed) call.reject("The text could not be read aloud.", "failed");
            else call.resolve(result(completed));
        });
    }

    private static JSObject result(boolean completed) {
        JSObject object = new JSObject();
        object.put("completed", completed);
        return object;
    }

    private class Progress extends UtteranceProgressListener {
        @Override
        public void onStart(String utteranceId) {}

        @Override
        public void onDone(String utteranceId) {
            finish(utteranceId, true, false);
        }

        @Override
        @Deprecated
        public void onError(String utteranceId) {
            finish(utteranceId, false, true);
        }

        @Override
        public void onError(String utteranceId, int errorCode) {
            finish(utteranceId, false, true);
        }

        @Override
        public void onStop(String utteranceId, boolean interrupted) {
            finish(utteranceId, false, false);
        }
    }

    /** Leaving the app stops the reading. */
    @Override
    protected void handleOnPause() {
        main.post(this::stopCurrent);
    }

    @Override
    protected void handleOnDestroy() {
        main.post(() -> {
            stopCurrent();
            if (tts != null) tts.shutdown();
            tts = null;
            ready = null;
        });
    }
}
