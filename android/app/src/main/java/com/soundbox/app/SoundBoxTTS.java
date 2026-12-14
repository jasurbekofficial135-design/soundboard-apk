package com.soundbox.app;

import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.Locale;

/**
 * Native Android Text-to-Speech bridge.
 * Capacitor's WebView (android.webkit) does not reliably provide
 * window.speechSynthesis, so Voice Box speaks through the platform
 * android.speech.tts engine instead. Pitch/rate implement the presets.
 */
@CapacitorPlugin(name = "SoundBoxTTS")
public class SoundBoxTTS extends Plugin implements TextToSpeech.OnInitListener {

    private TextToSpeech tts;
    private boolean ready = false;
    private PluginCall pendingCall;
    private String pendingText;
    private float pendingPitch = 1f;
    private float pendingRate = 1f;
    private float pendingVolume = 1f;

    @Override
    public void load() {
        tts = new TextToSpeech(getContext(), this);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String utteranceId) {
            }

            @Override
            public void onDone(String utteranceId) {
                resolvePending();
            }

            @Override
            public void onError(String utteranceId) {
                rejectPending("Speech synthesis error.");
            }

            @Override
            public void onError(String utteranceId, int errorCode) {
                rejectPending("Speech synthesis error (" + errorCode + ").");
            }
        });
    }

    @Override
    public void onInit(int status) {
        if (status == TextToSpeech.SUCCESS) {
            Locale locale = Locale.getDefault();
            int langResult = tts.setLanguage(locale);
            if (langResult == TextToSpeech.LANG_MISSING_DATA || langResult == TextToSpeech.LANG_NOT_SUPPORTED) {
                tts.setLanguage(Locale.ENGLISH);
            }
            ready = true;
            if (pendingCall != null) {
                speakNow(pendingText, pendingPitch, pendingRate, pendingVolume);
            }
        } else {
            rejectPending("Text-to-speech engine failed to initialise.");
        }
    }

    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            call.reject("No text to speak.");
            return;
        }
        double pitch = call.getDouble("pitch", 1.0);
        double rate = call.getDouble("rate", 1.0);
        double volume = call.getDouble("volume", 1.0);
        pendingText = text.trim();
        pendingPitch = (float) pitch;
        pendingRate = (float) rate;
        pendingVolume = (float) volume;
        pendingCall = call;
        if (ready) {
            speakNow(pendingText, pendingPitch, pendingRate, pendingVolume);
        }
        // Otherwise onInit() will speak once the engine is ready.
    }

    private void speakNow(String text, float pitch, float rate, float volume) {
        tts.setPitch(pitch);
        tts.setSpeechRate(rate);
        Bundle params = new Bundle();
        params.putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, Math.max(0f, Math.min(1f, volume)));
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, params, "soundbox-tts");
    }

    @PluginMethod
    public void stop(PluginCall call) {
        if (tts != null) {
            tts.stop();
        }
        // The JS side treats "stopped" as a normal end, not an error.
        resolvePending();
        if (call != null) {
            call.resolve();
        }
    }

    private void resolvePending() {
        if (pendingCall != null) {
            PluginCall call = pendingCall;
            pendingCall = null;
            JSObject result = new JSObject();
            result.put("status", "done");
            call.resolve(result);
        }
    }

    private void rejectPending(String message) {
        if (pendingCall != null) {
            PluginCall call = pendingCall;
            pendingCall = null;
            call.reject(message);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (tts != null) {
            tts.stop();
            tts.shutdown();
            tts = null;
            ready = false;
        }
        super.handleOnDestroy();
    }
}
