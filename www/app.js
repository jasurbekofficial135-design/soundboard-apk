"use strict";
const $ = s => document.querySelector(s);
const statusEl = $("#status"), liveBadge = $("#liveBadge"), liveText = liveBadge.querySelector("span");

/* ---------- Haptics: Capacitor plugin when native, else navigator.vibrate ---------- */
async function buzz(kind = "light") {
  try {
    const H = window.Capacitor?.Plugins?.Haptics;
    if (H?.impact) {
      await H.impact({ style: kind === "heavy" ? "HEAVY" : kind === "medium" ? "MEDIUM" : "LIGHT" });
      return;
    }
  } catch (e) { /* fall through */ }
  try { navigator.vibrate?.(kind === "heavy" ? [60, 40, 90] : kind === "medium" ? 55 : 28); } catch (e) {}
}

/* ---------- Audio engine ---------- */
let ctx = null, master = null, noiseBuf = null;
const active = new Set();
const loops = new Map(); // padId -> {def, btn, timer}
let speakToken = 0;      // bump to cancel looping speech
const nativeTTS = () => window.Capacitor?.Plugins?.SoundBoxTTS || null;
const webSpeaking = () => { try { return !!window.speechSynthesis?.speaking; } catch(e){ return false; } };
function stopSpeech() {
  speakToken++;
  try { nativeTTS()?.stop(); } catch(e) {}
  try { window.speechSynthesis?.cancel(); } catch(e) {}
}
let volume = +(localStorage.getItem("sb-volume") ?? 85);

