'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { spoken, pickVoice, Speaker } = require('../js/speech.js');
const { LESSONS, BOTS } = require('../js/content.js');

const voice = (lang, more) => ({ lang, name: lang, voiceURI: lang, localService: true, default: false, ...more });

test('only an on-device Ukrainian voice is taken', () => {
  const ru = voice('ru-RU', { default: true });
  assert.equal(pickVoice([]), null);
  assert.equal(pickVoice([ru, voice('en-GB'), voice('en-UK'), voice('pl-PL'), voice('')]), null);
  assert.equal(pickVoice([ru, voice('uk-UA', { localService: false })]), null, 'an online voice would send the text out');
  for (const lang of ['uk-UA', 'uk_UA', 'uk', 'ukr-UKR']) assert.equal(pickVoice([ru, voice(lang)]).lang, lang);
});

test('the default Ukrainian voice wins over the others', () => {
  assert.equal(pickVoice([voice('uk-UA', { name: 'a' }), voice('uk-UA', { name: 'b', default: true })]).name, 'b');
});

test('an enhanced or premium voice wins over the default one', () => {
  const plain = voice('uk-UA', { name: 'Lesya', default: true });
  assert.equal(pickVoice([plain, voice('uk-UA', { name: 'Lesya (Enhanced)' })]).name, 'Lesya (Enhanced)');
  assert.equal(pickVoice([plain, voice('uk-UA', { name: 'b', voiceURI: 'com.apple.voice.premium.uk-UA.Lesya' })]).name, 'b');
});

test('squares, files and signs become words', () => {
  assert.equal(spoken('Пішак пішов з d6 на d5.'), 'Пішак пішов з де шість на де п’ять.');
  assert.equal(spoken('Закрили лінію f. Слон на g7, тура на h8.'), 'Закрили лінію еф. Слон на же сім, тура на аш вісім.');
  assert.equal(spoken('Постав туру на зірочку (g5).'), 'Постав туру на зірочку, же п’ять.');
  assert.equal(spoken('Ми отримали туру (5). Маємо +2.'), 'Ми отримали туру, 5. Маємо плюс 2.');
  assert.equal(spoken('…і навскоси. Думаю…'), 'і навскоси. Думаю.');
  assert.equal(spoken('Тисни «Підказка».'), 'Тисни Підказка.');
  assert.equal(spoken('Мат! Перемагає Anna!'), 'Мат! Перемагає Anna!');
});

test('no lesson or bot text keeps Latin letters or signs the voice would skip', () => {
  const texts = [];
  const collect = (x) => {
    if (typeof x === 'string') { if (/[а-яіїєґ]/i.test(x)) texts.push(x); } else if (x && typeof x === 'object') Object.values(x).forEach(collect);
  };
  collect(LESSONS);
  collect(BOTS);
  assert.ok(texts.length > 300);
  for (const t of texts) assert.doesNotMatch(spoken(t), /[a-z+()«»…]/i, t);
});

// A fake of speechSynthesis: voices can come later, `said` keeps the utterances.
function setup(voices) {
  const synth = { voices, said: [], cancelled: 0, getVoices() { return this.voices; }, speak(u) { this.said.push(u); }, cancel() { this.cancelled++; },
    addEventListener(type, fn) { this[type] = fn; } };
  const log = { changes: 0 };
  const speaker = new Speaker(synth, class { constructor(text) { this.text = text; } }, () => { log.changes++; });
  return { synth, speaker, log };
}

test('without the API there is no voice and nothing breaks', () => {
  const s = new Speaker(undefined, undefined);
  assert.equal(s.voice(), null);
  s.speak('Привіт');
  s.stop();
  assert.equal(s.speaking, false);
});

test('a voice that loads later is reported', () => {
  const { synth, speaker, log } = setup([]);
  assert.equal(speaker.voice(), null);
  speaker.speak('Привіт');
  assert.equal(synth.said.length, 0);
  synth.voices = [voice('ru-RU'), voice('uk_UA')];
  synth.voiceschanged();
  assert.equal(log.changes, 1);
  assert.equal(speaker.voice().lang, 'uk_UA');
});

test('reading sets the voice and language, ends by itself and can be stopped', () => {
  const { synth, speaker } = setup([voice('uk_UA')]);
  speaker.speak('Хід e4');
  const [first] = synth.said;
  assert.deepEqual([first.text, first.voice.lang, first.lang], ['Хід е чотири', 'uk_UA', 'uk-UA']);
  assert.ok(speaker.speaking);
  first.onend();
  assert.equal(speaker.speaking, false);
  speaker.stop();
  assert.equal(synth.cancelled, 0, 'nothing to cancel');
  speaker.speak('Ще раз');
  speaker.stop();
  assert.equal(synth.cancelled, 1);
  speaker.speak('Новий текст');
  synth.said[1].onerror({ error: 'interrupted' }); // arrives late, belongs to the stopped text
  assert.ok(speaker.speaking);
});

test('a listed voice that cannot speak is not offered again', () => {
  const { synth, speaker } = setup([voice('uk-UA')]);
  speaker.speak('Привіт');
  synth.said[0].onerror({ error: 'voice-unavailable' });
  assert.equal(speaker.speaking, false);
  assert.equal(speaker.voice(), null);
});

test('reading that never starts is stopped after a few seconds', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { synth, speaker, log } = setup([voice('uk_UA')]);
  speaker.speak('Привіт');
  log.changes = 0;
  t.mock.timers.tick(5000);
  assert.equal(speaker.speaking, false);
  assert.equal(synth.cancelled, 1);
  assert.ok(log.changes >= 1);

  speaker.speak('Почалося');
  synth.said[1].onstart();
  t.mock.timers.tick(60000);
  assert.ok(speaker.speaking, 'a started text is read to the end');
  speaker.stop();

  speaker.speak('Перший');
  t.mock.timers.tick(3000);
  speaker.speak('Другий');
  t.mock.timers.tick(3000);
  assert.ok(speaker.speaking, 'the timer of a replaced text does not stop the next one');
  synth.said[3].onend();
  const cancelled = synth.cancelled;
  t.mock.timers.tick(5000);
  assert.equal(synth.cancelled, cancelled, 'no timer left after the end');
});

