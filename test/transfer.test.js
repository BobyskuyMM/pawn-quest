'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Progress, KEY } = require('../js/progress.js');
const { encode, decode, MAX } = require('../js/transfer.js');
const { Game } = require('../js/rules.js');
const { NODES, BASIC_NODES } = require('../js/content.js');

const memory = (init = {}) => ({ d: init, getItem(k) { return this.d[k] ?? null; }, setItem(k, v) { this.d[k] = v; } });
const MAP_GAME = { bot: 'fox', side: 'b', coach: false, moves: ['e2e4', 'e7e5'] };
const FREE_GAME = { bot: 'griffin', side: 'w', coach: true, moves: ['d2d4'] };
const RAW = { stars: { free: 3, defend: 1 }, game: MAP_GAME, free: FREE_GAME, name: 'Оля', tasks: { free: 2, defend: 5 }, opened: ['value', 'castling'], last: 'defend' };

// A code with a right checksum around any content, as a forger would make it.
function checksum(text) {
  let h = 0x811c9dc5;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}
const wrap = (json, version = 1) => { const body = Buffer.from(json).toString('base64'); return `PAWNQUEST${version}.${body}.${checksum(body)}`; };
const forge = (change) => wrap(JSON.stringify({ ...RAW, name: null, ...change }));

test('export, reset, import brings back stars, name and both games', () => {
  const s = memory();
  const p = new Progress(NODES, s, BASIC_NODES);
  [...NODES, ...BASIC_NODES].forEach((n, i) => p.complete(n.id, 1 + (i % 3)));
  p.setName('Їжачок 🦔 «Ґ»');
  p.welcome();
  p.setGame(MAP_GAME);
  p.setGame(FREE_GAME, 'free');
  const before = structuredClone(p.data), code = encode(p.data);
  assert.match(code, /^[\x21-\x7e]+$/, 'plain ASCII survives any messenger');

  p.reset();
  assert.equal(p.isEmpty(), true);
  assert.equal(p.replace(decode(code).data), true);
  assert.deepEqual(p.data, before);
  assert.deepEqual(new Progress(NODES, s, BASIC_NODES).data, before, 'and after a reload');
});

test('the format stays readable: a code made by version 1.0.0', () => {
  const code = 'PAWNQUEST1.eyJzdGFycyI6eyJmcmVlIjozfSwiZ2FtZSI6bnVsbCwiZnJlZSI6bnVsbCwibmFtZSI6Ilx1MDQxZVx1MDQzYlx1MDQ0ZiJ9.e92bc7e6';
  assert.deepEqual(decode(code), { data: { stars: { free: 3 }, tasks: {}, opened: [], last: null, game: null, free: null, name: 'Оля' } });
});

test('an old save without name and free game can be exported', () => {
  const p = new Progress(NODES, memory({ [KEY]: '{"stars":{"free":2},"game":{"bot":"snail","side":"w","moves":["e2e4"]}}' }));
  const { data } = decode(encode(p.data));
  assert.equal(data.stars.free, 2);
  assert.equal(data.name, null);
  assert.deepEqual(data.game.moves, ['e2e4']);
});

test('whatever the game has saved, its own code is accepted', () => {
  const mate = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  for (const moves of [mate, ['e2e5'], [7], []]) {
    const { data } = decode(encode({ stars: {}, game: null, free: { ...FREE_GAME, coach: false, moves }, name: '' }));
    assert.deepEqual(data.free, { ...FREE_GAME, coach: false, moves: [] }, 'settings stay, a game that cannot go on does not');
    assert.equal(data.name, '', 'a skipped name question stays skipped');
  }
  assert.equal(decode(encode({ stars: {}, game: { ...MAP_GAME, bot: 'zzz' }, free: null, name: null })).data.game, null);
});

test('a very long game fits into the limit', () => {
  const g = new Game(), moves = [];
  let seed = 1;
  while (moves.length < 1000) {
    const all = g.moves().filter((m) => { g.play(m); const { over } = g.status(); g.undo(); return !over; });
    seed = (seed * 48271) % 2147483647;
    const quiet = all.filter((m) => !g.find(m).captured);
    const from = quiet.length ? quiet : all;
    if (!from.length) break;
    moves.push(from[seed % from.length]);
    g.play(moves.at(-1));
  }
  assert.ok(moves.length > 300, `${moves.length}`);
  const code = encode({ stars: {}, game: { ...MAP_GAME, moves }, free: { ...FREE_GAME, moves }, name: null });
  assert.ok(code.length < MAX);
  assert.deepEqual(decode(code).data.free.moves, moves);
});