function ensureCtx() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) throw new Error("Web Audio not supported on this device.");
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = (volume / 100) * 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 8; comp.attack.value = 0.003; comp.release.value = 0.24;
    master.connect(comp); comp.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume();
  return ctx;
}
function distortCurve(amount = 60) {
  const n = 256, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i * 2) / n - 1; c[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x)); }
  return c;
}
/* Per-play bus so Stop-All can kill a sound instantly */
function makeSynth() {
  const bus = ctx.createGain(); bus.gain.value = 1; bus.connect(master);
  const entry = { bus, sources: [], timers: [] };
  const now = () => ctx.currentTime;
  function tone(o = {}) {
    const { type = "sine", f0 = 440, f1 = null, delay = 0, dur = 0.3, vol = 0.2, attack = 0.008, curve = null, dest = null } = o;
    const t = now() + delay, osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(Math.max(20, f0), t);
    if (f1 != null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    let node = osc;
    if (curve) { const ws = ctx.createWaveShaper(); ws.curve = curve; osc.connect(ws); node = ws; }
    node.connect(g); g.connect(dest || bus);
    osc.start(t); osc.stop(t + dur + 0.05); entry.sources.push(osc);
    return { osc, g, t };
  }
  function noise(o = {}) {
    const { delay = 0, dur = 0.3, vol = 0.2, type = "bandpass", f0 = 1200, f1 = null, q = 0.9, attack = 0.005, dest = null } = o;
    const t = now() + delay, src = ctx.createBufferSource();
    src.buffer = noiseBuf; src.loop = true; src.playbackRate.value = 0.7 + Math.random() * 0.6;
    const flt = ctx.createBiquadFilter(); flt.type = type; flt.frequency.setValueAtTime(f0, t); flt.Q.value = q;
    if (f1 != null) flt.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(flt); flt.connect(g); g.connect(dest || bus);
    src.start(t, Math.random()); src.stop(t + dur + 0.05); entry.sources.push(src);
    return { src, flt, g, t };
  }
  return { bus, entry, tone, noise, distort: distortCurve };
}
function stopEntry(entry) {
  entry.timers.forEach(clearTimeout);
  entry.sources.forEach(s => { try { s.stop(); } catch (e) {} });
  try { entry.bus.disconnect(); } catch (e) {}
  active.delete(entry);
  document.querySelectorAll(".pad.playing").forEach(p => { if (!active.size) p.classList.remove("playing"); });
  if (!active.size && !webSpeaking()) { liveBadge.classList.remove("playing"); liveText.textContent = "READY"; }
}
function stopAllSounds(say = true) {
  for (const [id, lp] of [...loops]) { clearTimeout(lp.timer); loops.delete(id); if (lp.btn) lp.btn.classList.remove("playing"); }
  [...active].forEach(stopEntry);
  document.querySelectorAll(".pad.playing").forEach(p => p.classList.remove("playing"));
  stopSpeech();
  liveBadge.classList.remove("playing"); liveText.textContent = "READY";
  if (say) { statusEl.textContent = "All sounds stopped. 🛑"; }
}

/* ---------- The 15 synthesized sounds ---------- */
const N = { C4: 261.63, D4: 293.66, E4: 329.63, G4: 392, A4: 440, Bb4: 466.16, C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, C6: 1046.5 };
const SOUNDS = [
  { id: "airhorn", name: "Airhorn", emoji: "📣", sub: "BWAAAH", c1: "#ff2e63", c2: "#ffb020", dur: 1150,
    play(s) { const c = s.distort(80); [0, .5].forEach(d => [N.Bb4, N.Bb4 * 2, N.Bb4 * 3.01].forEach((f, i) => s.tone({ type: "sawtooth", f0: f, f1: f * .985, delay: d, dur: d ? .62 : .34, vol: .16 - i * .03, curve: c }))); } },
  { id: "drop", name: "Bass Drop", emoji: "💥", sub: "WUB WUB", c1: "#7c3aed", c2: "#00e5ff", dur: 1350,
    play(s) { s.tone({ type: "sine", f0: 170, f1: 30, dur: 1.15, vol: .95, attack: .012 }); s.tone({ type: "sine", f0: 82, f1: 28, delay: .04, dur: .8, vol: .5 }); s.noise({ type: "lowpass", f0: 3000, f1: 120, dur: .9, vol: .28 }); s.tone({ type: "sawtooth", f0: 800, f1: 60, dur: .5, vol: .08 }); } },
  { id: "rimshot", name: "Ba-Dum-Tss", emoji: "🥁", sub: "RIMSHOT", c1: "#ffb020", c2: "#ff2e63", dur: 1250,
    play(s) { [[0, .7], [.17, .9]].forEach(([d, v]) => { s.noise({ delay: d, dur: .09, vol: v * .5, f0: 1900, q: .7 }); s.tone({ type: "triangle", f0: 195, f1: 120, delay: d, dur: .08, vol: v * .35 }); });
      s.noise({ delay: .34, dur: .85, vol: .5, type: "highpass", f0: 6500, attack: .002 }); s.tone({ type: "sine", f0: 6180, delay: .34, dur: .35, vol: .07 }); s.tone({ type: "sine", f0: 8100, delay: .36, dur: .25, vol: .05 }); } },
  { id: "siren", name: "Siren", emoji: "🚨", sub: "WEE-WOO", c1: "#ff3131", c2: "#00e5ff", dur: 1900,
    play(s) { [0, 6].forEach(det => { const o = s.tone({ type: "triangle", f0: 650, dur: 1.8, vol: .22, attack: .03 }); o.osc.detune.value = det;
      for (let i = 0; i < 4; i++) { const t = o.t + i * .45; o.osc.frequency.linearRampToValueAtTime(i % 2 ? 650 : 1280, t + .45); } }); } },
  { id: "laser", name: "Laser Blast", emoji: "🔫", sub: "PEW PEW", c1: "#00e5ff", c2: "#ff2ea6", dur: 900,
    play(s) { [0, .28].forEach((d, k) => { s.tone({ type: "sawtooth", f0: 1500 - k * 300, f1: 70, delay: d, dur: .26, vol: .3 }); s.tone({ type: "square", f0: 900 - k * 150, f1: 55, delay: d, dur: .22, vol: .1 }); }); s.noise({ delay: .6, dur: .18, vol: .25, f0: 3200, f1: 300, type: "bandpass" }); } },
  { id: "fanfare", name: "Victory Fanfare", emoji: "🏆", sub: "TA-DA!", c1: "#ffd60a", c2: "#ff8500", dur: 1700,
    play(s) { const seq = [N.C4, N.E4, N.G4, N.C5]; seq.forEach((f, i) => { s.tone({ type: "sawtooth", f0: f, delay: i * .15, dur: .22, vol: .2, curve: s.distort(12) }); s.tone({ type: "square", f0: f / 2, delay: i * .15, dur: .22, vol: .07 }); });
      [N.C5, N.E5, N.G5, N.C6].forEach(f => s.tone({ type: "sawtooth", f0: f, delay: .62, dur: .95, vol: .16, curve: s.distort(12) }));
      [.9, 1.05].forEach(d => s.noise({ delay: d, dur: .3, vol: .3, type: "highpass", f0: 6000 })); } },
  { id: "buzzer", name: "Wrong Buzzer", emoji: "🚫", sub: "FAIL", c1: "#ff2e63", c2: "#7c3aed", dur: 1050,
    play(s) { const c = s.distort(90); s.tone({ type: "square", f0: 139, dur: .95, vol: .3, curve: c }); s.tone({ type: "sawtooth", f0: 277, dur: .95, vol: .16, curve: c }); s.tone({ type: "square", f0: 69, dur: .95, vol: .22 }); } },
  { id: "boing", name: "Cartoon Boing", emoji: "🌀", sub: "SPROING", c1: "#00e5ff", c2: "#7bff62", dur: 950,
    play(s) { const o = s.tone({ type: "sine", f0: 140, f1: 320, dur: .85, vol: .4, attack: .01 });
      const lfo = ctx.createOscillator(), lg = ctx.createGain(), t = o.t;
      lfo.frequency.setValueAtTime(11, t); lfo.frequency.exponentialRampToValueAtTime(4, t + .85);
      lg.gain.setValueAtTime(150, t); lg.gain.exponentialRampToValueAtTime(8, t + .85);
      lfo.connect(lg); lg.connect(o.osc.frequency); lfo.start(t); lfo.stop(t + .9); s.entry.sources.push(lfo); } },
  { id: "applause", name: "Applause", emoji: "👏", sub: "BRAVA!", c1: "#7bff62", c2: "#ffd60a", dur: 1750,
    play(s) { s.noise({ dur: 1.5, vol: .12, f0: 1400, q: .5, attack: .25 });
      for (let i = 0; i < 34; i++) { const d = Math.random() * 1.25, v = .14 + Math.random() * .3;
        s.noise({ delay: d, dur: .045 + Math.random() * .03, vol: v, f0: 1100 + Math.random() * 1700, q: 1.4, attack: .001 });
        if (Math.random() > .6) s.noise({ delay: d + .02, dur: .03, vol: v * .6, f0: 2600, q: 2, attack: .001 }); } } },
  { id: "drumroll", name: "Drumroll", emoji: "🥁", sub: "BRRRR…", c1: "#ff8500", c2: "#ff2e63", dur: 1900,
    play(s) { for (let i = 0; i < 42; i++) { const p = i / 41, d = (p * p) * 1.25, v = .1 + p * .35;
        s.noise({ delay: d, dur: .04, vol: v, f0: 1700, q: .8, attack: .001 }); s.tone({ type: "triangle", f0: 185, f1: 130, delay: d, dur: .04, vol: v * .5 }); }
      s.noise({ delay: 1.32, dur: .55, vol: .45, type: "highpass", f0: 5800 }); s.tone({ type: "sine", f0: 440, delay: 1.32, dur: .3, vol: .2 }); } },
  { id: "ufo", name: "Alien UFO", emoji: "🛸", sub: "BEEP BOP", c1: "#7bff62", c2: "#00e5ff", dur: 1800,
    play(s) { const o = s.tone({ type: "sine", f0: 420, dur: 1.65, vol: .26, attack: .05 });
      const t = o.t; o.osc.frequency.linearRampToValueAtTime(980, t + .8); o.osc.frequency.linearRampToValueAtTime(520, t + 1.65);
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 7; lg.gain.value = 130;
      lfo.connect(lg); lg.connect(o.osc.frequency); lfo.start(t); lfo.stop(t + 1.7); s.entry.sources.push(lfo);
      [880, 1174, 880, 1568].forEach((f, i) => s.tone({ type: "sine", f0: f, delay: .2 + i * .32, dur: .22, vol: .1 })); } },
  { id: "ringtone", name: "Phone Ring", emoji: "📞", sub: "RING RING", c1: "#4cc9f0", c2: "#7c3aed", dur: 2200,
    play(s) { const on = (d, dur) => [440, 480].forEach(f => { const o = s.tone({ type: "sine", f0: f, delay: d, dur, vol: .16, attack: .01 }); o.g.gain.setValueAtTime(.16, o.t); });
      on(0, .75); on(1.05, .75); on(2.1, .9); } },
  { id: "whistle", name: "Slide Whistle", emoji: "🎵", sub: "FWEEEET", c1: "#ff2ea6", c2: "#00e5ff", dur: 1250,
    play(s) { const o = s.tone({ type: "sine", f0: 550, f1: 1850, dur: .6, vol: .3, attack: .02 }); s.tone({ type: "sine", f0: 1850, f1: 420, delay: .62, dur: .5, vol: .3, attack: .02 });
      const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = 28; lg.gain.value = 18;
      lfo.connect(lg); lg.connect(o.osc.frequency); lfo.start(o.t); lfo.stop(o.t + .65); s.entry.sources.push(lfo); } },
  { id: "fart", name: "Fart", emoji: "💨", sub: "PFFT!!!", c1: "#7bff62", c2: "#ffb020", dur: 1150,
    play(s) { const c = s.distort(50);
      for (let i = 0; i < 7; i++) { const d = i * .1, v = .3 + Math.sin(i * 1.4) * .12;
        s.tone({ type: "sawtooth", f0: 110 - i * 8, f1: 48, delay: d, dur: .11, vol: v, attack: .012, curve: c });
        s.noise({ delay: d, dur: .1, vol: v * .55, type: "lowpass", f0: 650, attack: .008 }); }
      s.tone({ type: "sawtooth", f0: 72, f1: 30, delay: .72, dur: .32, vol: .34, attack: .015, curve: c });
      s.tone({ type: "sine", f0: 58, f1: 28, delay: .72, dur: .34, vol: .4 });
      s.noise({ delay: .72, dur: .3, vol: .2, type: "lowpass", f0: 420, attack: .01 }); } },
  { id: "levelup", name: "Level Up!", emoji: "⭐", sub: "POWER UP", c1: "#ffd60a", c2: "#ff2ea6", dur: 1100,
    play(s) { [N.C4, N.E4, N.G4, N.C5, N.E5, N.G5, N.C6].forEach((f, i) => { s.tone({ type: "square", f0: f, delay: i * .09, dur: .28, vol: .16 }); s.tone({ type: "sine", f0: f * 2, delay: i * .09, dur: .28, vol: .09 }); });
      s.noise({ delay: .65, dur: .4, vol: .18, type: "highpass", f0: 7000 }); } },
];

/* ---------- Build grid ---------- */
const grid = $("#grid");
$("#padCount").textContent = SOUNDS.length + " pads";
const comboEl = $("#combo");
comboEl.checked = localStorage.getItem("sb-combo") !== "0";

const loopEl = $("#loop");
loopEl.checked = localStorage.getItem("sb-loop") === "1";
function stopLoop(id) {
  const lp = loops.get(id);
  if (lp) { clearTimeout(lp.timer); loops.delete(id); if (lp.btn) lp.btn.classList.remove("playing"); }
}
function playSound(def, btn, isReplay = false) {
  try {
    ensureCtx();
    if (!comboEl.checked && !isReplay) stopAllSounds(false);
    const s = makeSynth();
    active.add(s.entry);
    def.play(s);
    if (btn) btn.classList.add("playing");
    liveBadge.classList.add("playing"); liveText.textContent = "PLAYING";
    const looping = loopEl.checked && loops.has(def.id);
    statusEl.textContent = `${def.emoji} ${def.name} — ${looping ? "🔁 looping… tap pad again to stop" : comboEl.checked ? "layered (Combo)" : "solo mode"}`;
    const timer = setTimeout(() => {
      stopEntry(s.entry);
      if (loopEl.checked && loops.has(def.id)) {
        const lp = loops.get(def.id);
        lp.timer = setTimeout(() => { if (loops.has(def.id)) playSound(def, btn, true); }, 130);
      } else if (btn && !loops.has(def.id)) {
        btn.classList.remove("playing");
      }
    }, def.dur);
    s.entry.timers.push(timer);
  } catch (e) {
    statusEl.textContent = "⚠️ " + e.message;
  }
}
SOUNDS.forEach(def => {
  const b = document.createElement("button");
  b.type = "button"; b.className = "pad"; b.dataset.id = def.id;
  b.style.setProperty("--c1", def.c1); b.style.setProperty("--c2", def.c2);
  b.setAttribute("aria-label", "Play " + def.name);
  b.innerHTML = `<span class="ico">${def.emoji}</span><b>${def.name}</b><small>${def.sub}</small>`;
  b.addEventListener("click", () => {
    buzz("light");
    if (loops.has(def.id)) { stopLoop(def.id); statusEl.textContent = `${def.emoji} ${def.name} loop stopped.`; return; }
    if (loopEl.checked) loops.set(def.id, { def, btn: b, timer: null });
    playSound(def, b);
  });
  grid.appendChild(b);
});

/* ---------- Controls ---------- */
const volEl = $("#volume"), volOut = $("#volOut");
function applyVolume() {
  volume = +volEl.value; volOut.textContent = volume + "%";
  volEl.style.setProperty("--fill", volume + "%");
  localStorage.setItem("sb-volume", volume);
  if (master) master.gain.setTargetAtTime((volume / 100) * 0.9, ctx.currentTime, 0.02);
  try { if ("speechSynthesis" in window) speechSynthesis.volume = volume / 100; } catch (e) {}
}
volEl.value = volume; applyVolume();
volEl.addEventListener("input", applyVolume);
comboEl.addEventListener("change", () => {
  localStorage.setItem("sb-combo", comboEl.checked ? "1" : "0");
  $("#comboHint").textContent = comboEl.checked ? "Sounds layer & overlap" : "One sound at a time";
  if (!comboEl.checked && active.size > 1) stopAllSounds(false);
  statusEl.textContent = comboEl.checked ? "Combo Mode ON — stack sounds! 🎚️" : "Combo Mode OFF — one at a time.";
  buzz("medium");
});
$("#comboHint").textContent = comboEl.checked ? "Sounds layer & overlap" : "One sound at a time";
loopEl.addEventListener("change", () => {
  localStorage.setItem("sb-loop", loopEl.checked ? "1" : "0");
  if (!loopEl.checked) { for (const id of [...loops.keys()]) stopLoop(id); }
  statusEl.textContent = loopEl.checked ? "Loop Mode ON 🔁 — tap a pad, it repeats. Tap again to stop it." : "Loop Mode OFF.";
  buzz("medium");
});
$("#stopAll").addEventListener("click", () => { buzz("heavy"); stopAllSounds(true); });

/* ---------- Voice Box (TTS) ---------- */
const PRESETS = [
  { id: "normal", label: "😀 Normal", sub: "pitch 1.0 · rate 1.0", pitch: 1, rate: 1 },
  { id: "robot", label: "🤖 Deep Robot", sub: "pitch 0.3 · rate 0.85", pitch: 0.3, rate: 0.85 },
  { id: "chipmunk", label: "🐿️ Chipmunk", sub: "pitch 2.0 · rate 1.3", pitch: 2, rate: 1.3 },
  { id: "giant", label: "🦖 Slow-Mo Giant", sub: "pitch 0.5 · rate 0.55", pitch: 0.5, rate: 0.55 },
  { id: "announcer", label: "📢 Fast Announcer", sub: "pitch 1.1 · rate 1.6", pitch: 1.1, rate: 1.6 },
  { id: "alien", label: "👽 Alien", sub: "pitch 1.7 · rate 0.9", pitch: 1.7, rate: 0.9 },
];
let selectedPreset = PRESETS.find(p => p.id === localStorage.getItem("sb-preset")) || PRESETS[0];
const presetsEl = $("#presets");
function renderPresets() {
  presetsEl.innerHTML = "";
  PRESETS.forEach(p => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "preset" + (p.id === selectedPreset.id ? " sel" : "");
    b.innerHTML = `${p.label}<small>${p.sub}</small>`;
    b.setAttribute("aria-pressed", p.id === selectedPreset.id);
    b.addEventListener("click", () => { selectedPreset = p; localStorage.setItem("sb-preset", p.id); renderPresets(); buzz("light"); if (ttsText.value.trim()) speakText(); });
    presetsEl.appendChild(b);
  });
}
renderPresets();

