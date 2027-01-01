'use strict';
// Playing a solved position on against a bot: which tasks offer it, and what the bot and the hints do there.
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game, validateFen } = require('../js/rules.js');
const { Session, accepted, playable } = require('../js/tasks.js');
const { LESSONS, BASICS } = require('../js/content.js');
const { probe, best } = require('../js/endgame.js');
const { thinkSync, judgeSync } = require('../js/bot.js');
const { review } = require('../js/coach.js');

const seeded = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };

// Every way to finish a task: all accepted first moves, then the hints.
const ENDS = [];
for (const [id, lesson] of Object.entries(LESSONS)) {
  lesson.tasks.forEach((task, i) => {
    const first = new Session(task);
    const starts = task.quiz ? [] : task.line ? [first.solution()] : accepted(first.game, first.goal);
    if (task.quiz) { first.answer(first.right); ENDS.push({ id, n: i + 1, s: first, task }); }
    for (const move of starts) {
      const s = new Session(task);
      s.attempt(move);
      while (!s.done) s.attempt(s.solution());
      ENDS.push({ id, n: i + 1, s, task, name: `${id} #${i + 1} ${move}` });
    }
  });
}
const OFFERED = ENDS.filter(({ s }) => s.playable);

test('every offered position loads, is not over and has a legal move', () => {
  assert.ok(OFFERED.length > 50);
  for (const { s, name } of OFFERED) {
    const fen = s.game.fen();
    assert.equal(validateFen(fen), null, name);
    const g = new Game(fen); // the play-out starts from the FEN, as in app.js
    assert.equal(g.status().over, false, name);
    assert.ok(g.moves().length, name);
    assert.ok(g.play(g.moves()[0]), name);
    assert.ok(['w', 'b'].includes(s.side), name);
  }
});

test('not offered: quizzes, unsolved tasks, finished games', () => {
  for (const { s, task } of ENDS) if (task.quiz || s.game.status().over) assert.equal(s.playable, false);
  assert.equal(new Session(LESSONS.free.tasks[0]).playable, false);
});

test('not offered: a position the tables know as not won, or won by the bot', () => {
  for (const { s, name } of OFFERED) {
    const v = probe(s.game);
    if (v !== null) assert.ok(v > 0 && s.game.pieces().some((p) => p.type !== 'k' && p.color === s.side), name);
  }
});

test('the section about piece moves offers only what can be won', () => {
  const offers = (id) => OFFERED.some((e) => e.id === id);
  assert.deepEqual(BASICS.lessons.filter((id) => !offers(id)), ['moveKing']);
  const nums = (id) => [...new Set(OFFERED.filter((e) => e.id === id).map((e) => e.n))];
  assert.deepEqual(nums('movePawn'), [3]); // the others: a lone pawn
  assert.deepEqual(nums('moveKnight'), [1, 2, 4]); // #3: two knights
});

test('the rule: something to win with, not lost at once, not a piece behind', () => {
  const can = (fen, side = 'w') => playable(new Game(fen), side);
  assert.equal(can('4k3/8/8/8/2R5/8/8/4K3 b - - 0 1'), true);
  assert.equal(can('4k3/8/8/8/2R5/8/8/4K3 b - - 0 1', 'b'), false); // the lone king
  assert.equal(can('8/8/8/3k4/3R4/8/8/6K1 b - - 0 1'), false); // the rook falls
  assert.equal(can('4k3/8/8/8/8/3P4/8/6K1 b - - 0 1'), false);
  assert.equal(can('4k3/8/8/8/8/3PP3/8/6K1 b - - 0 1'), true);
  assert.equal(can('4k3/8/8/8/8/3BN3/8/6K1 b - - 0 1'), true);
  assert.equal(can('4k3/8/8/8/8/3NN3/8/6K1 b - - 0 1'), false);
  assert.equal(can('3rk3/5ppp/8/8/8/8/5PPP/6K1 w - - 0 1'), false); // a rook behind
  assert.equal(can('6k1/5ppp/8/8/8/8/5PPP/3R2K1 b - - 0 1', 'w'), true);
});

test('tables work for Black as the strong side too', () => {
  const flip = (fen) => {
    const [rows, turn] = fen.split(' ');
    const swap = (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase());
    return `${rows.split('/').reverse().join('/').replace(/[a-z]/gi, swap)} ${turn === 'w' ? 'b' : 'w'} - - 0 1`;
  };
  for (const fen of ['4k3/8/8/8/2R5/8/8/4K3 b - - 0 1', '8/8/3k4/8/8/8/3K4/6Q1 w - - 0 1', '4k3/8/4K3/4P3/8/8/8/8 b - - 0 1', '4k3/8/8/4K3/4P3/8/8/8 b - - 0 1']) {
    assert.equal(probe(new Game(flip(fen))), probe(new Game(fen)), fen);
  }
});

test('with the tables the strong side mates as fast as possible and the lone king holds a draw', () => {
  for (const fen of ['4k3/8/8/8/2R5/8/8/4K3 w - - 0 1', '4k3/8/8/4K3/4P3/8/8/8 w - - 0 1', '4k3/8/8/2r5/8/8/8/4K3 b - - 0 1']) {
    const g = new Game(fen);
    let n = 0;
    for (; !g.status().over; n++) {
      assert.ok(n < 60, fen);
      g.play(thinkSync(g, n % 2 ? 'dragon' : 'hint').best);
    }
    assert.equal(g.status().reason, 'mate', fen);
  }
  const draw = new Game('4k3/8/8/4K3/4P3/8/8/8 b - - 0 1');
  for (let n = 0; n < 60 && !draw.status().over; n++) {
    draw.play(thinkSync(draw, 'dragon').best);
    assert.ok(!probe(draw), draw.fen());
  }
  assert.equal(best(new Game()), null);
});

test('the coach does not scold a move that keeps the win, and notices one that lets it go', () => {
  const at = (fen, uci) => { const g = new Game(fen); return review(g, uci, judgeSync(g, uci, seeded(1))); };
  assert.equal(at('4k3/8/8/8/2R5/8/8/4K3 w - - 0 1', 'e1e2'), null);
  assert.equal(at('4k3/8/8/4K3/4P3/8/8/8 w - - 0 1', 'e5d5').code, 'weaker');
  assert.equal(at('4k3/8/4P3/4K3/8/8/8/8 b - - 0 1', 'e8e7'), null);
});

test('hints win the offered positions with a big advantage against the default bot', () => {
  const rng = seeded(5), worth = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  const seen = new Set();
  for (const { s, name } of OFFERED) {
    const fen = s.game.fen(), lead = s.game.pieces().reduce((sum, p) => sum + (p.color === s.side ? 1 : -1) * worth[p.type], 0);
    if (lead < 8 || seen.has(fen)) continue;
    seen.add(fen);
    const g = new Game(fen);
    for (let n = 0; n < 160 && !g.status().over; n++) g.play(thinkSync(g, g.side === s.side ? 'hint' : 'fox', rng).best);
    assert.equal(g.status().winner, s.side, `${name}: ${g.fen()}`);
  }
  assert.ok(seen.size >= 8);
});

test('a lone king takes a free pawn when the position is drawn anyway', () => {
  const game = new Game('8/8/8/8/8/8/4p3/4K2k w - - 0 1'), { move } = best(game);
  game.make(move);
  assert.ok(move.captured);
});
