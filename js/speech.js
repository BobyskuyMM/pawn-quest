// Reads texts aloud with the speech synthesis of the system. Only a Ukrainian voice that works on the device will do:
// any other voice would garble the text, and an online one would send it (with the player's name) to a server.
// No DOM: the browser objects come in as arguments, so tests can use fakes.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessSpeech = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const LETTERS = { a: 'а', b: 'бе', c: 'це', d: 'де', e: 'е', f: 'еф', g: 'же', h: 'аш' };
  const DIGITS = ['', 'один', 'два', 'три', 'чотири', 'п’ять', 'шість', 'сім', 'вісім'];

  // The text as it should sound: squares and files by their Ukrainian names, signs as words or pauses.
  const spoken = (text) => text
    .replace(/\b([a-h])([1-8])\b/g, (_, file, rank) => `${LETTERS[file]} ${DIGITS[rank]}`)
    .replace(/\b[a-h]\b/g, (file) => LETTERS[file])
    .replace(/\+(?=\d)/g, 'плюс ')
    .replace(/\s*\(([^)]*)\)/g, ', $1')
    .replace(/[«»]/g, '')
    .replace(/^…/, '')
    .replace(/…/g, '.')
    .trim();

  const START_TIMEOUT = 5000; // ms; an engine that has not begun by then is taken for stuck

  // Tags differ between systems: uk-UA, uk_UA, uk, ukr-UKR.
  const fits = (v) => /^(uk|ukr)([-_]|$)/i.test(v.lang) && v.localService === true;
  const pickVoice = (voices) => {
    const list = voices.filter(fits);
    const better = list.find((v) => /enhanced|premium/i.test(`${v.name} ${v.voiceURI}`)); // downloaded, far more natural
    return better || list.find((v) => v.default) || list[0] || null;
  };

  // `synth` and `Utterance` may be missing: then there is never a voice. `onChange` is called when the voice appears or
  // goes away and when reading starts or ends.
  class Speaker {
    constructor(synth, Utterance, onChange) {
      this.synth = synth && Utterance ? synth : null;
      this.Utterance = Utterance;
      this.onChange = onChange || (() => {});
      this.current = null; // kept while it is read: Chrome loses the events of a collected utterance
      this.broken = []; // voices that are listed but cannot speak, e.g. not downloaded
      this.failures = new Map(); // voiceURI -> failed syntheses that never started
      this.watchdog = null;
      if (!this.synth) return;
      // Many browsers load voices later. Old Safari has neither addEventListener here nor the event, hence the timers.
      const changed = () => this.onChange();
      if (this.synth.addEventListener) this.synth.addEventListener('voiceschanged', changed);
      else this.synth.onvoiceschanged = changed;
      for (const ms of [300, 1000, 3000]) {
        const t = setTimeout(changed, ms);
        if (t.unref) t.unref(); // Node: do not hold the tests
      }
    }

    voice() {
      if (!this.synth) return null;
      try {
        return pickVoice(Array.from(this.synth.getVoices()).filter((v) => !this.broken.includes(v.voiceURI)));
      } catch (e) { return null; }
    }

    get speaking() { return !!this.current; }

    speak(text) {
      this.stop();
      const voice = this.voice();
      if (!voice) return;
      const u = new this.Utterance(spoken(text));
      u.voice = voice;
      u.lang = voice.lang.replace('_', '-'); // without it some systems take their own language
      u.rate = 0.9;
      let started = false;
      const ended = (e) => {
        if (e && /^(voice|language)-unavailable$/.test(e.error)) this.broken.push(voice.voiceURI);
        if (e && e.error === 'synthesis-failed' && !started) { // one may be a passing fault, two are not
          const n = (this.failures.get(voice.voiceURI) || 0) + 1;
          this.failures.set(voice.voiceURI, n);
          if (n === 2) this.broken.push(voice.voiceURI);
        }
        if (this.current !== u) return; // stopped or replaced meanwhile
        clearTimeout(this.watchdog);
        this.current = null;
        this.onChange();
      };
      u.onstart = () => {
        started = true;
        this.failures.delete(voice.voiceURI); // only failures in a row count
        if (this.current === u) clearTimeout(this.watchdog);
      };
      u.onend = () => ended();
      u.onerror = ended;
      this.current = u;
      // Some engines send no event at all: without this the music would stay muted and the button on "stop".
      this.watchdog = setTimeout(() => { if (this.current === u) this.stop(); }, START_TIMEOUT);
      if (this.watchdog.unref) this.watchdog.unref();
      try { this.synth.speak(u); } catch (e) {
        clearTimeout(this.watchdog);
        this.current = null;
      }
      this.onChange();
    }

    stop() {
      if (!this.current) return;
      clearTimeout(this.watchdog);
      this.current = null;
      try { this.synth.cancel(); } catch (e) { /* nothing to stop */ }
      this.onChange();
    }
  }

  return { spoken, pickVoice, Speaker };
});