const QUICK = ["Hello from SoundBox!", "Warning! Alien invasion!", "You have won a million dollars!", "Mom said dinner is ready!", "Mayday, mayday! This is a drill!"];
const chipsEl = $("#chips");
QUICK.forEach(q => {
  const b = document.createElement("button");
  b.type = "button"; b.className = "chip"; b.textContent = "“" + q + "”";
  b.addEventListener("click", () => { $("#ttsText").value = q; updateCount(); buzz("light"); $("#ttsText").focus(); });
  chipsEl.appendChild(b);
});

const ttsText = $("#ttsText"), charCount = $("#charCount");
ttsText.value = localStorage.getItem("sb-text") || ttsText.value;
function updateCount() { charCount.textContent = `${ttsText.value.length} / 300`; localStorage.setItem("sb-text", ttsText.value); }
ttsText.addEventListener("input", updateCount); updateCount();

let voices = [];
function refreshVoiceSupport() {
  const hasNative = !!nativeTTS();
  const hasWeb = "speechSynthesis" in window;
  if (hasNative) { $("#voiceSupport").textContent = "🤖 Native Android voice ready"; }
  else if (hasWeb) {
    voices = window.speechSynthesis.getVoices();
    $("#voiceSupport").textContent = voices.length ? voices.length + " web voices found" : "Web speech ready";
  } else {
    $("#voiceSupport").textContent = "⚠️ No speech engine on this device";
  }
  $("#speakBtn").disabled = !(hasNative || hasWeb);
}
if ("speechSynthesis" in window) {
  refreshVoiceSupport();
  speechSynthesis.addEventListener?.("voiceschanged", refreshVoiceSupport);
} else { refreshVoiceSupport(); }

