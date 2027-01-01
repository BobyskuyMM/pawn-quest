'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const VERSION = require('../js/version.js');

const ROOT = path.join(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');
const html = read('index.html');
const scripts = fs.readdirSync(path.join(ROOT, 'js')).map((f) => 'js/' + f);
const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="(?!data:)([^"]*)"/g)].map((m) => m[1]);

test('index.html loads every file with the current version', () => {
  assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  const wanted = [...scripts, 'css/style.css', 'manifest.webmanifest', 'icons/icon-32.png', 'icons/apple-touch-icon.png'].map((f) => `${f}?v=${VERSION}`);
  assert.deepEqual([...refs].sort(), wanted.sort());
});

test('the error screen comes before every file that can fail', () => {
  const boot = html.indexOf('<script>');
  assert.ok(boot > 0 && boot < html.indexOf('<link rel="stylesheet"') && boot < html.indexOf('<script src'));
  assert.match(read('js/app.js'), /route\(\);\n\s*window\.ChessReady = true;/);
});

test('the game makes no network requests, as the parents screen promises', () => {
  for (const f of scripts) assert.doesNotMatch(read(f), /\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|document\.cookie|\bimport\(/, f);
  assert.doesNotMatch(read('css/style.css'), /url\(|@import/);
});

test('nothing that breaks 2020 browsers', () => {
  for (const f of scripts) assert.doesNotMatch(read(f), /Object\.hasOwn|\.replaceAll\(|structuredClone|\.findLast/, f);
  const css = read('css/style.css');
  assert.doesNotMatch(css.replace(/@supports \(height: 1dvh\) \{.*\}\n/, ''), /\ddvh/, 'dvh needs a fallback: use var(--vh)');
  assert.doesNotMatch(css, /[\s;{](inset|(padding|margin)-(block|inline)):/, 'missing in iOS before 14.5');
});
