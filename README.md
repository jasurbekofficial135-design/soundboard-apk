# 🔊 SoundBox

Neon dark-mode soundboard & voice-prank studio. Capacitor-wrapped Android app — everything works **100% offline**: all 14 sound effects are synthesized live with the Web Audio API, no MP3 files.

## Features
- **14 synth pads** — Airhorn, Bass Drop, Ba-Dum-Tss, Siren, Laser, Victory Fanfare, Wrong Buzzer, Boing, Applause, Drumroll, Alien UFO, Phone Ring, Slide Whistle, Level Up
- **Voice Box** — type anything, pick a preset (Normal, Deep Robot, High Chipmunk, Slow-Mo Giant, Fast Announcer), tap Speak (Web Speech TTS)
- **Controls** — master volume slider, 🛑 Stop All panic button (also `Esc`), Combo Mode toggle (layer sounds or solo)
- **Mobile polish** — portrait-responsive neon UI, tap animations, haptic vibration (Capacitor Haptics + `VIBRATE` permission, vibrate fallback on web)

## Run / build
```bash
npm install
npx cap sync android                # copy www/ into the Android project
npm run open                        # open in Android Studio (local)
```

## Download the APK
Every push to `main` triggers **`.github/workflows/build-apk.yml`** (Java 17 → `./gradlew assembleDebug`) on GitHub Actions. When it finishes green, download the **`SoundBox-APK`** artifact (contains `SoundBox.apk`) from the run page, transfer it to your phone, and install (allow “install unknown apps”).

## Stack
HTML/CSS/JS (`www/`) · Capacitor 7 (`com.soundbox.app`) · `@capacitor/haptics` · Web Audio API synth engine · Web Speech API
