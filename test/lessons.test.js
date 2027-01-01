'use strict';
// Checks the learning content itself: positions, demos, solutions and the map order.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Game, sqIndex } = require('../js/rules.js');
const { Session, QUIZZES, GOALS, judge, accepted } = require('../js/tasks.js');
const { LESSONS, BOTS, NODES, REGIONS, BASICS, BASIC_NODES, demoSteps } = require('../js/content.js');
const { LEVELS } = require('../js/bot.js');

const eachTask = (fn) => Object.entries(LESSONS).forEach(([id, l]) => l.tasks.forEach((t, i) => fn(t, `${id} #${i + 1}`)));
// Rule of the square, counted by hand: White only pushes the a-h pawn, the king runs straight to its queening square.
function runsFree(g) {
  const pawn = g.pieces().find((p) => p.type === 'p').square, king = g.pieces().find((p) => p.type === 'k' && p.color === 'b').square;
  const file = (s) => s.charCodeAt(0);
  const steps = 8 - pawn[1], run = Math.max(Math.abs(file(king) - file(pawn)), 8 - king[1]);
  return run > steps + (g.side === 'b' ? 1 : 0);
}
const isMate = (g, uci) => { const c = g.clone(); c.play(uci); return c.status().reason === 'mate'; };

for (const [id, lesson] of Object.entries(LESSONS)) {
  test('demo is legal: ' + id, () => {
    let g = null;
    demoSteps(lesson).forEach((s, i) => {
      if (s.fen) g = new Game(s.fen);
      assert.ok(g, 'the first step needs a fen');
      assert.ok(s.text, `step ${i + 1} has text`);
      if (s.move) assert.ok(g.play(s.move), `step ${i + 1}: illegal ${s.move}`);
    });
  });

  lesson.tasks.forEach((task, i) => {
    test(`task is solvable: ${id} #${i + 1}`, () => {
      assert.ok(task.text);
      const s = new Session(task);
      assert.equal(s.game.status().over && task.quiz !== 'status', false, 'game is not over yet');
      if (task.quiz) {
        if (task.quiz === 'race') assert.equal(s.right, runsFree(s.game) ? 1 : 0, 'rule of the square');
        assert.ok(s.right >= 0 && s.right < QUIZZES[task.quiz].options.length, 'quiz has an answer');
        assert.ok(task.why, 'quiz explains the answer');
        s.options.forEach((_, k) => assert.equal(new Session(task).answer(k).ok, k === s.right));
        if (task.quiz === 'castle') assert.equal(s.game.castleProblem(task.side), task.reason);
        return;
      }
      if (!task.line) {
        assert.ok(GOALS[task.goal.type], 'known goal');
        assert.equal(judge(s.game, task.solution, s.goal), null, 'stored solution reaches the goal');
        // Escaping check may leave one legal move; in a won ending the challenge is to mate in time.
        if (!['escape', 'win'].includes(task.goal.type)) {
          assert.ok(accepted(s.game, s.goal).length < s.game.moves().length, 'not every move solves the task');
        }
      }
      for (let n = 0; !s.done; n++) {
        assert.ok(n < 40);
        assert.equal(s.game.side, s.side, 'it is the child\'s turn');
        const move = s.solution();
        assert.ok(move, 'a solution exists at every step');
        assert.equal(s.attempt(move).ok, true);
      }
    });
  });
}

test('mate tasks accept every mating move and nothing else', () => {
  eachTask((t, name) => {
    if (!t.goal || t.goal.type !== 'mate') return;
    const g = new Session(t).game;
    assert.deepEqual(accepted(g, t.goal), g.moves().filter((m) => isMate(g, m)), name);
  });
});

test('free capture tasks accept only captures that cannot be punished by recapture', () => {
  eachTask((t, name) => {
    if (!t.goal || t.goal.type !== 'freeCapture') return;
    const g = new Session(t).game;
    for (const m of accepted(g, t.goal)) {
      const c = g.clone();
      assert.ok(c.play(m).captured, name);
      const worse = c.legal(true).filter((r) => r.to === c.stack.at(-1).m.to && (r.captured & 7) >= (r.piece & 7));
      assert.equal(worse.length, 0, name + ' ' + m);
    }
  });
});

test('fork, pin and promotion follow-ups win material after every accepted first move', () => {
  eachTask((t, name) => {
    if (!t.follow) return;
    for (const m of accepted(new Session(t).game, t.goal)) {
      const s = new Session(t);
      s.attempt(m);
      if (s.done) continue; // mate right away
      assert.ok(s.solution(), `${name} ${m}`);
      assert.equal(s.attempt(s.solution()).done, true);
    }
  });
});

test('win tasks: after any accepted first move the hints alone finish in time', () => {
  eachTask((t, name) => {
    if (!t.goal || t.goal.type !== 'win') return;
    for (const first of accepted(new Session(t).game, t.goal)) {
      const s = new Session(t), line = [first];
      s.attempt(first);
      while (!s.done) {
        line.push(s.solution());
        assert.equal(s.attempt(line.at(-1)).ok, true, `${name}: ${line.join(' ')}`);
      }
    }
  });
});

const judged = (id, n, uci) => {
  const task = LESSONS[id].tasks[n - 1];
  return judge(new Session(task).game, uci, task.goal);
};

