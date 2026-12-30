// Exact knowledge of the endings King + queen / rook / pawn against a lone king (White is the strong side).
// Tables are built on first use by working back from the mates. No DOM.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'));
  else root.ChessEndgame = factory(root.ChessRules);
})(typeof self !== 'undefined' ? self : this, function (Rules) {
  'use strict';
  const { P, R, Q, K } = Rules;

  // Squares here are 0..63 (file + 8 * rank).
  const LINES = [[0, 1], [0, -1], [1, 0], [-1, 0]], DIAGS = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  const ray = (s, [df, dr]) => {
    const out = [];
    for (let f = (s & 7) + df, r = (s >> 3) + dr; f >= 0 && f < 8 && r >= 0 && r < 8; f += df, r += dr) out.push(f + 8 * r);
    return out;
  };
  const all = Array.from({ length: 64 }, (_, s) => s);
  const RAYS = { [R]: all.map((s) => LINES.map((d) => ray(s, d))), [Q]: all.map((s) => LINES.concat(DIAGS).map((d) => ray(s, d))) };
  const STEPS = all.map((s) => LINES.concat(DIAGS).map((d) => ray(s, d)[0]).filter((t) => t !== undefined));
  const near = (a, b) => Math.abs((a & 7) - (b & 7)) <= 1 && Math.abs((a >> 3) - (b >> 3)) <= 1;
  const at = (wk, bk, x) => wk * 4096 + bk * 64 + x;

  function hits(type, x, target, wk) {
    for (const line of RAYS[type][x]) for (const s of line) {
      if (s === target) return true;
      if (s === wk) break;
    }
    return false;
  }

  // Values: 0 = not won, otherwise plies to mate + 1. `won`: White to move, `lost`: Black to move.
  function buildPiece(type) {
    const won = new Uint8Array(262144), lost = new Uint8Array(262144);
    // Black king's legal squares; null when it can take the piece.
    const flights = (wk, bk, x) => {
      const out = [];
      for (const t of STEPS[bk]) {
        if (near(t, wk)) continue;
        if (t === x) return null;
        if (!hits(type, x, t, wk)) out.push(t);
      }
      return out;
    };
    let front = [];
    for (const wk of all) for (const bk of all) {
      if (near(wk, bk)) continue;
      for (const x of all) {
        if (x === wk || x === bk || !hits(type, x, bk, wk)) continue;
        const f = flights(wk, bk, x);
        if (f && !f.length) { lost[at(wk, bk, x)] = 1; front.push([wk, bk, x]); }
      }
    }
    for (let d = 2; front.length; d += 2) {
      const mine = [], next = [];
      const reach = (wk, bk, x) => {
        const i = at(wk, bk, x);
        if (!won[i] && !hits(type, x, bk, wk)) { won[i] = d; mine.push([wk, bk, x]); }
      };
      for (const [wk, bk, x] of front) {
        for (const w of STEPS[wk]) if (w !== x && !near(w, bk)) reach(w, bk, x);
        for (const line of RAYS[type][x]) for (const s of line) {
          if (s === wk || s === bk) break;
          reach(wk, bk, s);
        }
      }
      for (const [wk, bk, x] of mine) for (const b of STEPS[bk]) {
        if (b === x || near(b, wk) || lost[at(wk, b, x)]) continue;
        const f = flights(wk, b, x);
        if (f && f.length && f.every((t) => won[at(wk, t, x)])) { lost[at(wk, b, x)] = d + 1; next.push([wk, b, x]); }
      }
      front = next;
    }
    return { won, lost };
  }

  // King and pawn: the pawn stays on its file, so one small table per file.
  // Values count plies to a promotion that wins.
  function buildPawn(file) {
    const won = [], lost = [];
    const promo = file + 56, queen = piece(Q).lost, rook = piece(R).lost;
    for (let rank = 6; rank >= 1; rank--) {
      const w = won[rank] = new Uint8Array(4096), b = lost[rank] = new Uint8Array(4096), pawn = file + 8 * rank;
      const guards = (s) => s >> 3 === rank + 1 && Math.abs((s & 7) - file) === 1;
      const white = (wk, bk) => { // best distance after a white move, 0 when no move wins
        let best = 0;
        const see = (v) => { if (v && (!best || v < best)) best = v; };
        const step = pawn + 8;
        if (step !== wk && step !== bk) {
          if (rank === 6) see(queen[at(wk, bk, promo)] || rook[at(wk, bk, promo)] ? 1 : 0);
          else {
            see(lost[rank + 1][wk * 64 + bk]);
            if (rank === 1 && step + 8 !== wk && step + 8 !== bk) see(lost[3][wk * 64 + bk]);
          }
        }
        for (const t of STEPS[wk]) if (t !== pawn && !near(t, bk)) see(b[t * 64 + bk]);
        return best;
      };
      const black = (wk, bk) => { // longest defence, 0 when Black holds
        let worst = 0;
        for (const t of STEPS[bk]) {
          if (near(t, wk) || guards(t)) continue;
          const v = t === pawn ? 0 : w[wk * 64 + t];
          if (!v) return 0;
          if (v > worst) worst = v;
        }
        return worst;
      };
      for (let d = 1; d < 80; d++) {
        const side = d & 1 ? w : b;
        for (const wk of all) for (const bk of all) {
          const i = wk * 64 + bk;
          if (side[i] || near(wk, bk) || wk === pawn || bk === pawn || (side === w && guards(bk))) continue;
          const v = side === w ? white(wk, bk) : black(wk, bk);
          if (v && v <= d) side[i] = d + 1;
        }
      }
    }
    return { won, lost };
  }

  const cache = {};
  function piece(type) { return cache[type] || (cache[type] = buildPiece(type)); }
  function pawns(file) { return cache['p' + file] || (cache['p' + file] = buildPawn(file)); }

  // null: not one of these endings. Otherwise 0 = White does not win, else distance (smaller = sooner).
  function probe(g) {
    let wk = -1, bk = -1, x = -1, type = 0;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88 || !g.board[s]) continue;
      const p = g.board[s], sq = (s & 7) + 8 * (s >> 4);
      if (p === K) wk = sq;
      else if (p === (K | 8)) bk = sq;
      else if (type || ![Q, R, P].includes(p)) return null;
      else { type = p; x = sq; }
    }
    if (!type) return null;
    if (type === P) return pawns(x & 7)[g.turn ? 'lost' : 'won'][x >> 3][wk * 64 + bk];
    return piece(type)[g.turn ? 'lost' : 'won'][at(wk, bk, x)];
  }

  return { probe };
});