test('a voice that fails twice without starting is not offered again', () => {
  const { synth, speaker } = setup([voice('uk-UA')]);
  const fail = (error, start) => {
    speaker.speak('Привіт');
    const u = synth.said[synth.said.length - 1];
    if (start) u.onstart();
    u.onerror({ error });
  };
  for (const error of ['interrupted', 'canceled', 'not-allowed']) { fail(error); fail(error); }
  fail('synthesis-failed', true);
  fail('synthesis-failed', true);
  fail('synthesis-failed');
  assert.ok(speaker.voice(), 'one failure is not enough');
  fail('synthesis-failed');
  assert.equal(speaker.voice(), null);
});

// A fake of Audio: `log` lists what was played.
function recorded(files, voices, broken) {
  const log = [], all = [];
  class Audio {
    constructor() { all.push(this); }
    play() { log.push(this.src); return broken ? Promise.reject(new Error('NotSupportedError')) : Promise.resolve(); }
    pause() { log.push('pause'); }
  }
  const { synth } = setup(voices || []);
  let changes = 0;
  const speaker = new Speaker(synth, class { constructor(text) { this.text = text; } }, () => { changes++; }, { files, Audio });
  return { speaker, synth, log, player: () => all[0], changes: () => changes };
}

test('a recorded text is played without any system voice, part after part', () => {
  const { speaker, log, player, changes } = recorded({ 'Так!': 'a.mp3', 'Це мат.': 'b.mp3' });
  assert.ok(speaker.can('Так!'));
  assert.ok(speaker.can(['Так!', 'Це мат.']));
  assert.equal(speaker.can(['Так!', 'Перемагає Anna!']), false);
  assert.equal(speaker.can('toString'), false);
  assert.equal(speaker.can(''), false);
  speaker.speak(['Так!', 'Це мат.']);
  assert.deepEqual(log, ['audio/a.mp3']);
  player().onended();
  assert.deepEqual(log, ['audio/a.mp3', 'audio/b.mp3']);
  assert.ok(speaker.speaking);
  const before = changes();
  player().onended();
  assert.equal(speaker.speaking, false);
  assert.equal(changes(), before + 1);
});

test('a text with an unrecorded part goes to the system voice as a whole', () => {
  const { speaker, synth, log } = recorded({ 'Пройдено!': 'a.mp3' }, [voice('uk-UA')]);
  speaker.speak(['Перемагає Anna!', 'Пройдено!']);
  assert.equal(synth.said[0].text, 'Перемагає Anna! Пройдено!');
  assert.deepEqual(log, []);
});

test('stopping a recording silences it, and its late events do not touch the next text', () => {
  const { speaker, synth, log, player } = recorded({ а: 'a.mp3', б: 'b.mp3', в: 'c.mp3' });
  speaker.speak(['а', 'б']);
  const { onended } = player();
  speaker.stop();
  assert.equal(speaker.speaking, false);
  assert.equal(log[log.length - 1], 'pause');
  assert.equal(synth.cancelled, 0);
  speaker.speak('в');
  onended();
  assert.equal(log[log.length - 1], 'audio/c.mp3');
  assert.ok(speaker.speaking);
});

test('a recording that does not load is replaced by the system voice, or the reading ends', async () => {
  const withVoice = recorded({ 'Хід e4': 'a.mp3' }, [voice('uk-UA')], true);
  withVoice.speaker.speak('Хід e4');
  await new Promise(setImmediate);
  assert.equal(withVoice.synth.said[0].text, 'Хід е чотири');
  assert.ok(withVoice.speaker.speaking);
  const silent = recorded({ 'Хід e4': 'a.mp3' }, [], true);
  silent.speaker.speak('Хід e4');
  await new Promise(setImmediate);
  assert.equal(silent.speaker.speaking, false);
});

test('a recording that never starts is given up after a few seconds', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { speaker, player } = recorded({ а: 'a.mp3' });
  speaker.speak('а');
  player().onplaying();
  t.mock.timers.tick(60000);
  assert.ok(speaker.speaking, 'started: played to the end');
  speaker.speak('а');
  t.mock.timers.tick(5000);
  assert.equal(speaker.speaking, false);
});

test('a recording paused from outside ends the reading, the pause before `ended` does not', () => {
  const { speaker, log, player, changes } = recorded({ а: 'a.mp3', б: 'b.mp3' });
  speaker.speak(['а', 'б']);
  player().ended = true;
  player().onpause();
  assert.ok(speaker.speaking, 'the end of a part');
  player().onended();
  assert.equal(log[log.length - 1], 'audio/b.mp3');
  player().ended = false;
  const before = changes();
  player().onpause();
  assert.equal(speaker.speaking, false);
  assert.equal(changes(), before + 1);
  player().onpause(); // late event of the stopped text
  assert.equal(changes(), before + 1);
});

test('a recording that stalls in the middle is given up, one that resumes is not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { speaker, player } = recorded({ а: 'a.mp3' });
  speaker.speak('а');
  player().onplaying();
  player().onwaiting();
  t.mock.timers.tick(3000);
  player().onplaying();
  t.mock.timers.tick(60000);
  assert.ok(speaker.speaking, 'resumed: played to the end');
  player().onwaiting();
  t.mock.timers.tick(5000);
  assert.equal(speaker.speaking, false);
});