test('value #4: the knight is really undefended and still worth less than the queen trade', () => {
  const { game } = new Session(LESSONS.value.tasks[3]);
  assert.equal(judge(game, 'f3g4', { type: 'freeCapture' }), null);
  assert.equal(judged('value', 4, 'f3g4'), 'smallCatch');
  assert.equal(judged('value', 4, 'f3d5'), null);
});

test('protect tasks need a real defender, a counterattack is not enough', () => {
  for (const m of ['g8f6', 'd7d5']) assert.equal(judged('black', 3, m), 'notProtected', m);
  assert.equal(judged('black', 3, 'f7f6'), 'badDefence');
  assert.equal(judged('scholar', 2, 'g7g5'), 'notProtected');
  eachTask((t, name) => {
    if (!t.goal || !t.goal.protect) return;
    const s = new Session(t);
    const accepts = accepted(s.game, t.goal);
    assert.ok(accepts.includes('b8c6') && accepts.includes('d7d6'), name);
    for (const m of accepts) {
      const g = s.game.clone();
      g.play(m);
      assert.ok(g.attacked(sqIndex(t.goal.protect), s.side === 'b' ? 1 : 0), `${name} ${m}`);
    }
  });
});

test('combo, skewer and discovered-attack tasks accept only moves that beat every simple capture', () => {
  eachTask((t, name) => {
    if (!t.goal || !['combo', 'skewer', 'discovered'].includes(t.goal.type)) return;
    const { game } = new Session(t);
    const list = accepted(game, t.goal);
    assert.ok(list.length <= 2, `${name}: ${list}`);
    const simple = accepted(game, { type: 'bestCapture' }).filter((m) => !list.includes(m));
    for (const m of simple) assert.equal(judge(game, m, { type: 'combo', gain: t.goal.gain || 2 }), 'comboFails', `${name} ${m}`);
  });
});

test('the pin task about c6 does not accept another pin', () => {
  assert.equal(judged('fourknights', 4, 'f1b5'), null);
  assert.equal(judged('fourknights', 4, 'f1c4'), 'notPin');
});

test('feedback names the real reason', () => {
  assert.equal(judged('principles', 5, 'f1e2'), 'leavesHanging');
  assert.equal(judged('principles', 5, 'f1d3'), 'leavesHanging');
  assert.equal(judged('principles', 3, 'f1a6'), 'losesPiece');
  assert.equal(judged('promotion', 4, 'c7d8r'), 'otherPromotion');
  assert.equal(judged('principles', 3, 'f1d3'), 'blocksPawn');
  assert.equal(judged('principles', 2, 'f1d3'), 'blocksPawn');
  assert.equal(judged('principles', 2, 'g1e2'), 'blocksBishop');
});

test('every feedback code has a text in the UI', () => {
  const src = (f) => fs.readFileSync(path.join(__dirname, '../js', f), 'utf8');
  const texts = src('app.js').match(/const FEEDBACK = \{([\s\S]*?)\n  \};/)[1];
  eachTask((t, name) => {
    if (!t.goal) return;
    const { game } = new Session(t);
    for (const m of game.moves()) {
      const code = judge(game, m, t.goal);
      if (code) assert.ok(texts.includes(`    ${code}: '`), `${name} ${m}: ${code}`);
    }
  });
});

test('wrong moves are rejected without changing the position', () => {
  const s = new Session(LESSONS.mate1.tasks[0]);
  const fen = s.game.fen();
  assert.deepEqual(s.attempt('g1f1'), { ok: false, code: 'notMate' });
  assert.equal(s.game.fen(), fen);
});

test('tasks with a star accept every legal move to a star and nothing else', () => {
  eachTask((t, name) => {
    if (!t.marks) return;
    const { game } = new Session(t);
    assert.equal(t.goal.type, 'moves', name);
    assert.deepEqual(game.moves().filter((m) => t.marks.includes(m.slice(2, 4))).sort(), [...t.goal.accept].sort(), name);
  });
});

test('the basics teach all six pieces and capturing, in short texts', () => {
  assert.deepEqual(BASICS.lessons.slice(0, 6).map((id) => LESSONS[id].icon[1]).sort(), ['b', 'k', 'n', 'p', 'q', 'r']);
  for (const id of BASICS.lessons) {
    const { demo, tasks, icon } = LESSONS[id];
    for (const s of [...demo, ...tasks]) assert.ok(s.text.length <= 85, s.text);
    if (id === 'moveTake') continue;
    for (const t of tasks) assert.equal(new Session(t).game.find(t.solution).piece & 7, ' pnbrqk'.indexOf(icon[1]), `${id}: ${t.text}`);
  }
});

test('map: every lesson and bot appears exactly once, at least three strengths of bots', () => {
  const ids = [...NODES, ...BASIC_NODES].map((n) => n.id);
  assert.ok(NODES.every((n) => n.region !== BASICS.id), 'the basics stay off the map');
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual([...ids].sort(), [...Object.keys(LESSONS), ...Object.keys(BOTS)].sort());
  assert.ok(new Set(Object.values(BOTS).map((b) => b.level)).size >= 3);
  Object.values(BOTS).forEach((b) => assert.ok(LEVELS[b.level]));
  assert.ok(REGIONS.every((r) => r.lessons.length));
  REGIONS.forEach((r) => assert.ok([1, 2, 3].includes(r.level), `${r.id}: difficulty`));
});