const loopVoiceEl = $("#loopVoice");
loopVoiceEl.checked = localStorage.getItem("sb-loop-voice") === "1";
loopVoiceEl.addEventListener("change", () => {
  localStorage.setItem("sb-loop-voice", loopVoiceEl.checked ? "1" : "0");
  statusEl.textContent = loopVoiceEl.checked ? "Voice loop ON 🔁 — your message will repeat." : "Voice loop OFF.";
  buzz("medium");
});

function speakOnceWeb(text) {
  return new Promise((resolve, reject) => {
    if (!("speechSynthesis" in window)) return reject(new Error("Web Speech not available here — native Android voice is used in the app."));
    voices = window.speechSynthesis.getVoices();
    const u = new SpeechSynthesisUtterance(text);
    const enUS = voices.find(v => /^en[-_]/i.test(v.lang) && /us/i.test(v.lang));
    const en = enUS || voices.find(v => /^en/i.test(v.lang)) || voices.find(v => v.default) || voices[0];
    if (en) { u.voice = en; u.lang = en.lang; } else { u.lang = "en-US"; }
    u.pitch = selectedPreset.pitch; u.rate = selectedPreset.rate;
    u.volume = Math.max(.1, volume / 100);
    let settled = false;
    const done = err => { if (!settled) { settled = true; err ? reject(err) : resolve(); } };
    u.onend = () => done();
    u.onerror = e => done(new Error("Speech error: " + (e.error || "unknown")));
    // Some Android browsers never fire onend/onerror — unstick after a generous estimate.
    setTimeout(() => done(), Math.min(30000, 2500 + text.length * 140));
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    // Chrome/Android sometimes needs a resume nudge right after speak().
    if (window.speechSynthesis.paused) window.speechSynthesis.resume();
  });
}

