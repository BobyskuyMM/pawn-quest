'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Progress, KEY } = require('../js/progress.js');
const { NODES } = require('../js/content.js');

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

test('progress saved before the map grew still counts and opens the first new lesson', () => {
  const old = NODES.slice(0, 20);
  assert.equal(old.at(-1).id, 'dragon');
  const s = memory({ 'chess-trail-v1': JSON.stringify({ stars: Object.fromEntries(old.map((n) => [n.id, 2])), game: null }) });
  const p = new Progress(NODES, s);
  assert.equal(p.total(), 40);
  assert.equal(p.current().id, 'ladder');
  assert.equal(p.unlocked('ladder'), true);
  assert.equal(p.unlocked('backrank'), false);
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