test('line breaks, invisible characters and text around the code do not matter', () => {
  const code = encode(RAW);
  for (const text of [`\ufeff${code}\r\n`, code.replace(/(.{20})/g, '$1\r\n '), `Код Олі: ${code}\nдякую`, code.replace('.', '.\u200b')]) {
    assert.deepEqual(decode(text), { data: RAW });
  }
});

test('garbage, cut and mistyped codes are refused', () => {
  const code = encode(RAW);
  for (const text of ['', ' \n\u200b']) assert.deepEqual(decode(text), { error: 'empty' });
  for (const text of ['привіт', '{"stars":{}}', 'PAWNQUEST', 'x'.repeat(MAX + 1), code + ' '.repeat(MAX)]) assert.deepEqual(decode(text), { error: 'unknown' });
  for (let n = 'PAWNQUEST1.'.length; n < code.length; n++) assert.deepEqual(decode(code.slice(0, n)), { error: 'damaged' });
  const at = 40, other = code[at] === 'A' ? 'B' : 'A';
  assert.deepEqual(decode(code.slice(0, at) + other + code.slice(at + 1)), { error: 'damaged' });
  for (const json of ['', '{oops', 'null', '5', '[]', '"x"', '{}', '{"stars":[]}', '{"stars":{}}']) assert.deepEqual(decode(wrap(json)), { error: 'damaged' }, json);
});

test('a newer format, lesson or bot asks to update the game', () => {
  for (const code of ['PAWNQUEST2.{anything}', wrap(JSON.stringify(RAW), 12), forge({ stars: { free: 3, defend: 1, someday: 1 } }), forge({ opened: ['someday'] }), forge({ last: 'someday' }),
    forge({ game: { ...MAP_GAME, bot: 'phoenix' } }), forge({ free: { ...FREE_GAME, bot: 'toString' } })]) {
    assert.deepEqual(decode(code), { error: 'newer' }, code);
  }
});

test('a right checksum does not let wrong values in', () => {
  const game = (change) => forge({ game: { ...MAP_GAME, ...change } });
  assert.ok(decode(forge({})).data);
  const bad = [
    ...[0, 4, -1, 1.5, '3', null, true, [3], {}].map((s) => forge({ stars: { free: s, defend: 1 } })),
    ...[5, null, [], { free: 0 }, { free: 1.5 }, { free: '2' }, { value: 3 }, { someday: 3 }].map((tasks) => forge({ tasks })),
    ...[5, null, {}, 'free', [5], [['free']]].map((opened) => forge({ opened })),
    ...[5, {}, ['free']].map((last) => forge({ last })),
    ...[5, {}, [], ' Оля', 'а\nб', 'я'.repeat(21)].map((name) => forge({ name })),
    ...[5, 'x', [], {}, true].map((g) => forge({ game: g })),
    ...['', 'wb', null, ['w']].map((side) => game({ side })),
    game({ bot: 5 }),
    ...[null, 'e2e4', {}, { length: 1, 0: 'e2e4' }, ['e2e5'], ['e2e4', 'e2e4'], [['e2e4']], ['<img src=x>'], ['f2f3', 'e7e5', 'g2g4', 'd8h4']].map((moves) => game({ moves })),
  ];
  for (const code of bad) assert.deepEqual(decode(code), { error: 'damaged' }, Buffer.from(code.split('.')[1], 'base64').toString());
});

test('unknown fields are dropped and prototypes stay clean', () => {
  const clean = { ...RAW, name: null };
  const json = JSON.stringify({ ...clean, extra: 1, game: { ...MAP_GAME, extra: 1 } });
  assert.deepEqual(decode(wrap(json)), { data: clean });
  assert.deepEqual(decode(wrap('{"stars":{"__proto__":3},"game":null,"free":null,"name":null}')), { error: 'newer' });
  assert.deepEqual(Object.keys(decode(wrap(json.replace('{', '{"__proto__":{"x":1},'))).data), ['stars', 'tasks', 'opened', 'last', 'game', 'free', 'name']);
  assert.equal({}.x, undefined);
});

test('replace reports when the browser does not store progress', () => {
  const full = { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); } };
  for (const s of [null, full]) {
    const p = new Progress(NODES, s);
    assert.equal(p.replace(decode(encode(RAW)).data), false);
    assert.equal(p.total(), 4, 'it still works until the page closes');
  }
});

test('progress counts as empty only when there is nothing to lose', () => {
  const p = new Progress(NODES, null);
  p.setName('');
  p.setGame({ ...FREE_GAME, moves: [] }, 'free');
  assert.equal(p.isEmpty(), true);
  for (const change of [{ stars: { free: 1 } }, { name: 'Оля' }, { game: MAP_GAME }, { free: FREE_GAME }]) {
    const q = new Progress(NODES, null);
    Object.assign(q.data, change);
    assert.equal(q.isEmpty(), false, JSON.stringify(change));
  }
});
