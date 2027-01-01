// Short sounds and quiet music made with Web Audio, so they need no audio files. The mode is remembered.
(function (root) {
  'use strict';
  const KEY = 'chess-trail-sound';
  const Context = root.AudioContext || root.webkitAudioContext;
  const MODES = ['music', 'effects', 'off'];
  let ctx = null, mode = 'music';
  let band = null, hushed = false, rising = null; // the volume of the music alone, whether it is turned down for the reading voice, and the timer that brings it back
  try { mode = MODES.find((m) => m === root.localStorage.getItem(KEY)) || mode; } catch (e) { /* storage blocked */ }

  // Sound is an extra: when Web Audio fails, the game goes on in silence.
  const safe = (fn) => (...args) => { try { fn(...args); } catch (e) { /* no sound this time */ } };

  // One note: frequency in Hz, start and length in seconds. `out` is where it goes, the speakers by default.
  function note(freq, start, length, volume, type, out) {
    const t = ctx.currentTime + start, osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(out || ctx.destination);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  // A wooden knock: filtered noise that fades quickly.
  function knock(pitch, start, volume) {
    const size = Math.floor(ctx.sampleRate * 0.07), buffer = ctx.createBuffer(1, size, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / size, 5);
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = buffer;
    filter.type = 'bandpass';
    filter.frequency.value = pitch;
    filter.Q.value = 1.4;
    gain.gain.value = volume;
    src.connect(filter).connect(gain).connect(ctx.destination);
    src.start(ctx.currentTime + start);
  }

  const melody = (freqs, step, length, volume, delay) => freqs.forEach((f, i) => note(f, (delay || 0) + i * step, length, volume, 'triangle'));

  const SOUNDS = {
    move: () => knock(750, 0, 0.9),
    capture: () => { knock(480, 0, 1.2); knock(1100, 0.06, 0.8); },
    castle: () => { knock(750, 0, 0.9); knock(620, 0.13, 0.9); },
    check: () => { knock(750, 0, 0.9); note(784, 0.05, 0.22, 0.12, 'triangle'); },
    right: () => melody([659, 988], 0.1, 0.25, 0.14, 0.12),
    wrong: () => { note(247, 0, 0.18, 0.12); note(208, 0.14, 0.26, 0.12); }, // soft, not a buzzer
    hint: () => note(880, 0, 0.3, 0.08),
    star1: () => melody([523], 0.16, 0.35, 0.14, 0.1),
    star2: () => melody([523, 659], 0.16, 0.35, 0.14, 0.1),
    star3: () => melody([523, 659, 784, 1047], 0.16, 0.4, 0.14, 0.1),
    win: () => melody([523, 659, 784, 1047, 784, 1047], 0.14, 0.4, 0.15, 0.25),
    draw: () => melody([523, 587, 523], 0.18, 0.35, 0.11, 0.25),
    lose: () => melody([440, 392, 349], 0.2, 0.4, 0.1, 0.25),
  };

  // ---------- Background music: a quiet eight-bar tune that repeats ----------

  const STEP = 0.4; // seconds per eighth note
  const CHORDS = [[131, 196], [110, 165], [87, 131], [98, 147]]; // C, Am, F, G: bass and fifth, two bars each
  // Melody in Hz, eight eighths per bar, 0 = rest. Only notes of C major pentatonic, so nothing clashes.
  const TUNE = [
    523, 0, 659, 0, 784, 0, 659, 0, 587, 0, 523, 0, 0, 0, 392, 0,
    440, 0, 523, 0, 659, 0, 523, 0, 440, 0, 392, 0, 0, 0, 0, 0,
    440, 0, 523, 0, 587, 0, 659, 0, 523, 0, 440, 0, 0, 0, 392, 0,
    587, 0, 523, 0, 587, 0, 784, 0, 587, 0, 0, 0, 0, 0, 0, 0,
  ];
  let timer = null, step = 0, nextAt = 0;

  // Notes are scheduled a little ahead, so a busy page does not break the rhythm.
  function compose() {
    if (!ctx || ctx.state !== 'running') return;
    if (nextAt < ctx.currentTime) nextAt = ctx.currentTime + 0.1;
    while (nextAt < ctx.currentTime + 1.2) {
      const at = nextAt - ctx.currentTime, chord = CHORDS[Math.floor(step / 16)];
      if (TUNE[step]) note(TUNE[step], at, 0.9, 0.022, 'triangle', band);
      if (step % 8 === 0) note(chord[0], at, 2.6, 0.04, 'sine', band);
      if (step % 8 === 4) note(chord[1], at, 1.8, 0.025, 'sine', band);
      step = (step + 1) % TUNE.length;
      nextAt += STEP;
    }
  }

  // ---------- State ----------

  // Browsers allow sound only after the first tap or key; until then nothing is played or queued.
  let touched = false;
  function wake() {
    touched = true;
    update();
  }
  for (const type of ['pointerdown', 'click', 'keydown']) root.addEventListener(type, safe(wake), true);
  document.addEventListener('visibilitychange', safe(update));

  // Brings the audio in line with the mode; silent while the page is hidden.
  function update() {
    if (!touched || !Context) return;
    const active = mode !== 'off' && !document.hidden;
    if (active && !ctx) {
      ctx = new Context();
      band = ctx.createGain();
      band.gain.value = hushed ? 0 : 1;
      band.connect(ctx.destination);
    }
    if (!ctx) return;
    if (active && ctx.state !== 'running') ctx.resume().catch(() => {});
    if (!active && ctx.state === 'running') ctx.suspend().catch(() => {});
    const music = active && mode === 'music';
    if (music && !timer) timer = setInterval(safe(compose), 300);
    if (!music && timer) { clearInterval(timer); timer = null; }
  }

  function play(name) {
    if (mode === 'off' || !touched || !Context || document.hidden) return;
    update();
    if (ctx.state === 'running') SOUNDS[name]();
    else ctx.resume().then(() => { if (mode !== 'off') SOUNDS[name](); }).catch(() => {});
  }

  // Silences the music while a text is read aloud; notes already scheduled fade too. It comes back a second later, so
  // that it does not flare up between two texts.
  function hush(on) {
    clearTimeout(rising);
    if (on) fade(true);
    else if (hushed) rising = setTimeout(safe(() => fade(false)), 1000);
  }
  function fade(on) {
    if (hushed === on) return;
    hushed = on;
    if (!ctx) return;
    band.gain.setTargetAtTime(on ? 0 : 1, ctx.currentTime, on ? 0.05 : 0.4);
    update(); // the voice may have interrupted the audio (iOS)
  }

  // music -> effects -> off -> music
  function next() {
    mode = MODES[(MODES.indexOf(mode) + 1) % MODES.length];
    try { root.localStorage.setItem(KEY, mode); } catch (e) { /* remembered until the page closes */ }
    safe(update)();
    safe(play)('right');
    return mode;
  }

  root.ChessSound = { play: safe(play), hush: safe(hush), next, mode: () => mode };
})(window);
