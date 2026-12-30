'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Game } = require('../js/rules.js');
const { judgeSync, thinkSync } = require('../js/bot.js');
const { review, explain } = require('../js/coach.js');

const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const look = (fen, uci) => { const g = new Game(fen); return review(g, uci, judgeSync(g, uci, seeded(5))); };
const OPEN = 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

const CASES = [
  ['a piece moves under attack', '4k3/pp3ppp/3p4/8/8/3N4/PPP2PPP/4K3 w - - 0 1', 'd3e5', { code: 'hangsMoved', piece: 'n', square: 'e5' }],
  ['a threat is ignored', '3rk3/ppp2ppp/8/8/3N4/8/PPP2PPP/4K2R w - - 0 1', 'a2a3', { code: 'ignoredThreat', piece: 'n', square: 'd4' }],
  ['a guard leaves', '3rk3/ppp2ppp/8/8/3N4/2P5/PP3PPP/4K2R w - - 0 1', 'c3c4', { code: 'leftGuard', piece: 'n', square: 'd4' }],
  ['mate in one is allowed', '3r2k1/5ppp/8/8/8/8/3R1PPP/6K1 w - - 0 1', 'd2a2', { code: 'allowsMate', reply: 'd8d1' }],
  ['mate in one is missed', '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', 'h2h3', null],
  ['stalemate instead of a win', '7k/8/6K1/8/8/8/5Q2/8 w - - 0 1', 'f2f7', { code: 'stalemate' }],
  ['a free piece is missed', '4k3/ppp2ppp/8/3n4/8/8/PPP2PPP/3RK3 w - - 0 1', 'h2h3', { code: 'missedCapture', piece: 'n', square: 'd5' }],
  ['the queen comes out early', OPEN, 'd1f3', { code: 'earlyQueen', soft: true }],
  ['castling is lost', OPEN, 'e1e2', { code: 'losesCastling', soft: true }],
  ['a developing move is fine', OPEN, 'g1f3', null],
  ['castling is fine', 'r1bqk1nr/pppp1ppp/2n5/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 4', 'e1g1', null],
];
for (const [name, fen, move, want] of CASES) {
  test('coach: ' + name, () => {
    const got = look(fen, move);
    if (name.startsWith('mate in one is missed')) { assert.equal(got && got.code, 'missedMate'); return; }
    if (!want) assert.equal(got, null, JSON.stringify(got));
    else for (const k of Object.keys(want)) assert.equal(got && got[k], want[k], JSON.stringify(got));
  });
}

test('the coach is silent about the best move and does not touch the game', () => {
  const rng = seeded(21);
  for (let k = 0; k < 4; k++) {
    const g = new Game();
    for (let i = 0; i < 14 && !g.status().over; i++) {
      const fen = g.fen(), best = thinkSync(g, 'hint', rng).best, found = judgeSync(g, best, rng);
      const r = review(g, found.best, { ...found, value: found.score });
      assert.equal(r, null);
      assert.equal(g.fen(), fen);
      g.play(thinkSync(g, i % 2 ? 'snail' : 'fox', rng).best);
    }
  }
});

test('every coach code has a text, and what the coach claims is on the board', () => {
  const src = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
  const has = (table, code) => src.split(`const ${table} = {`)[1].split('\n  };')[0].includes(`\n    ${code}: (`);
  const rng = seeded(4), codes = new Set();
  for (let k = 0; k < 12; k++) {
    const g = new Game();
    for (let i = 0; i < 40 && !g.status().over; i++) {
      const uci = thinkSync(g, 'snail', rng).best, r = review(g, uci, judgeSync(g, uci, rng));
      const e = explain(g, uci);
      assert.ok(has('EXPLAIN', e.code), e.code);
      if (r) {
        codes.add(r.code);
        assert.ok(has('REVIEW', r.code), r.code);
        const after = g.clone();
        after.play(uci);
        if (r.reply) assert.ok(after.find(r.reply), 'the shown reply is legal');
        if (['hangsMoved', 'ignoredThreat', 'leftGuard'].includes(r.code)) {
          assert.deepEqual(after.pieceAt(r.square), { type: r.piece, color: g.side });
        }
        if (r.code === 'missedCapture') assert.equal(g.pieceAt(r.square).type, r.piece);
      }
      g.play(uci);
    }
  }
  assert.ok(codes.size >= 4, [...codes].join());
});
