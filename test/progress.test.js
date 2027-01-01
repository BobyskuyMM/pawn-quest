'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Progress, KEY } = require('../js/progress.js');
const { encode, decode } = require('../js/transfer.js');
const { NODES, BASIC_NODES } = require('../js/content.js');

// A code as 6e490df made it: the same envelope, but no `tasks`, `opened` and `last`.
function oldCode({ stars, game, free, name, map }) {
  const body = btoa(JSON.stringify({ stars, game, free, name, map }).replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
  let h = 0x811c9dc5;
  for (const c of body) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return `PAWNQUEST1.${body}.${(h >>> 0).toString(16).padStart(8, '0')}`;
}

const memory = (init = {}) => ({ d: init, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } });

const ids = (nodes) => nodes.map((n) => n.id);
const open = (p) => ids(p.nodes.filter((n) => p.unlocked(n.id)));
const region = (id) => NODES.filter((n) => n.region === id);
const FIRST = ['free', 'castling', 'fork', 'ladder', 'principles', 'skewer'];

test('every region is open from the start, and inside it nodes open one at a time', () => {
  for (const r of new Set(NODES.map((n) => n.region))) {
    const p = new Progress(NODES, memory()), list = ids(region(r));
    assert.deepEqual(open(p), FIRST);
    list.forEach((id, i) => {
      assert.deepEqual(list.filter((x) => p.unlocked(x)), list.slice(0, i + 1));
      assert.equal(p.regionDone(id), false);
      p.complete(id, 1); // the lowest result is enough to go on
      assert.equal(p.next(id), region(r)[i + 1] || null, 'never into another region');
    });
    assert.equal(p.regionDone(list[0]), true);
    assert.deepEqual(open(p).filter((id) => !list.includes(id)), FIRST.filter((id) => !list.includes(id)), 'other regions did not change');
  }
  assert.equal(new Progress(NODES, null).unlocked('zzz'), false);
});

test('the node to try next follows the region played last', () => {
  const p = new Progress(NODES, memory());
  const after = (id) => { p.complete(id, 1); return p.current().id; };
  assert.equal(p.current().id, 'free');
  assert.equal(after('free'), 'defend');
  assert.equal(after('ladder'), 'backrank');
  assert.equal(after('free'), 'defend', 'playing again counts too');
  ids(region('sky')).forEach((id) => p.complete(id, 1));
  assert.equal(p.current().id, 'defend', 'after the last region: the first unfinished one');
  ids(region('castle')).forEach((id) => p.complete(id, 1));
  assert.equal(p.current().id, 'fork', 'after a finished region: the next one');
  assert.equal(after('principles'), 'scholar');
  assert.equal(after('castling'), 'scholar', 'a replay in a finished region does not lead away');
  for (let left = NODES.filter((n) => !p.stars(n.id)).length; left; left--) {
    assert.ok(p.unlocked(p.current().id));
    p.complete(p.current().id, 1);
  }
  assert.equal(p.current(), null);
});

test('a new lesson anywhere in a region locks nothing and is open to everyone who passed that point', () => {
  for (const r of new Set(NODES.map((n) => n.region))) {
    const list = region(r), from = NODES.indexOf(list[0]);
    for (let done = 0; done <= list.length; done++) {
      for (let at = 0; at <= list.length; at++) {
        const s = memory(), p = new Progress(NODES, s, BASIC_NODES);
        p.setName('');
        list.slice(0, done).forEach((n) => p.complete(n.id, 2));
        const was = open(p), code = encode(p.data);
        const nodes = [...NODES];
        nodes.splice(from + at, 0, { id: 'added', kind: 'lesson', region: r, tasks: 3 });
        const imported = new Progress(nodes, memory(), BASIC_NODES);
        imported.replace(decode(code).data);
        for (const q of [new Progress(nodes, s, BASIC_NODES), imported]) {
          const where = `${r}: ${done} done, added at ${at}`;
          was.forEach((id) => assert.ok(q.unlocked(id), `${where}, ${id} closed`));
          assert.equal(q.unlocked('added'), at <= done, where);
          assert.equal(q.total(), done * 2);
          assert.ok(q.unlocked(q.current().id), where);
          if (done && at <= done) assert.equal(q.current().id, 'added', where);
          assert.equal(q.hasNew('added'), false);
          q.complete(q.current().id, 1);
          was.forEach((id) => assert.ok(q.unlocked(id), `${where}, ${id} closed later`));
        }
      }
    }
  }
});

