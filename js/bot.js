// Computer opponents: alpha-beta search with quiescence. No DOM.
// The search is a generator that yields often, so `think` can run it in short slices on the main
// thread (workers cannot be loaded from file://).
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'), require('./endgame.js'));
  else root.ChessBot = factory(root.ChessRules, root.ChessEndgame);
})(typeof self !== 'undefined' ? self : this, function (Rules, Endgame) {
  'use strict';

  const { P, B, Q, K, toUci } = Rules;
  const VALUE = [0, 100, 320, 330, 500, 900, 0];
  const MATE = 100000;

  // depth: search depth; blunder: chance of a random move; noise: random centipawns added to each
  // move's score; time: soft limit in ms; tables: plays the endings of endgame.js exactly.
  const LEVELS = {
    snail: { depth: 1, blunder: 0.5, noise: 160, time: 300 },
    fox: { depth: 1, blunder: 0.18, noise: 70, time: 400 },
    owl: { depth: 2, blunder: 0.05, noise: 25, time: 800 },
    dragon: { depth: 4, blunder: 0, noise: 0, time: 1300, tables: true },
    griffin: { depth: 5, blunder: 0, noise: 0, time: 2500, tables: true },
    hint: { depth: 3, blunder: 0, noise: 0, time: 700, tables: true },
    reply: { depth: 2, blunder: 0, noise: 0, time: 500, tables: true }, // same horizon as `hint`, seen after a move
  };

  // Piece-square tables, white's view, rank 8 first.
  const T = (s) => s.trim().split(/\s+/).map(Number);
  const PST = [null,
    T(`0 0 0 0 0 0 0 0  50 50 50 50 50 50 50 50  10 10 20 30 30 20 10 10  5 5 10 25 25 10 5 5
       0 0 0 22 22 0 0 0  5 -5 -10 0 0 -10 -5 5  5 10 10 -20 -20 10 10 5  0 0 0 0 0 0 0 0`),
    T(`-50 -40 -30 -30 -30 -30 -40 -50  -40 -20 0 0 0 0 -20 -40  -30 0 10 15 15 10 0 -30  -30 5 15 20 20 15 5 -30
       -30 0 15 20 20 15 0 -30  -30 5 10 15 15 10 5 -30  -40 -20 0 5 5 0 -20 -40  -50 -40 -30 -30 -30 -30 -40 -50`),
    T(`-20 -10 -10 -10 -10 -10 -10 -20  -10 0 0 0 0 0 0 -10  -10 0 5 10 10 5 0 -10  -10 5 5 10 10 5 5 -10
       -10 0 10 10 10 10 0 -10  -10 10 10 10 10 10 10 -10  -10 5 0 0 0 0 5 -10  -20 -10 -10 -10 -10 -10 -10 -20`),
    T(`0 0 0 0 0 0 0 0  5 10 10 10 10 10 10 5  -5 0 0 0 0 0 0 -5  -5 0 0 0 0 0 0 -5
       -5 0 0 0 0 0 0 -5  -5 0 0 0 0 0 0 -5  -5 0 0 0 0 0 0 -5  0 0 0 5 5 0 0 0`),
    T(`-20 -10 -10 -5 -5 -10 -10 -20  -10 0 0 0 0 0 0 -10  -10 0 5 5 5 5 0 -10  -5 0 5 5 5 5 0 -5
       0 0 5 5 5 5 0 -5  -10 5 5 5 5 5 0 -10  -10 0 5 0 0 0 0 -10  -20 -10 -10 -5 -5 -10 -10 -20`),
    T(`-30 -40 -40 -50 -50 -40 -40 -30  -30 -40 -40 -50 -50 -40 -40 -30  -30 -40 -40 -50 -50 -40 -40 -30
       -30 -40 -40 -50 -50 -40 -40 -30  -20 -30 -30 -40 -40 -30 -30 -20  -10 -20 -20 -20 -20 -20 -20 -10
       20 20 0 0 0 0 20 20  20 30 10 0 0 10 30 20`),
  ];
  const centreDistance = (s) => Math.max(3 - (s >> 4), (s >> 4) - 4) + Math.max(3 - (s & 7), (s & 7) - 4);

  // Score in centipawns for the side to move.
  function evaluate(g) {
    const score = [0, 0], force = [0, 0];
    for (let s = 0; s < 120; s++) {
      if (s & 0x88) { s += 7; continue; }
      const p = g.board[s];
      if (!p) continue;
      const c = p & 8 ? 1 : 0, type = p & 7;
      if (type !== K) {
        const file = s & 7, rank = s >> 4;
        score[c] += VALUE[type] + PST[type][(c ? rank : 7 - rank) * 8 + file];
        if (type !== P) force[c] += VALUE[type];
      }
    }
    const endgame = force[0] + force[1] <= 2600;
    for (const c of [0, 1]) {
      const s = g.kings[c];
      if (!endgame) score[c] += PST[K][(c ? s >> 4 : 7 - (s >> 4)) * 8 + (s & 7)];
      else score[c] -= 10 * centreDistance(s);
    }
    // Winning endgame: push the lone king to the edge and bring the own king closer.
    if (endgame) {
      for (const c of [0, 1]) {
        if (force[c] >= force[c ^ 1] + 400) {
          const a = g.kings[c], e = g.kings[c ^ 1];
          const dist = Math.max(Math.abs((a >> 4) - (e >> 4)), Math.abs((a & 7) - (e & 7)));
          score[c] += 12 * centreDistance(e) - 6 * dist;
        }
      }
    }
    return score[g.turn] - score[g.turn ^ 1];
  }

  const order = (moves) => {
    for (const m of moves) {
      m.rank = (m.captured ? 10 * VALUE[m.captured & 7] - VALUE[m.piece & 7] + 1000 : 0) + VALUE[m.promo];
    }
    return moves.sort((a, b) => b.rank - a.rank);
  };

  function quiesce(g, alpha, beta, left) {
    const stand = evaluate(g);
    if (stand >= beta || !left) return stand;
    if (stand > alpha) alpha = stand;
    for (const m of order(g.pseudo(true))) {
      g.make(m);
      if (g.attacked(g.kings[g.turn ^ 1], g.turn)) { g.unmake(); continue; }
      const v = -quiesce(g, -beta, -alpha, left - 1);
      g.unmake();
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return alpha;
  }

  function negamax(g, depth, alpha, beta, ply) {
    if (g.half >= 100 || g.insufficientMaterial()) return g.hasLegal() || !g.inCheck() ? 0 : ply - MATE;
    if (depth <= 0) {
      if (!g.hasLegal()) return g.inCheck() ? ply - MATE : 0;
      return quiesce(g, alpha, beta, 6);
    }
    let any = false;
    for (const m of order(g.pseudo())) {
      g.make(m);
      if (g.attacked(g.kings[g.turn ^ 1], g.turn)) { g.unmake(); continue; }
      any = true;
      const v = -negamax(g, depth - 1, -beta, -alpha, ply + 1);
      g.unmake();
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    if (!any) return g.inCheck() ? ply - MATE : 0;
    return alpha;
  }

  // The first reply level as a generator: one yield per reply keeps slices short.
  function* replies(g, depth, alpha, beta) {
    if (depth <= 0) return negamax(g, 0, alpha, beta, 1);
    const moves = order(g.legal());
    if (!moves.length) return g.inCheck() ? 1 - MATE : 0;
    if (g.half >= 100 || g.insufficientMaterial()) return 0;
    for (const m of moves) {
      yield;
      g.make(m);
      const v = -negamax(g, depth - 1, -beta, -alpha, 2);
      g.unmake();
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return alpha;
  }

  // Iterative deepening. `out.best` always holds the best finished answer, so the caller may stop any time.
  function* search(game, level, rng, out) {
    const g = game.clone();
    const seen = new Set(g.keys);
    let moves = g.legal();
    if (!moves.length) return;
    for (let i = moves.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [moves[i], moves[j]] = [moves[j], moves[i]];
    }
    out.best = toUci(moves[0]);
    if (rng() < level.blunder) return;
    const known = level.tables ? Endgame.best(g) : null;
    if (known && known.move) {
      out.best = toUci(known.move);
      out.score = known.score;
      return;
    }
    order(moves);
    for (let depth = 1; depth <= level.depth; depth++) {
      let best = -Infinity, bestMove = null;
      for (const m of moves) {
        yield;
        g.make(m);
        const alpha = level.noise ? -Infinity : best;
        let v = -(yield* replies(g, depth - 1, -Infinity, -alpha));
        if (v > 0 && v < MATE - 100 && seen.has(g.key())) v = 0; // do not repeat moves when better
        g.unmake();
        if (level.noise && Math.abs(v) < MATE - 100) v += (rng() - 0.5) * 2 * level.noise;
        if (v > best) { best = v; bestMove = m; }
      }
      out.best = toUci(bestMove);
      out.score = known ? known.score : best; // the same scale as for the other side of this ending
      out.depth = depth;
      if (best > MATE - 100) return;
      moves = [bestMove].concat(moves.filter((m) => m !== bestMove));
    }
  }

  // Runs without yielding to the event loop (tests).
  function thinkSync(game, levelName, rng) {
    const out = {};
    for (const _ of search(game, LEVELS[levelName], rng || Math.random, out)); // eslint-disable-line no-unused-vars
    return out;
  }

  // Runs in ~10 ms slices. `done(uci, {score, depth})` is called once unless the returned cancel() is called first.
  function think(game, levelName, done, minDelay) {
    const level = LEVELS[levelName], out = {}, start = Date.now();
    const it = search(game, level, Math.random, out);
    let cancelled = false;
    const finish = () => setTimeout(() => { if (!cancelled) done(out.best || null, out); },
      Math.max(0, (minDelay || 0) - (Date.now() - start)));
    const slice = () => {
      if (cancelled) return;
      const until = Date.now() + 10;
      while (Date.now() < until) if (it.next().done) return finish();
      if (Date.now() - start > level.time) return finish();
      setTimeout(slice, 0);
    };
    setTimeout(slice, 0);
    return () => { cancelled = true; };
  }

  // How good a move is against the best one, from the mover's side: {best, score, value, reply}.
  const verdict = (game, uci) => {
    const g = game.clone();
    g.play(uci);
    const st = g.status();
    return { g, over: st.over, value: st.reason === 'mate' ? MATE : 0 };
  };
  function judgeSync(game, uci, rng) {
    const top = thinkSync(game, 'hint', rng), v = verdict(game, uci);
    if (v.over) return { best: top.best, score: top.score, value: v.value, reply: null };
    const r = thinkSync(v.g, 'reply', rng);
    return { best: top.best, score: top.score, value: -r.score, reply: r.best };
  }
  // The same in slices; returns cancel().
  function judge(game, uci, done) {
    let stop = think(game, 'hint', (best, top) => {
      const v = verdict(game, uci);
      if (v.over) { done({ best, score: top.score, value: v.value, reply: null }); return; }
      stop = think(v.g, 'reply', (reply, r) => done({ best, score: top.score, value: -r.score, reply }));
    });
    return () => stop();
  }

  return { LEVELS, evaluate, thinkSync, think, judgeSync, judge };
});
