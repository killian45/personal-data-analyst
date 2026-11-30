package com.personaldataanalyst.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.speech.RecognitionListener;
import android.speech.RecognitionSupport;
import android.speech.RecognitionSupportCallback;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import androidx.annotation.NonNull;
import androidx.annotation.RequiresApi;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/**
 * Voice logging, step 2 (docs/VOICE_LOGGING_PLAN.md): speech to text
 * ON THE PHONE ONLY.
 *
 * - Uses Android's on-device recogniser (SpeechRecognizer
 *   .createOnDeviceSpeechRecognizer, Android 12+). There is deliberately
 *   no fallback to the ordinary recogniser, which may send the voice to
 *   an online service. On older Android versions, or a phone without an
 *   on-device recogniser, voice logging is reported as unavailable.
 * - The audio is never stored by this app: only the recognised text is
 *   returned to the web app, which reads it with simple rules (no AI).
 * - Only RECORD_AUDIO is requested, and only when the user first uses
 *   voice logging.
 * - Android's recogniser must be used from the main thread.
 */
@CapacitorPlugin(
    name = "SpeechInput",
    permissions = { @Permission(strings = { Manifest.permission.RECORD_AUDIO }, alias = "microphone") }
)
public class SpeechInputPlugin extends Plugin {

    /** The recogniser of the current recording, or null. Main thread only. */
    private SpeechRecognizer recognizer;
    /** The pending listen() call, or null. Main thread only. */
    private PluginCall listenCall;
    /** Kept while a language download is being started (released on the next use). */
    private SpeechRecognizer downloadRecognizer;

    // ------------------------------------------------------------------
    // Permission

