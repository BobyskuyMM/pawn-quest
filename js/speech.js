// Reads texts aloud: plays the recordings of js/voices.js, and a text without one (it holds a name or a number) goes to
// the speech synthesis of the system. There only a Ukrainian voice that works on the device will do: any other voice would
// garble the text, and an online one would send it (with the player's name) to a server.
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

  const FOLDER = 'audio/';
  const SILENCE = 'data:audio/wav;base64,UklGRrQBAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YZABAACA' + 'gICA'.repeat(133); // 0.05 s

  // `synth` and `Utterance` may be missing: then there is never a voice. `onChange` is called when the voice appears or
  // goes away and when reading starts or ends. `recorded` is {files: {text: file name}, Audio}. A text is a string or a
  // list of parts, each with its own recording.
  class Speaker {
    constructor(synth, Utterance, onChange, recorded) {
      this.synth = synth && Utterance ? synth : null;
      this.Utterance = Utterance;
      this.onChange = onChange || (() => {});
      this.files = (recorded && recorded.Audio && recorded.files) || {};
      this.Audio = recorded && recorded.Audio;
      this.player = null; // one for all recordings: iOS lets only an element started by a tap play on without one
      this.current = null; // kept while it is read: Chrome loses the events of a collected utterance
      this.halt = null; // silences what is being read
      this.broken = []; // voices that are listed but cannot speak, e.g. not downloaded
      this.unlocked = false; // the browser has let `player` play
      this.touched = false; // the page has been tapped, set by the Reader
      this.blocked = false; // the last text was refused because the browser waits for a tap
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

    // File names for all parts of the text, or null when one of them is missing: two voices in one sentence sound odd.
    clips(text) {
      const has = (part) => Object.prototype.hasOwnProperty.call(this.files, part);
      const parts = [].concat(text);
      return parts.length && parts.every(has) ? parts.map((part) => this.files[part]) : null;
    }

    can(text) { return !!(this.clips(text) || (String(text) && this.voice())); }

    // `auto`: not asked for by a tap, so the browser may refuse; then `blocked` is set and nothing else happens.
    speak(text, auto) {
      this.stop();
      this.blocked = false;
      this.auto = !!auto;
      const clips = this.clips(text), words = [].concat(text).join(' ');
      if (clips) this.play(clips, words);
      else this.synthesize(words);
    }

    // To be called in the handler of a tap or a key. Most texts come a little later, from timers, when iOS lets a player
    // start only if it has been started in such a handler before: so it plays a moment of silence there.
    unlock() {
      if (this.current || this.unlocked || !this.Audio) return;
      const player = this.player || (this.player = new this.Audio());
      player.src = SILENCE;
      const started = player.play();
      if (started && started.then) started.then(() => { this.unlocked = true; }, () => { /* the next tap */ });
    }

    refuse() {
      this.unlocked = false;
      this.blocked = true;
      this.onChange();
    }

    play(clips, words) {
      const job = {}, player = this.player || (this.player = new this.Audio());
      const mine = (fn) => (e) => { if (this.current === job) fn(e); };
      const leave = () => {
        clearTimeout(this.watchdog);
        player.pause();
        this.current = this.halt = null;
      };
      // A file that does not load (offline, a broken copy of the game) leaves the text to the system voice, if any.
      const fail = mine(() => {
        leave();
        this.synthesize(words);
        if (!this.current) this.onChange();
      });
      const arm = () => {
        clearTimeout(this.watchdog);
        this.watchdog = setTimeout(fail, START_TIMEOUT);
        if (this.watchdog.unref) this.watchdog.unref();
      };
      let i = 0;
      const next = mine(() => {
        if (i === clips.length) { leave(); this.onChange(); return; }
        arm();
        player.src = FOLDER + clips[i++];
        const started = player.play();
        if (started && started.then) {
          started.then(() => { this.unlocked = true; }, mine((e) => {
            if (!e || e.name !== 'NotAllowedError') { fail(); return; }
            leave();
            this.refuse();
          }));
        }
      });
      player.onplaying = mine(() => clearTimeout(this.watchdog));
      player.onwaiting = mine(arm); // stalled in the middle: given up like one that never starts
      // Paused from outside (headphones, a call, the media keys). Browsers also pause right before `ended`.
      player.onpause = mine(() => { if (!player.ended) this.stop(); });
      player.onended = next;
      player.onerror = fail;
      this.current = job;
      this.halt = () => player.pause();
      // Loaded ahead, so that there is no gap between the parts.
      this.ahead = clips.slice(1).map((file) => { const a = new this.Audio(); a.preload = 'auto'; a.src = FOLDER + file; return a; });
      next();
      this.onChange();
    }

    synthesize(text) {
      const voice = this.voice();
      if (!voice) return;
      if (this.auto && !this.touched) { this.refuse(); return; } // old iOS would stay silent without an error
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
        if (e && e.error === 'not-allowed') this.refuse();
        else this.onChange();
      };
      u.onstart = () => {
        started = true;
        this.failures.delete(voice.voiceURI); // only failures in a row count
        if (this.current === u) clearTimeout(this.watchdog);
      };
      u.onend = () => ended();
      u.onerror = ended;
      this.current = u;
      this.halt = () => this.synth.cancel();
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
      try { this.halt(); } catch (e) { /* nothing to stop */ }
      this.onChange();
    }
  }

  const KEY = 'chess-trail-read';
  const DELAY = 300; // ms a text stays on screen before it is read: some are replaced at once

  // Decides when the text on screen is read. By itself, unless the child has paused that; the choice is remembered.
  // `audible()` is false while the sound is off or the page is hidden: a text that could not be read then, or that the
  // browser refused to play before the first tap, waits. `onChange` is called when the button may have to change.
  class Reader {
    constructor(speaker, { storage, audible, onChange }) {
      Object.assign(this, { speaker, storage, audible, onChange });
      this.auto = true;
      try { this.auto = storage.getItem(KEY) !== 'off'; } catch (e) { /* storage blocked */ }
      this.text = ''; // on screen: a string or a list of parts
      this.timer = null; // the text is about to be read
      this.next = null; // read after the one that is being read
      this.waiting = false;
      speaker.onChange = () => {
        if (speaker.blocked) { this.waiting = true; speaker.blocked = false; }
        const { next } = this;
        if (next && !speaker.speaking) { this.next = null; this.schedule(next); }
        this.onChange();
      };
    }

    get reading() { return this.speaker.speaking || this.timer !== null; }

    can() { return this.reading || this.speaker.can(this.text); }

    clear() {
      clearTimeout(this.timer);
      this.timer = this.next = null;
      this.waiting = false;
    }

    // A new text on screen. how = 'silent': not read by itself (gone in a moment); 'after': does not cut off the text
    // that is being read.
    say(text, how) {
      const old = [].concat(this.text), parts = [].concat(text);
      const goesOn = this.reading && old.every((part, i) => part === parts[i]);
      this.text = text;
      if (goesOn && old.length === parts.length) return;
      const next = goesOn ? parts.slice(old.length) : how === 'after' ? text : null;
      if (next && this.auto && this.speaker.speaking) { this.next = next; return; }
      this.clear();
      this.speaker.stop();
      if (this.auto && how !== 'silent') this.schedule(text);
      this.onChange();
    }

    schedule(text) {
      if (!this.speaker.can(text)) return;
      if (!this.audible()) { this.waiting = true; return; }
      this.timer = setTimeout(() => this.read(text), DELAY);
    }

    read(text) {
      this.clear();
      this.speaker.speak(text, true);
      this.onChange();
    }

    // The button: pause, which also turns reading by itself off, or play, which turns it on.
    toggle() {
      this.auto = !this.reading;
      try { this.storage.setItem(KEY, this.auto ? 'on' : 'off'); } catch (e) { /* remembered until the page closes */ }
      this.clear();
      if (this.auto) this.speaker.speak(this.text);
      else this.speaker.stop();
      this.onChange();
    }

    // A tap or a key, after its own handlers have run. A text for the system voice is read at once: iOS lets that voice
    // begin only in the handler of a tap, and all such texts come from taps.
    tap() {
      this.speaker.touched = true;
      const system = this.timer !== null && !this.speaker.clips(this.text);
      if (system || (this.waiting && this.audible())) this.read(this.text);
      this.speaker.unlock();
    }

    // The sound was switched, or the page was hidden or shown again.
    refresh() {
      if (!this.audible()) {
        if (this.reading) {
          this.clear();
          this.waiting = true;
          this.speaker.stop();
        }
      } else if (this.waiting) this.read(this.text);
      this.onChange();
    }

    // The screen is gone.
    quit() {
      this.clear();
      this.text = '';
      this.speaker.stop();
    }
  }

  return { spoken, pickVoice, Speaker, Reader };
});
