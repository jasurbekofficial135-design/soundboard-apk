# 🔊 SoundBox

Neon dark-mode soundboard & voice-prank studio. Capacitor-wrapped Android app — everything works **100% offline**: all 15 sound effects are synthesized live with the Web Audio API, no MP3 files.

## Features
- **15 synth pads** — Airhorn, Bass Drop, Ba-Dum-Tss, Siren, Laser, Victory Fanfare, Wrong Buzzer, Boing, Applause, Drumroll, Alien UFO, Phone Ring, Slide Whistle, Level Up, Fart 💨
- **Voice Box** — type anything, pick a preset (Normal, Deep Robot, High Chipmunk, Slow-Mo Giant, Fast Announcer, Alien) — tapping a preset instantly previews your typed text in that voice. Uses native Android Text-to-Speech (reliable in WebView) with Web Speech fallback
- **Controls** — master volume slider, 🛑 Stop All panic button (also `Esc`), Combo Mode toggle (layer sounds or solo), 🔁 Loop Mode (pads repeat until tapped again / Stop All) and 🔁 Loop voice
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
HTML/CSS/JS (`www/`) · Capacitor 7 (`com.soundbox.app`) · `@capacitor/haptics` · Web Audio API synth engine · native Android TTS plugin (`SoundBoxTTS`) · Web Speech fallback