    private static String stateName(PermissionState state) {
        if (state == PermissionState.GRANTED) return "granted";
        if (state == PermissionState.DENIED) return "denied";
        return "prompt";
    }

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("state", stateName(getPermissionState("microphone")));
        call.resolve(result);
    }

    /** Shows Android's microphone prompt if needed; resolves with the resulting state. */
    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            checkPermission(call);
            return;
        }
        requestPermissionForAlias("microphone", call, "permissionCallback");
    }

    @PermissionCallback
    private void permissionCallback(PluginCall call) {
        checkPermission(call);
    }

    // ------------------------------------------------------------------
    // Availability and language packs

    private boolean onDeviceAvailable() {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext());
    }

    private static Intent recognitionIntent(String language) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
        // Belt and braces: the on-device recogniser is offline anyway.
        intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true);
        return intent;
    }

    private static String readLanguage(PluginCall call) {
        String language = call.getString("language");
        if (language == null || !language.matches("[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*")) return null;
        return language;
    }

    private static boolean containsLanguage(List<String> languages, String language) {
        if (languages == null) return false;
        String wanted = language.toLowerCase(Locale.ROOT).replace('_', '-');
        for (String candidate : languages) {
            if (candidate != null && candidate.toLowerCase(Locale.ROOT).replace('_', '-').equals(wanted)) return true;
        }
        return false;
    }

    /**
     * { onDevice: whether an on-device recogniser exists,
     *   language: "installed" | "downloading" | "downloadable" | "unsupported" | "unknown" }
     * "unknown" when Android cannot tell (Android 12, or the check failed).
     */
    @PluginMethod
    public void getStatus(PluginCall call) {
        String language = readLanguage(call);
        if (language == null) {
            call.reject("Invalid language.", "invalidLanguage");
            return;
        }
        getBridge().executeOnMainThread(() -> {
            if (!onDeviceAvailable()) {
                resolveStatus(call, false, "unknown");
                return;
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                resolveStatus(call, true, "unknown");
                return;
            }
            checkLanguageSupport(call, language);
        });
    }

    private static void resolveStatus(PluginCall call, boolean onDevice, String language) {
        JSObject result = new JSObject();
        result.put("onDevice", onDevice);
        result.put("language", language);
        call.resolve(result);
    }

    @RequiresApi(api = Build.VERSION_CODES.TIRAMISU)
    private void checkLanguageSupport(PluginCall call, String language) {
        SpeechRecognizer checker = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
        checker.checkRecognitionSupport(
            recognitionIntent(language),
            getContext().getMainExecutor(),
            new RecognitionSupportCallback() {
                @Override
                public void onSupportResult(@NonNull RecognitionSupport support) {
                    String state;
                    if (containsLanguage(support.getInstalledOnDeviceLanguages(), language)) state = "installed";
                    else if (containsLanguage(support.getPendingOnDeviceLanguages(), language)) state = "downloading";
                    else if (containsLanguage(support.getSupportedOnDeviceLanguages(), language)) state = "downloadable";
                    else state = "unsupported";
                    checker.destroy();
                    resolveStatus(call, true, state);
                }

                @Override
                public void onError(int error) {
                    checker.destroy();
                    resolveStatus(call, true, "unknown");
                }
            }
        );
    }

    /** Asks Android to download the on-device speech pack of a language (Android 13+). */
    @PluginMethod
    public void downloadLanguage(PluginCall call) {
        String language = readLanguage(call);
        if (language == null) {
            call.reject("Invalid language.", "invalidLanguage");
            return;
        }
        getBridge().executeOnMainThread(() -> {
            if (!onDeviceAvailable()) {
                call.reject("Speech recognition on the phone is not available.", "onDeviceUnavailable");
                return;
            }
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
                call.reject("This Android version cannot download speech packs from the app.", "downloadUnsupported");
                return;
            }
            startDownload(language);
            call.resolve();
        });
    }

    @RequiresApi(api = Build.VERSION_CODES.TIRAMISU)
    private void startDownload(String language) {
        releaseDownloadRecognizer();
        downloadRecognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
        downloadRecognizer.triggerModelDownload(recognitionIntent(language));
    }

    private void releaseDownloadRecognizer() {
        if (downloadRecognizer != null) {
            downloadRecognizer.destroy();
            downloadRecognizer = null;
        }
    }

    // ------------------------------------------------------------------
    // Recording

    /**
     * Records until stop() is called (user decision 2026-11-29: pauses to
     * think must not end the recording). Android's recogniser ends a round
     * after a silence, so a new round starts at once and the texts are put
     * together. Resolves with { text, alternatives }. The text heard so far
     * is sent as "partial" events ({ text }); "state" events say
     * "listening" and, after stop(), "processing". Errors reject with a
     * code (see errorCode()). The microphone is switched off after
     * MAX_RECORDING_MS whatever happens.
     */
    @PluginMethod
    public void listen(PluginCall call) {
        String language = readLanguage(call);
        if (language == null) {
            call.reject("Invalid language.", "invalidLanguage");
            return;
        }
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("Microphone access is not allowed.", "permission");
            return;
        }
        ArrayList<String> hints = readHints(call);
        // false: a short answer ("save", "cancel"): the recording ends at the first silence.
        boolean continuous = Boolean.TRUE.equals(call.getBoolean("continuous", true));
        getBridge().executeOnMainThread(() -> {
            if (listenCall != null) {
                call.reject("A recording is already in progress.", "busy");
                return;
            }
            if (!onDeviceAvailable() || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
                call.reject("Speech recognition on the phone is not available.", "onDeviceUnavailable");
                return;
            }
            startListening(call, language, hints, continuous);
        });
    }

    private static final int MAX_HINTS = 100;
    private static final int MAX_HINT_LENGTH = 100;

    /** The habit names and labels sent by the web app, so the recogniser favours them. */
    private static ArrayList<String> readHints(PluginCall call) {
        ArrayList<String> hints = new ArrayList<>();
        JSArray array = call.getArray("hints");
        if (array == null) return hints;
        for (int i = 0; i < array.length() && hints.size() < MAX_HINTS; i++) {
            String hint = array.optString(i, "").trim();
            if (!hint.isEmpty() && hint.length() <= MAX_HINT_LENGTH) hints.add(hint);
        }
        return hints;
    }

    /** Longest recording: the microphone is switched off after this. */
    private static final long MAX_RECORDING_MS = 5 * 60 * 1000L;
    /** Pause before the next round after a silence (avoids "busy" errors). */
    private static final long RESTART_DELAY_MS = 150L;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    /** Text of the finished rounds of the current recording. Main thread only. */
    private final StringBuilder heard = new StringBuilder();
    private String sessionLanguage;
    private ArrayList<String> sessionHints = new ArrayList<>();
    /** false: one round only (a short spoken answer). */
    private boolean sessionContinuous = true;
    private long sessionStartedAt;
    private boolean stopRequested;
    /** Identifies the current round; events of older rounds are ignored. */
    private int round;
    private Runnable pendingRestart;

    @RequiresApi(api = Build.VERSION_CODES.S)
    private void startListening(PluginCall call, String language, ArrayList<String> hints, boolean continuous) {
        listenCall = call;
        sessionLanguage = language;
        sessionHints = hints;
        sessionContinuous = continuous;
        heard.setLength(0);
        stopRequested = false;
        sessionStartedAt = SystemClock.elapsedRealtime();
        startRound();
    }

    @RequiresApi(api = Build.VERSION_CODES.S)
    private void startRound() {
        pendingRestart = null;
        destroyRecognizer();
        round += 1;
        recognizer = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
        recognizer.setRecognitionListener(new Listener(round));

        Intent intent = recognitionIntent(sessionLanguage);
        // Android 13+: favour these words (the recogniser may ignore the hint).
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !sessionHints.isEmpty()) {
            intent.putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, sessionHints);
        }
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        // Longer rounds where the recogniser honours these (many ignore them).
        long silence = sessionContinuous ? 5000L : 1500L;
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, silence);
        intent.putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, silence);
        recognizer.startListening(intent);
    }

    /** A round ended after a silence: listen again, or finish when stop() was asked or time is up. */
    private void roundEnded() {
        if (listenCall == null) return;
        boolean timeUp = SystemClock.elapsedRealtime() - sessionStartedAt >= MAX_RECORDING_MS;
        if (stopRequested || timeUp || !sessionContinuous) {
            finishWithHeard();
            return;
        }
        destroyRecognizer();
        pendingRestart = () -> {
            if (listenCall != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) startRound();
        };
        mainHandler.postDelayed(pendingRestart, RESTART_DELAY_MS);
    }

    private String heardWith(String partial) {
        String sofar = heard.toString().trim();
        if (partial == null || partial.trim().isEmpty()) return sofar;
        return sofar.isEmpty() ? partial.trim() : sofar + " " + partial.trim();
    }

    private void sendHeard(String text) {
        JSObject data = new JSObject();
        data.put("text", text);
        notifyListeners("partial", data);
    }

    private void sendState(String value) {
        JSObject data = new JSObject();
        data.put("state", value);
        notifyListeners("state", data);
    }

    private void finishWithHeard() {
        String text = heard.toString().trim();
        if (text.isEmpty()) finishWithError("Nothing was recognised.", "noMatch");
        else finishWithResult(text, Collections.singletonList(text));
    }

    /** Ends the recording now; listen() resolves with everything heard. */
    @PluginMethod
    public void stop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            if (listenCall != null) {
                stopRequested = true;
                sendState("processing");
                if (pendingRestart != null) {
                    // Between two rounds: nothing more to wait for.
                    finishWithHeard();
                } else if (recognizer != null) {
                    // The last round's words arrive in onResults, then roundEnded() finishes.
                    recognizer.stopListening();
                }
            }
            call.resolve();
        });
    }

    /** Abandons the recording; listen() rejects with "cancelled". */
    @PluginMethod
    public void cancel(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            finishWithError("Recording cancelled.", "cancelled");
            call.resolve();
        });
    }

    private void finishWithResult(String text, List<String> alternatives) {
        PluginCall call = listenCall;
        release();
        if (call == null) return;
        JSObject result = new JSObject();
        result.put("text", text);
        result.put("alternatives", new JSArray(alternatives));
        call.resolve(result);
    }

    private void finishWithError(String message, String code) {
        PluginCall call = listenCall;
        if (recognizer != null) recognizer.cancel();
        release();
        if (call != null) call.reject(message, code);
    }

    private void destroyRecognizer() {
        if (recognizer != null) {
            recognizer.destroy();
            recognizer = null;
        }
    }

    private void release() {
        if (pendingRestart != null) {
            mainHandler.removeCallbacks(pendingRestart);
            pendingRestart = null;
        }
        destroyRecognizer();
        listenCall = null;
        heard.setLength(0);
    }

    private static String errorCode(int error) {
        switch (error) {
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "noSpeech";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "noMatch";
            case SpeechRecognizer.ERROR_AUDIO:
                return "audio";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "permission";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
            case SpeechRecognizer.ERROR_TOO_MANY_REQUESTS:
                return "busy";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
                return "languageNotSupported";
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "languageUnavailable";
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
            case SpeechRecognizer.ERROR_SERVER:
            case SpeechRecognizer.ERROR_SERVER_DISCONNECTED:
            case SpeechRecognizer.ERROR_CLIENT:
            default:
                return "failed";
        }
    }

    private class Listener implements RecognitionListener {
        private final int id;

        Listener(int id) {
            this.id = id;
        }

        private boolean current() {
            return id == round && listenCall != null;
        }

        @Override
        public void onReadyForSpeech(Bundle params) {
            if (current() && !stopRequested) sendState("listening");
        }

        @Override
        public void onEndOfSpeech() {}

        @Override
        public void onPartialResults(Bundle partialResults) {
            if (!current()) return;
            ArrayList<String> texts = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (texts == null || texts.isEmpty()) return;
            sendHeard(heardWith(texts.get(0)));
        }

        @Override
        public void onResults(Bundle results) {
            if (!current()) return;
            ArrayList<String> texts = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            if (texts != null && !texts.isEmpty() && texts.get(0) != null && !texts.get(0).trim().isEmpty()) {
                String text = heardWith(texts.get(0));
                heard.setLength(0);
                heard.append(text);
                sendHeard(text);
            }
            roundEnded();
        }

        @Override
        public void onError(int error) {
            if (!current()) return;
            if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                // A silence: keep recording (or finish if stop() was asked).
                roundEnded();
            } else if (heard.length() > 0) {
                // Keep what was already heard rather than losing it.
                finishWithHeard();
            } else {
                finishWithError("Speech recognition failed (" + error + ").", errorCode(error));
            }
        }

        @Override
        public void onBeginningOfSpeech() {}

        @Override
        public void onRmsChanged(float rmsdB) {}

        @Override
        public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEvent(int eventType, Bundle params) {}
    }

    // ------------------------------------------------------------------
    // App lifecycle: never keep the microphone when the app leaves the screen.

    @Override
    protected void handleOnPause() {
        // The microphone goes off at once; what was already heard is kept.
        getBridge().executeOnMainThread(() -> {
            if (listenCall == null) return;
            if (recognizer != null) recognizer.cancel();
            if (heard.length() > 0) finishWithHeard();
            else finishWithError("Recording stopped: the app left the screen.", "cancelled");
        });
    }

    @Override
    protected void handleOnDestroy() {
        finishWithError("Recording stopped.", "cancelled");
        releaseDownloadRecognizer();
    }

    // ------------------------------------------------------------------
    // The "Log by voice" shortcut (long-press on the app icon,
    // res/xml/shortcuts.xml): the web app opens Data Logging and records.
    // The microphone still starts only from the web app, after the usual
    // checks, and nothing is saved without the check screen.

    public static final String ACTION_VOICE_LOG = "com.personaldataanalyst.app.VOICE_LOG";

    /** Whether the app was opened by the shortcut; true only once. */
    @PluginMethod
    public void takeShortcut(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            boolean requested = false;
            if (getActivity() != null) {
                Intent intent = getActivity().getIntent();
                if (intent != null && ACTION_VOICE_LOG.equals(intent.getAction())) {
                    requested = true;
                    // Not again after a reload of the page.
                    intent.setAction(Intent.ACTION_MAIN);
                }
            }
            JSObject result = new JSObject();
            result.put("voiceLog", requested);
            call.resolve(result);
        });
    }

    /** The shortcut was used while the app was already open. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (intent != null && ACTION_VOICE_LOG.equals(intent.getAction())) {
            notifyListeners("shortcut", new JSObject(), true);
        }
    }
}