test('new tasks in a finished lesson are marked until it is played again, the stars stay', () => {
  const more = (nodes, id) => nodes.map((n) => (n.id === id ? { ...n, tasks: n.tasks + 1 } : n));
  for (const id of ['mate1', 'moveRook']) {
    const s = memory(), p = new Progress(NODES, s, BASIC_NODES);
    p.complete(id, 3);
    assert.equal(p.hasNew(id), false);
    const later = () => new Progress(more(NODES, id), s, more(BASIC_NODES, id));
    const q = later();
    assert.deepEqual([...NODES, ...BASIC_NODES].filter((n) => q.hasNew(n.id)).map((n) => n.id), [id]);
    assert.equal(q.stars(id), 3);
    q.setName('Оля');
    assert.equal(later().hasNew(id), true, 'still new after another save');
    const imported = new Progress(more(NODES, id), null, more(BASIC_NODES, id));
    imported.replace(decode(encode(p.data)).data);
    assert.equal(imported.hasNew(id), true, 'and after a transfer');
    q.complete(id, 1);
    assert.equal(q.hasNew(id), false);
    assert.equal(later().hasNew(id), false);
    assert.equal(later().stars(id), 3);
  }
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

// Older releases had one chain through the whole map. Both orders are written out: they must not follow the map.
const CHAINS = {
  prototype: ['free', 'defend', 'value', 'check', 'mate1', 'snail', 'castling', 'promotion', 'enpassant', 'stalemate', 'fox',
    'fork', 'pin', 'owl', 'principles', 'scholar', 'italian', 'london', 'black', 'dragon', 'ladder', 'backrank', 'queenmate',
    'patterns', 'mate2', 'rookmate', 'skewer', 'discovered', 'guard', 'pawnking', 'fourknights', 'traps', 'griffin'],
  'mates first': ['free', 'defend', 'value', 'check', 'mate1', 'snail', 'castling', 'promotion', 'enpassant', 'stalemate', 'fox',
    'fork', 'pin', 'owl', 'ladder', 'backrank', 'queenmate', 'patterns', 'mate2', 'rookmate', 'principles', 'scholar', 'italian',
    'london', 'black', 'dragon', 'skewer', 'discovered', 'guard', 'pawnking', 'fourknights', 'traps', 'griffin'],
};
const starsOf = (list) => Object.fromEntries(list.map((id) => [id, 2]));

test('old saves and old codes, with and without `map`, keep everything and do not light up as new', () => {
  for (const [chain, maps] of [['prototype', [undefined, 1]], ['mates first', [2]]]) {
    const order = CHAINS[chain];
    for (const map of maps) {
      for (let done = 0; done <= order.length; done++) {
        const saved = { stars: starsOf([...order.slice(0, done), 'moveRook']), game: { bot: 'snail', side: 'w', coach: false, moves: ['e2e4'] }, free: null, name: 'Оля', map };
        const s = memory({ [KEY]: JSON.stringify(saved) });
        const imported = new Progress(NODES, memory(), BASIC_NODES);
        imported.replace(decode(oldCode(saved)).data);
        for (const p of [new Progress(NODES, s, BASIC_NODES), new Progress(NODES, s, BASIC_NODES), imported]) {
          const where = `${chain}, map ${map}, ${done} done`;
          assert.equal(p.total(), done * 2, where);
          assert.equal(p.everything(), done * 2 + 2);
          assert.equal(p.data.name, 'Оля');
          assert.deepEqual(p.data.game, saved.game);
          assert.equal('map' in p.data, false);
          order.slice(0, done + 1).forEach((id) => assert.ok(p.unlocked(id), `${where}: ${id}`));
          assert.ok([...NODES, ...BASIC_NODES].every((n) => !p.hasNew(n.id)), where);
          assert.ok(done === order.length ? p.current() === null : p.unlocked(p.current().id), where);
        }
        assert.ok(JSON.parse(s.getItem(KEY)).opened, 'an old save is brought up to date when it is first opened');
      }
    }
  }
});

test('an old save goes on in the region already begun', () => {
  const order = CHAINS.prototype;
  const at = (id) => new Progress(NODES, memory({ [KEY]: JSON.stringify({ stars: starsOf(order.slice(0, order.indexOf(id) + 1)) }) })).current().id;
  assert.equal(at('defend'), 'value');
  assert.equal(at('principles'), 'scholar', 'the openings, although the mates are empty');
  assert.equal(at('dragon'), 'ladder');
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

test('the first-run steps are for new players only, and once', () => {
  const s = memory(), p = new Progress(NODES, s);
  assert.equal(p.isNew(), true);
  p.setGame({ bot: 'fox', side: 'w', moves: [] }, 'free'); // settings alone are no progress
  assert.equal(new Progress(NODES, s).isNew(), true);
  p.welcome(); // done or skipped
  assert.equal(p.isNew(), false);
  assert.equal(new Progress(NODES, s).isNew(), false);
  p.reset();
  assert.equal(new Progress(NODES, s).isNew(), true, 'after a reset the next child starts from the beginning');

  for (const save of ['{"stars":{"free":2}}', '{"stars":{},"name":""}']) assert.equal(new Progress(NODES, memory({ [KEY]: save })).isNew(), false, 'played before these steps existed');
  p.complete('free', 1); // came by a direct link
  assert.equal(p.isNew(), false);
  const q = new Progress(NODES, memory());
  q.replace({ stars: {}, tasks: {}, opened: [], last: null, game: null, free: null, name: null });
  assert.equal(q.isNew(), false, 'restored from a copy');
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
