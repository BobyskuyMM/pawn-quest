'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Progress, KEY } = require('../js/progress.js');
const { encode, decode } = require('../js/transfer.js');
const { NODES, BASIC_NODES } = require('../js/content.js');

const memory = (init = {}) => ({ d: init, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } });

test('the map unlocks one node at a time from start to finish', () => {
  const p = new Progress(NODES, memory());
  NODES.forEach((n, i) => {
    assert.equal(p.current().id, n.id);
    assert.deepEqual(NODES.map((x) => p.unlocked(x.id)), NODES.map((_, k) => k <= i));
    p.complete(n.id, 1); // the lowest result is enough to go on
  });
  assert.equal(p.current(), null);
});

test('progress survives a reload, keeps the best stars, and can be reset', () => {
  const s = memory();
  const p = new Progress(NODES, s);
  p.complete('free', 3);
  p.complete('free', 1);
  p.setGame({ bot: 'snail', side: 'w', moves: ['e2e4'] });
  const q = new Progress(NODES, s);
  assert.equal(q.stars('free'), 3);
  assert.deepEqual(q.data.game.moves, ['e2e4']);
  q.reset();
  assert.equal(new Progress(NODES, s).total(), 0);
});

// The order of the published prototype, written out: it must not follow changes of the map.
const OLD_ORDER = ['free', 'defend', 'value', 'check', 'mate1', 'snail', 'castling', 'promotion', 'enpassant', 'stalemate', 'fox',
  'fork', 'pin', 'owl', 'principles', 'scholar', 'italian', 'london', 'black', 'dragon', 'ladder', 'backrank', 'queenmate',
  'patterns', 'mate2', 'rookmate', 'skewer', 'discovered', 'guard', 'pawnking', 'fourknights', 'traps', 'griffin'];
const starsOf = (ids) => Object.fromEntries(ids.map((id) => [id, 2]));
const load = (saved) => new Progress(NODES, memory({ [KEY]: JSON.stringify(saved) }), BASIC_NODES);
// Done nodes come first and the next step is right after them.
const noGaps = (p, done) => {
  assert.deepEqual(p.nodes.slice(0, done).map((n) => p.stars(n.id) > 0), Array(done).fill(true));
  assert.equal(p.current(), p.nodes[done] || null);
  assert.ok(!p.current() || p.unlocked(p.current().id));
};

test('the mates come before the openings for a new player', () => {
  const at = (id) => NODES.findIndex((n) => n.id === id);
  assert.equal(at('ladder'), at('owl') + 1);
  assert.equal(at('principles'), at('rookmate') + 1);
  assert.equal(at('skewer'), at('dragon') + 1);
  assert.deepEqual(new Progress(NODES, null).nodes, NODES);
});

test('a prototype save at any point keeps its stars and everything it had unlocked, without gaps', () => {
  for (let done = 0; done <= OLD_ORDER.length; done++) {
    const saved = { stars: starsOf(OLD_ORDER.slice(0, done)), game: null, free: null, name: null };
    const imported = new Progress(NODES, memory(), BASIC_NODES);
    imported.replace(decode(encode(saved)).data);
    for (const p of [load(saved), imported]) {
      assert.equal(p.total(), done * 2);
      OLD_ORDER.slice(0, done + 1).forEach((id) => assert.ok(p.unlocked(id), `${done}: ${id}`));
      noGaps(p, done);
    }
  }
});

test('a prototype save can be played to the end, with a reload after every step', () => {
  for (let done = 0; done <= OLD_ORDER.length; done++) {
    let saved = { stars: starsOf(OLD_ORDER.slice(0, done)), game: null };
    for (let n = done; n < NODES.length; n++) {
      const p = load(saved), open = NODES.filter((x) => p.unlocked(x.id)).map((x) => x.id);
      noGaps(p, n);
      p.complete(p.current().id, 1);
      noGaps(p, n + 1);
      saved = p.data;
      const q = load(saved);
      open.forEach((id) => assert.ok(q.unlocked(id), `${done}, step ${n}: ${id} closed again`));
    }
    assert.equal(load(saved).current(), null);
    assert.deepEqual(load(saved).nodes, NODES, 'the finished map has the new order');
  }
});

test('a save in the new order never falls back to the old one', () => {
  for (let done = 0; done <= NODES.length; done++) {
    const p = new Progress(NODES, memory(), BASIC_NODES);
    NODES.slice(0, done).forEach((n) => p.complete(n.id, 1));
    const code = encode(p.data);
    for (const q of [load(p.data), load(decode(code).data)]) { assert.deepEqual(q.nodes, NODES); noGaps(q, done); }
    // An old copy of the page drops the mark. Only right after the owl it is unclear which order it was.
    if (done === NODES.findIndex((n) => n.id === 'owl') + 1) continue;
    const { map, ...unmarked } = p.data;
    assert.deepEqual(load(unmarked).nodes, NODES, `${done}`);
  }
});

test('the basics are always open, and neither need the map nor change it', () => {
  const s = memory(), p = new Progress(NODES, s, BASIC_NODES);
  const map = () => [p.total(), p.current().id, NODES.map((n) => p.unlocked(n.id))];
  const before = map();
  assert.equal(before[1], 'free');
  assert.ok(p.unlocked('free'));
  BASIC_NODES.forEach((n) => assert.ok(p.unlocked(n.id), n.id));
  assert.equal(p.next('moveRook').id, 'moveBishop');
  assert.equal(p.next('moveTake'), null);
  for (const n of BASIC_NODES) p.complete(n.id, 3);
  assert.deepEqual(map(), before);
  assert.equal(p.everything(), 21);
  assert.equal(p.isEmpty(), false, 'these stars can be lost too');
  assert.equal(new Progress(NODES, s, BASIC_NODES).stars('moveTake'), 3);
});

test('player name: asked once, cleaned, kept, cleared by a reset', () => {
  const old = memory({ [KEY]: '{"stars":{"free":2},"game":null}' });
  const p = new Progress(NODES, old);
  assert.equal(p.data.name, null, 'an old save has not been asked yet');
  p.setName('');
  assert.equal(new Progress(NODES, old).data.name, '', 'skipping is remembered');
  p.setName('  Марія \n  Анна  ');
  assert.equal(new Progress(NODES, old).data.name, 'Марія Анна');
  assert.equal(p.stars('free'), 2);
  p.setName('я'.repeat(50));
  assert.equal(p.data.name.length, 20);
  p.reset();
  assert.equal(new Progress(NODES, old).data.name, null);
  assert.equal(new Progress(NODES, memory({ [KEY]: '{"stars":{},"name":{"a":1}}' })).data.name, null);
});

test('damaged or missing storage does not break the game', () => {
  for (const s of [null, memory({ [KEY]: '{oops' }), memory({ [KEY]: '{"stars":{"free":"x","zzz":3},"game":5}' })]) {
    const p = new Progress(NODES, s);
    assert.equal(p.total(), 0);
    assert.equal(p.data.game, null);
    p.complete('free', 2);
    assert.equal(p.stars('free'), 2);
  }
});

test('a saved game with a wrong side is dropped', () => {
  const load = (side) => new Progress(NODES, memory({ [KEY]: JSON.stringify({ stars: {}, game: { bot: 'snail', side, moves: ['e2e4'] } }) })).data.game;
  for (const side of ['', 'wb', 'x', null, ['w']]) assert.equal(load(side), null);
  assert.equal(load('b').side, 'b');
});
