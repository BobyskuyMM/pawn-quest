'use strict';
// The recordings of js/voices.js against the texts of the game. Nothing is generated here.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const VOICES = require('../js/voices.js');
const { REVIEW, EXPLAIN, WHOM, LIVE } = require('../js/phrases.js');
const { collect, lexicon, pronounce, retakes, recordings } = require('../tools/voice/texts.js');

const ROOT = path.join(__dirname, '..');
const AUDIO = path.join(ROOT, 'audio');
const HOW = 'Record it: python -I tools/voice/generate.py --style filatov.pt (README.md, «Озвучення»)';

test('every fixed text has an up-to-date recording', () => {
  const list = recordings(); // throws for a word without a known stress
  assert.ok(list.length > 500);
  for (const { text, file } of list) {
    assert.ok(VOICES[text], `No recording for «${text}». ${HOW}`);
    assert.equal(VOICES[text], file, `The recording of «${text}» is out of date. ${HOW}`);
    assert.ok(fs.existsSync(path.join(AUDIO, file)), `audio/${file} is missing: «${text}». ${HOW}`);
  }
});

test('there are no recordings that nothing uses', () => {
  const texts = new Set(collect().map((t) => t.text));
  assert.deepEqual(Object.keys(VOICES).filter((t) => !texts.has(t)), [], HOW);
  assert.deepEqual(fs.readdirSync(AUDIO).filter((f) => f.endsWith('.mp3')).sort(), [...new Set(Object.values(VOICES))].sort(), HOW);
});

test('the coach can say every phrase about every piece and square', () => {
  for (const phrase of [...Object.values(REVIEW), ...Object.values(EXPLAIN)]) {
    for (const piece of Object.keys(WHOM)) {
      for (const square of ['a1', 'c6', 'h8']) for (const part of [].concat(phrase({ piece, square }))) assert.ok(VOICES[part], `${part} ${HOW}`);
    }
  }
});

test('app.js keeps no text of its own that is said: it would have no recording', () => {
  const app = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  for (const line of app.split('\n')) if (/\b(say|finish)\(/.test(line)) assert.doesNotMatch(line, /\b(say|finish)\(.*[а-яіїєґ]/i, line.trim());
  for (const text of [LIVE.stars3('Anna'), LIVE.won('Anna'), LIVE.history(3)]) assert.equal(VOICES[text], undefined);
});

test('stresses come only from the reviewed list', () => {
  const lex = lexicon();
  assert.equal(pronounce('Постав туру на зірочку (g5).', lex), 'Поста+в туру+ на зі+рочку, же п’ять.');
  assert.throws(() => pronounce('Незнайоме слово.', lex), /is not in tools\/voice\/stress\.txt/);
  assert.throws(() => pronounce('Тури.', lex), /several stresses/);
  for (const forms of lex.words.values()) assert.equal(new Set(forms).size, forms.length, `listed twice: ${forms}`);
});

test('every choice between two stresses belongs to a text of the game', () => {
  const texts = new Set(collect().map((t) => t.text));
  assert.deepEqual([...lexicon().readings.keys()].filter((t) => !texts.has(t)), []);
});

test('every retake belongs to a text of the game', () => {
  const texts = new Set(collect().map((t) => t.text));
  assert.ok(retakes().size > 0);
  assert.deepEqual([...retakes().keys()].filter((t) => !texts.has(t)), []);
});