async function speakText() {
  const text = ttsText.value.trim();
  if (!text) { statusEl.textContent = "Type a message first ✍️"; ttsText.focus(); return; }
  const token = ++speakToken;
  try { ensureCtx(); } catch (e) {}
  liveBadge.classList.add("playing"); liveText.textContent = "SPEAKING";
  statusEl.textContent = `🎤 Speaking as ${selectedPreset.label}…`;
  try {
    do {
      const T = nativeTTS();
      if (T?.speak) {
        await T.speak({ text, pitch: selectedPreset.pitch, rate: selectedPreset.rate, volume: Math.max(.1, volume / 100) });
      } else {
        await speakOnceWeb(text);
      }
    } while (loopVoiceEl.checked && token === speakToken);
    if (token !== speakToken) return; // stopped while speaking
    statusEl.textContent = "Voice finished. Tap ▶ Speak (or a preset) to hear it again.";
  } catch (e) {
    statusEl.textContent = "⚠️ Voice failed: " + e.message + " — try ▶ Speak again.";
  } finally {
    if (token === speakToken && !active.size) { liveBadge.classList.remove("playing"); liveText.textContent = "READY"; }
  }
}

$("#speakBtn").addEventListener("click", () => { buzz("medium"); speakText(); });
$("#stopSpeak").addEventListener("click", () => { buzz("heavy"); stopSpeech(); statusEl.textContent = "Voice stopped. ■"; if (!active.size) { liveBadge.classList.remove("playing"); liveText.textContent = "READY"; } });

document.addEventListener("keydown", e => {
  if (e.key === "Escape") { buzz("heavy"); stopAllSounds(true); }
});
