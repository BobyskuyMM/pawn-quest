'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game } = require('../js/rules.js');
const { thinkSync, think } = require('../js/bot.js');

// Repeatable random numbers.
const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

// Plays a game; returns +1 / 0 / -1 for `white`. Unfinished games are judged by material.
function duel(white, black, rng, maxPlies = 160) {
  const g = new Game();
  for (let i = 0; i < maxPlies && !g.status().over; i++) {
    assert.ok(g.play(thinkSync(g, g.side === 'w' ? white : black, rng).best), 'bot move is legal');
  }
  const s = g.status();
  if (s.over) return s.winner === 'w' ? 1 : s.winner === 'b' ? -1 : 0;
  const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const m = g.pieces().reduce((a, p) => a + (p.color === 'w' ? V[p.type] : -V[p.type]), 0);
  return Math.abs(m) < 3 ? 0 : Math.sign(m);
}

test('strong levels find mate in one and take a free queen', () => {
  for (const level of ['dragon', 'hint']) {
    assert.equal(thinkSync(new Game('6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1'), level).best, 'd1d8');
    assert.equal(thinkSync(new Game('6k1/5ppp/8/3q4/8/2N5/5PPP/6K1 w - - 0 1'), level).best, 'c3d5');
  }
});

test('thinking does not change the game', () => {
  const g = new Game(), fen = g.fen();
  thinkSync(g, 'owl');
  assert.equal(g.fen(), fen);
  assert.equal(g.stack.length, 0);
});

test('each level beats the previous one over a short match', () => {
  const rng = seeded(7);
  for (const [strong, weak] of [['fox', 'snail'], ['owl', 'fox'], ['dragon', 'owl']]) {
    let score = 0;
    const games = strong === 'dragon' ? 4 : 10;
    for (let i = 0; i < games; i++) score += i % 2 ? -duel(weak, strong, rng, strong === 'dragon' ? 80 : 160) : duel(strong, weak, rng, strong === 'dragon' ? 80 : 160);
    assert.ok(score > 0, `${strong} vs ${weak}: ${score}`);
  }
});

test('the event loop stays responsive while the bot thinks, and cancel works', async () => {
  const g = new Game('r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQK2R w KQkq - 0 1');
  let last = Date.now(), worst = 0;
  const timer = setInterval(() => { worst = Math.max(worst, Date.now() - last); last = Date.now(); }, 1);
  const move = await new Promise((resolve) => think(g, 'dragon', resolve));
  clearInterval(timer);
  assert.ok(g.moves().includes(move));
  assert.ok(worst < 150, `longest block ${worst} ms`);
  let called = false;
  think(g, 'owl', () => { called = true; })();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(called, false);
});
