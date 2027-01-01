'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { question, passes } = require('../js/gate.js');

test('the adult question is always beyond the times table', () => {
  for (const r of [0, 0.5, 0.999999]) {
    const { a, b } = question(() => r);
    for (const x of [a, b]) assert.ok(Number.isInteger(x) && x >= 13 && x <= 19, `${x}`);
  }
});

test('only the right product opens the gate', () => {
  const q = { a: 17, b: 14 };
  for (const ok of ['238', ' 238 ']) assert.equal(passes(q, ok), true, ok);
  for (const bad of ['', ' ', '0', '237', '2380', '17', '-238', '238.0', '2 38', '0xEE', '2.38e2', 'так', 'NaN']) assert.equal(passes(q, bad), false, bad);
});
