// Every fixed text the game can say, collected from the sources the game itself uses, and how each one is pronounced.
// `node tools/voice/texts.js` prints the recordings as JSON for generate.py; test/voice.test.js uses the same list.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { LESSONS, BOTS, demoSteps } = require('../../js/content.js');
const { FEEDBACK, WHOM, REVIEW, EXPLAIN, PRAISE, SAY } = require('../../js/phrases.js');
const { spoken } = require('../../js/speech.js');

// Increase when generate.py changes how all the audio sounds: everything is recorded, and downloaded by every player, again.
// For a change that concerns some texts only, give those a new take in retakes.txt.
const RECIPE = 1;

// ---------- What the game says ----------

const SQUARES = [...'abcdefgh'].flatMap((f) => [...'12345678'].map((r) => f + r));

// -> [{text, before, after}]: a part with neighbours is cut out of the phrase they make together.
function collect() {
  const found = new Map();
  const add = (text, before, after) => { if (text && !found.has(text)) found.set(text, { text, before: before || '', after: after || '' }); };
  for (const lesson of Object.values(LESSONS)) {
    demoSteps(lesson).forEach((s) => add(s.text));
    for (const t of lesson.tasks) {
      add(t.text);
      if (t.hint) add(t.hint);
      if (t.why) add(t.why);
      (t.line || []).forEach((step) => add(step[1]));
    }
  }
  Object.values(BOTS).forEach((b) => add(b.hello));
  [FEEDBACK, SAY].forEach((table) => Object.values(table).forEach((text) => add(text)));
  PRAISE.forEach((text) => add(text));
  // Coach phrases with a piece and a square: the parts around a square are recorded once per piece, the square once per
  // square. Both are cut from a full phrase, so that the intonation runs on across the joint.
  for (const phrase of [...Object.values(REVIEW), ...Object.values(EXPLAIN)]) {
    const parts = (piece, square) => [].concat(phrase({ piece, square }));
    for (const piece of Object.keys(WHOM)) {
      const [first, second, third] = parts(piece, 'e4');
      add(first, '', second);
      if (third) add(third, second);
    }
    for (const square of SQUARES) {
      const [first, second, third] = parts('n', square);
      if (second) add(second, first, third);
    }
  }
  return [...found.values()];
}

// ---------- How it is pronounced ----------

const NUMBERS = { 1: 'один', 2: 'два', 3: 'три', 5: 'п’ять', 9: 'дев’ять', 50: 'п’ятдесят' };
const VOWELS = /[аеєиіїоуюя]/g;
const WORD = /[а-яіїєґ]+(?:’[а-яіїєґ]+)*/gi;

// stress.txt: a word form per line with "+" after the stressed vowel. A form with two readings has both, and then
// readings.txt names the texts for each: lines "text | word+ word+".
function load(file) {
  return fs.readFileSync(path.join(__dirname, file), 'utf8').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean);
}
function lexicon() {
  const words = new Map(), readings = new Map();
  for (const line of load('stress.txt')) {
    for (const form of line.split(/\s+/)) {
      const word = form.replace('+', '');
      if (!/^[а-яіїєґ’]+$/.test(word) || !/[аеєиіїоуюя]\+/.test(form)) throw new Error(`stress.txt: "${form}" has no stressed vowel`);
      words.set(word, [...(words.get(word) || []), form]);
    }
  }
  for (const line of load('readings.txt')) {
    const [text, forms] = line.split('|').map((s) => s.trim());
    readings.set(text, forms.split(/\s+/));
  }
  return { words, readings };
}

// The text for the model: squares and numbers in words, "+" after every stressed vowel. Only words of one syllable may
// go without a mark; anything the lexicon does not know is an error, so that no stress is ever guessed.
function pronounce(text, lex) {
  const chosen = lex.readings.get(text) || [];
  const say = spoken(text)
    .replace(/літерою Г/, 'літерою ге')
    .replace(/\d+/g, (n) => NUMBERS[n] || n)
    .replace(WORD, (word) => {
      const lower = word.toLowerCase();
      if ((lower.match(VOWELS) || []).length < 2) return word;
      const forms = lex.words.get(lower) || [];
      const fit = forms.length > 1 ? forms.filter((f) => chosen.includes(f)) : forms;
      if (fit.length !== 1) {
        throw new Error(forms.length ? `"${word}" has several stresses, choose one in tools/voice/readings.txt for: ${text}`
          : `"${word}" is not in tools/voice/stress.txt (text: ${text})`);
      }
      return word.slice(0, fit[0].indexOf('+')) + '+' + word.slice(fit[0].indexOf('+'));
    });
  if (/[^а-яіїєґ’+ .,:;!?-]/i.test(say)) throw new Error(`Cannot be read aloud: ${say}`);
  return say;
}

// retakes.txt: lines "text | 2" for texts recorded again although nothing about their pronunciation changed here. The new
// file name makes players who have the old recording in their cache download the new one.
function retakes() {
  return new Map(load('retakes.txt').map((line) => {
    const [, text, take] = line.match(/^(.+?)\s*\|\s*([2-9]|[1-9]\d+)$/) || [];
    if (!text) throw new Error(`retakes.txt: "${line}" is not "text | number"`);
    return [text, Number(take)];
  }));
}

// -> [{text, say, before, after, file}]. The file name depends on everything that shapes the sound, so a changed stress
// gives a new name too.
function recordings() {
  const lex = lexicon(), takes = retakes();
  return collect().map(({ text, before, after }) => {
    const [say, pre, post] = [text, before, after].map((s) => pronounce(s, lex));
    const file = crypto.createHash('sha256').update(JSON.stringify([RECIPE, pre, say, post, ...(takes.has(text) ? [takes.get(text)] : [])])).digest('hex').slice(0, 12) + '.mp3';
    return { text, say, before: pre, after: post, file };
  });
}

module.exports = { collect, lexicon, pronounce, retakes, recordings };
if (require.main === module) console.log(JSON.stringify(recordings()));
