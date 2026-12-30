// The coach of the free game: says what is wrong with a move and why a suggested move is good.
// Works on codes and squares; the texts live in app.js. No DOM.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'), require('./tasks.js'));
  else root.ChessCoach = factory(root.ChessRules, root.ChessTasks);
})(typeof self !== 'undefined' ? self : this, function (Rules, Tasks) {
  'use strict';
  const { FLAG, LETTERS, sqName, colorOf } = Rules;
  const { gain, judge } = Tasks;

  const BAD = 150; // centipawns lost against the best move
  const cap = (score) => Math.max(-1200, Math.min(1200, score));
  const played = (g, uci) => { const c = g.clone(); c.play(uci); return c; };
  const mateMove = (g) => g.moves().find((u) => judge(g, u, { type: 'mate' }) === null) || null;

  // What the opponent could win if the side to move did nothing.
  function threat(g) {
    if (g.inCheck()) return 0;
    const c = g.clone();
    c.turn ^= 1;
    c.ep = -1;
    return gain(c);
  }

  // Minor pieces of the side to move that are still at home.
  const asleep = (g) => {
    const row = g.side === 'w' ? '1' : '8';
    return ['b', 'c', 'f', 'g'].filter((f) => {
      const p = g.pieceAt(f + row);
      return p && p.color === g.side && 'nb'.includes(p.type);
    }).length;
  };

  // `found` comes from ChessBot.judge: {best, score, value, reply}. null: the move is fine.
  // Otherwise {code, soft?, piece?, square?, reply?}; soft tips are advice, not mistakes.
  function review(g, uci, found) {
    const after = played(g, uci), st = after.status();
    if (st.reason === 'mate' || uci === found.best) return null;
    const move = g.find(uci), type = LETTERS[move.piece & 7];
    const drop = cap(found.score) - cap(found.value);
    if (drop >= BAD) {
      if (st.over) return { code: st.reason === 'stalemate' ? 'stalemate' : 'draw' };
      const mate = mateMove(after);
      if (mate) return { code: 'allowsMate', reply: mate };
      const mine = mateMove(g);
      if (mine) return { code: 'missedMate' };
      const reply = found.reply, hit = reply && after.find(reply);
      if (hit && hit.captured && gain(after) > 0) {
        const lost = { piece: LETTERS[hit.captured & 7], square: sqName(hit.to), reply };
        if (hit.to === move.to) return { code: 'hangsMoved', ...lost };
        return { code: threat(g) > 0 ? 'ignoredThreat' : 'leftGuard', ...lost };
      }
      const best = g.find(found.best);
      if (best.captured && judge(g, found.best, { type: 'bestCapture' }) === null) {
        return { code: 'missedCapture', piece: LETTERS[best.captured & 7], square: sqName(best.to) };
      }
      if (reply && judge(after, reply, { type: 'fork' }) === null) return { code: 'allowsFork', reply };
      return { code: 'weaker', reply };
    }
    if (g.full <= 8 && !g.inCheck()) {
      const rights = g.turn ? 12 : 3;
      if (type === 'k' && move.flag < FLAG.CASTLE_K && g.castling & rights) return { code: 'losesCastling', soft: true };
      if (type === 'q' && !move.captured && asleep(g) >= 3) return { code: 'earlyQueen', soft: true };
    }
    return null;
  }

  // Why a good move is good: {code, piece?, square?}.
  function explain(g, uci) {
    const m = g.find(uci), after = played(g, uci);
    if (after.status().reason === 'mate') return { code: 'mate' };
    if (m.promo) return { code: 'promotes' };
    if (m.flag >= FLAG.CASTLE_K) return { code: 'castles' };
    if (g.inCheck()) return { code: 'escapes' };
    if (judge(g, uci, { type: 'fork' }) === null) return { code: 'forks' };
    if (m.captured && judge(g, uci, { type: 'bestCapture' }) === null) {
      return { code: 'takes', piece: LETTERS[m.captured & 7], square: sqName(m.to) };
    }
    if (threat(g) > 0 && gain(after) <= 0) return { code: 'saves' };
    if (judge(g, uci, { type: 'develop' }) === null) return { code: 'develops' };
    if (g.full <= 6 && ['d4', 'e4', 'd5', 'e5'].includes(sqName(m.to)) && LETTERS[m.piece & 7] === 'p') return { code: 'centre' };
    if (after.inCheck()) return { code: 'checks' };
    const aims = after.attacksFrom(m.to).filter((s) => after.board[s] && colorOf(after.board[s]) === after.turn
      && LETTERS[after.board[s] & 7] !== 'k' && !after.attacked(s, after.turn));
    if (aims.length) return { code: 'attacks', piece: LETTERS[after.board[aims[0]] & 7], square: sqName(aims[0]) };
    return { code: 'solid' };
  }

  return { review, explain };
});
