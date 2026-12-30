'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game, START_FEN, validateFen } = require('../js/rules.js');

const PERFT = [
  ['start position', START_FEN, [20, 400, 8902, 197281]],
  ['Kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  ['rook endgame with en passant pins', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['promotions', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['discovered checks', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]],
];
for (const [name, fen, counts] of PERFT) {
  test('perft: ' + name, () => {
    const g = new Game(fen);
    counts.forEach((n, i) => assert.equal(g.perft(i + 1), n, 'depth ' + (i + 1)));
    assert.equal(g.fen(), fen, 'unmake restores the position');
  });
}

const play = (g, moves) => moves.split(' ').forEach((m) => assert.ok(g.play(m), 'illegal ' + m));

test('castling: rights are lost after a king or rook move, even when it returns', () => {
  const g = new Game('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  play(g, 'h1h2 e8e7 h2h1 e7e8');
  assert.equal(g.castleProblem('k'), 'noRights');
  assert.equal(g.castleProblem('q'), null);
  play(g, 'e1c1');
  assert.equal(g.pieceAt('d1').type, 'r');
  assert.equal(g.fen().split(' ')[2], '-');
});

test('castling: a captured rook takes the right away', () => {
  const h = new Game('4k2r/8/8/8/3B4/8/8/4K3 w k - 0 1');
  play(h, 'd4h8');
  assert.equal(h.fen().split(' ')[2], '-');
});

test('castling long is legal when only b1 is attacked', () => {
  const g = new Game('1r2k3/8/8/8/8/8/8/R3K3 w Q - 0 1');
  assert.ok(g.moves().includes('e1c1'));
});

test('en passant lasts one move only', () => {
  const g = new Game('4k3/3p4/8/4P3/8/8/8/4K3 b - - 0 1');
  play(g, 'd7d5');
  assert.ok(g.moves().includes('e5d6'));
  play(g, 'e1e2 e8e7');
  assert.ok(!g.moves().includes('e5d6'));
});

test('mate, stalemate, notation', () => {
  const g = new Game();
  play(g, 'f2f3 e7e5 g2g4 d8h4');
  assert.deepEqual([g.status().reason, g.status().winner], ['mate', 'b']);
  assert.equal(g.played.at(-1).text, 'Фh4#');
  assert.equal(new Game('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').status().reason, 'stalemate');
});

test('draws: material, repetition, fifty moves; mate wins over fifty moves', () => {
  const reason = (fen) => new Game(fen).status().reason;
  assert.equal(reason('4k3/8/8/8/8/8/8/4K3 w - - 0 1'), 'material');
  assert.equal(reason('4k3/8/8/8/8/8/8/4KN2 w - - 0 1'), 'material');
  assert.equal(reason('4kb2/8/8/8/8/8/8/2B1K3 w - - 0 1'), 'material'); // same-coloured bishops
  assert.equal(reason('2b1k3/8/8/8/8/8/8/2B1K3 w - - 0 1'), null);
  assert.equal(reason('4k3/8/8/8/8/8/8/3NKN2 w - - 0 1'), null);
  assert.equal(reason('4k3/8/8/8/8/8/8/R3K3 w - - 100 80'), 'fifty');
  assert.equal(reason('R5k1/5ppp/8/8/8/8/8/4K3 b - - 100 80'), 'mate');
  const g = new Game();
  play(g, 'g1f3 g8f6 f3g1 f6g8 g1f3 g8f6 f3g1');
  assert.equal(g.status().over, false);
  play(g, 'f6g8');
  assert.equal(g.status().reason, 'repetition');
  g.undo();
  assert.equal(g.status().over, false);
});

test('a pinned piece move is reported as exposing the king', () => {
  const g = new Game('4r1k1/8/8/8/8/8/4N3/4K3 w - - 0 1');
  assert.equal(g.exposesKing('e2', 'c3'), true);
  assert.equal(g.exposesKing('e2', 'e5'), false);
});

test('FEN validation', () => {
  assert.equal(validateFen(START_FEN), null);
  assert.ok(validateFen('8/8/8/8/8/8/8/4K3 w - - 0 1'));
  assert.ok(validateFen('4k3/8/8/8/8/8/8/4K3 w K - 0 1'));
  assert.ok(validateFen('P3k3/8/8/8/8/8/8/4K3 w - - 0 1'));
  assert.throws(() => new Game('4k3/8/8/8/8/8/4R3/4K3 w - - 0 1'));
});
