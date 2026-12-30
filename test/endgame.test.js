'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game } = require('../js/rules.js');
const { probe } = require('../js/endgame.js');
const { mates, Session, accepted } = require('../js/tasks.js');
const { LESSONS } = require('../js/content.js');

const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
const LONG = Object.entries(LESSONS).flatMap(([id, l]) => l.tasks.map((t, i) => [`${id} #${i + 1}`, t]))
  .filter(([, t]) => new Session(t).long);

test('tables match the known facts: positions won with White to move and the longest mates', () => {
  const g = new Game('4k3/8/8/8/8/8/8/K7 w - - 0 1');
  for (const [piece, won, plies] of [[5, 144508, 19], [4, 175168, 31]]) { // queen: 10 moves, rook: 16 moves
    let count = 0, longest = 0;
    for (let a = 0; a < 128; a++) for (let b = 0; b < 128; b++) for (let c = 0; c < 128; c++) {
      if ((a | b | c) & 0x88 || a === b || a === c || b === c) continue;
      g.board.fill(0);
      g.board[a] = 6; g.board[b] = 14; g.board[c] = piece;
      const v = probe(g);
      if (v) { count++; longest = Math.max(longest, v - 1); }
    }
    assert.deepEqual([count, longest], [won, plies]);
  }
});

test('pawn endings: opposition, rook pawn, rule of the square', () => {
  const win = (fen) => !!probe(new Game(fen));
  assert.equal(win('4k3/8/8/4K3/4P3/8/8/8 w - - 0 1'), true);
  assert.equal(win('4k3/8/8/4K3/4P3/8/8/8 b - - 0 1'), false);
  assert.equal(win('4k3/8/4K3/4P3/8/8/8/8 b - - 0 1'), true);
  assert.equal(win('k7/8/1K6/P7/8/8/8/8 w - - 0 1'), false);
  assert.equal(win('8/8/8/P3k3/8/8/8/7K w - - 0 1'), true);
  assert.equal(win('8/8/8/P3k3/8/8/8/7K b - - 0 1'), false);
});

test('tables agree with brute-force search for mates in one and two', () => {
  const rnd = seeded(3);
  const sq = () => Math.floor(rnd() * 64);
  let checked = 0, found = 0;
  while (checked < 150) {
    const rows = Array.from({ length: 8 }, () => Array(8).fill(1));
    const edge = Math.floor(rnd() * 8); // the lone king on the last rank makes short mates likely
    const put = (s, ch) => { rows[7 - (s >> 3)][s & 7] = ch; };
    put(sq(), rnd() < 0.5 ? 'Q' : 'R'); put(40 + Math.floor(rnd() * 8), 'K'); put(56 + edge, 'k');
    let g;
    try { g = new Game(rows.map((r) => r.join('').replace(/1+/g, (x) => x.length)).join('/') + ' w - - 0 1'); } catch (e) { continue; }
    const v = probe(g);
    if (v === null) continue;
    checked++;
    for (const n of [1, 2]) assert.equal(mates(g, n), v > 0 && v - 1 <= 2 * n - 1, g.fen() + ' ' + n);
    if (mates(g, 2)) found++;
  }
  assert.ok(found > 10);
});

// Own walk over the rules only: every accepted move, then EVERY reply, must leave an accepted answer until mate.
function forced(g, n) {
  const moves = accepted(g, { type: 'mateIn', n });
  assert.ok(moves.length, g.fen());
  for (const m of moves) {
    const a = g.clone();
    a.play(m);
    if (a.status().reason === 'mate') continue;
    assert.ok(n > 1, 'mate in time');
    for (const r of a.moves()) { const b = a.clone(); b.play(r); forced(b, n - 1); }
  }
}

for (const [name, task] of LONG) {
  test('long task, all lines: ' + name, () => {
    const { goal } = task;
    if (goal.type === 'mateIn') {
      const { game } = new Session(task);
      forced(game, goal.n);
      if (goal.n > 1) assert.equal(accepted(game, { type: 'mateIn', n: goal.n - 1 }).length, 0, 'no faster mate');
      return;
    }
    // Hints finish with moves to spare; after random accepted moves the hints still bring the win.
    const s = new Session(task);
    while (!s.done) assert.equal(s.attempt(s.solution()).ok, true);
    assert.ok(s.left >= goal.within / 3, 'the limit is generous');
    const rnd = seeded(9);
    for (let k = 0; k < 12; k++) {
      const q = new Session(task);
      for (let n = 0; !q.done; n++) {
        assert.ok(n < 100, 'never stuck');
        const ok = accepted(q.game, q.goal);
        assert.ok(ok.length, 'always a good move');
        const res = q.attempt(n < 4 ? ok[Math.floor(rnd() * ok.length)] : q.solution());
        assert.ok(res.ok || res.code === 'tooLong');
      }
      const end = q.game.status().reason;
      assert.ok(end === 'mate' || goal.type === 'escort');
    }
  });
}

test('running out of moves starts the position over', () => {
  const task = { fen: '8/8/3k4/8/8/8/3K4/6Q1 w - - 0 1', text: '', goal: { type: 'win', within: 1 } };
  const s = new Session(task);
  assert.deepEqual(s.attempt('g1g5'), { ok: false, code: 'tooLong' });
  assert.equal(s.game.fen(), task.fen);
  assert.equal(s.left, 1);
});

test('won endings reject stalemate and giving the piece away', () => {
  const code = (fen, m) => new Session({ fen, goal: { type: 'win', within: 9 } }).attempt(m).code;
  assert.equal(code('7k/8/6K1/8/8/8/5Q2/8 w - - 0 1', 'f2f7'), 'stalemate');
  assert.equal(code('3k4/8/8/3K4/8/8/8/R7 w - - 0 1', 'a1a8'), undefined);
  assert.equal(code('1k6/8/8/3K4/8/8/8/R7 w - - 0 1', 'a1a8'), 'losesPiece');
  const pawn = new Session({ fen: '4k3/8/8/4K3/4P3/8/8/8 w - - 0 1', goal: { type: 'escort', within: 9 } });
  assert.equal(pawn.attempt('e5d5').code, 'losesWin');
});
