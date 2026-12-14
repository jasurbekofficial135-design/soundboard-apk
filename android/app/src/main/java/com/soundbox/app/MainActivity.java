package com.soundbox.app;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Native Text-to-Speech (WebView speechSynthesis is unreliable on Android)
        registerPlugin(SoundBoxTTS.class);
    }
}
