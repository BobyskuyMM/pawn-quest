// Lesson logic without DOM: what counts as solving a task, and a Session that walks through one task.
// Goals are judged on the position, not against a stored answer, so every correct move is accepted.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'), require('./endgame.js'));
  else root.ChessTasks = factory(root.ChessRules, root.ChessEndgame);
})(typeof self !== 'undefined' ? self : this, function (Rules, Endgame) {
  'use strict';

  const { Game, FLAG, P, N, B, R, Q, K, LETTERS, colorOf, sqIndex, sqName, toUci, validateFen } = Rules;
  const WORTH = [0, 1, 3, 3, 5, 9, 0];
  const worth = (p) => WORTH[p & 7];
  const taken = (m) => worth(m.captured) + (m.promo ? worth(m.promo) - 1 : 0);

  // ---------- Material reasoning ----------

  // Material the side to move can win by captures alone; 0 when nothing is worth taking.
  // In check it must answer the check, so the result may be negative.
  function gain(g, alpha = -Infinity, beta = Infinity, left = 8) {
    const check = g.inCheck();
    if (check && !g.hasLegal()) return -100;
    if (!left) return 0;
    let best = check ? -Infinity : 0;
    if (best >= beta) return best;
    for (const m of g.legal(!check).sort((a, b) => taken(b) - taken(a))) {
      g.make(m);
      const v = taken(m) - gain(g, taken(m) - beta, taken(m) - Math.max(alpha, best), left - 1);
      g.unmake();
      if (v > best) best = v;
      if (best >= beta) break;
    }
    return best;
  }

  const after = (g, m, fn) => { g.make(m); const v = fn(g); g.unmake(); return v; };
  const isMate = (g) => g.inCheck() && !g.hasLegal();
  const net = (g, m) => taken(m) - after(g, m, gain);
  const canMate = (g) => g.legal().some((m) => after(g, m, isMate));
  // After my move: the opponent wins nothing and has no mate in one.
  const isSafe = (g, m) => net(g, m) >= taken(m) && !after(g, m, canMate);

  // Why my move loses material: the moved piece itself is taken, or something else is left unguarded.
  // null when it loses nothing.
  const lossCode = (g, m) => {
    if (isSafe(g, m)) return null;
    if (after(g, m, canMate)) return 'mateThreat';
    return after(g, m, (x) => x.legal(true).some((c) => c.to === m.to && net(x, c) > 0)) ? 'losesPiece' : 'leavesHanging';
  };

  // What I win at least, whatever the opponent answers (called with the opponent to move).
  function forcedGain(g) {
    if (!g.hasLegal()) return g.inCheck() ? 100 : -100;
    let worst = 100;
    for (const m of g.legal()) worst = Math.min(worst, after(g, m, gain) - taken(m));
    return worst;
  }

  // Enemy pieces pinned by the slider on `sq`: [{square, behind}] (0x88 indexes).
  function pinsBy(g, sq) {
    const p = g.board[sq], out = [];
    for (const first of g.attacksFrom(sq)) {
      const hit = g.board[first];
      if (![B, R, Q].includes(p & 7) || !hit || (hit & 8) === (p & 8) || (hit & 7) === K) continue;
      const df = Math.sign((first & 7) - (sq & 7)), dr = Math.sign((first >> 4) - (sq >> 4));
      let s = first + dr * 16 + df;
      while (!(s & 0x88) && !g.board[s]) s += dr * 16 + df;
      if (s & 0x88) continue;
      const back = g.board[s];
      if ((back & 8) === (hit & 8) && ((back & 7) === K || worth(back) > worth(hit))) out.push({ square: first, behind: s });
    }
    return out;
  }

  // Squares behind a dear enemy piece (or the king) that the slider on `sq` hits first: a skewer.
  function skewersBy(g, sq) {
    const p = g.board[sq], out = [];
    if (![B, R, Q].includes(p & 7)) return out;
    for (const first of g.attacksFrom(sq)) {
      const hit = g.board[first];
      if (!hit || (hit & 8) === (p & 8)) continue;
      const s = beyond(g, sq, first), back = s === null ? 0 : g.board[s];
      if (back && (back & 8) === (hit & 8) && worth(back) >= 3 && ((hit & 7) === K || worth(hit) >= worth(back))) out.push(s);
    }
    return out;
  }

  // The first occupied square further along the line from `from` through `via`, or null.
  function beyond(g, from, via) {
    const step = Math.sign((via >> 4) - (from >> 4)) * 16 + Math.sign((via & 7) - (from & 7));
    let s = via + step;
    while (!(s & 0x88) && !g.board[s]) s += step;
    return s & 0x88 ? null : s;
  }

  // Enemy pieces that my other line pieces attack through the square m.from left empty (after the move).
  function openedBy(g, m) {
    const out = [], mine = m.piece & 8;
    for (let s = 0; s < 120; s++) {
      if (s & 0x88 || s === m.to || ![B, R, Q].includes(g.board[s] & 7) || (g.board[s] & 8) !== mine) continue;
      if (!g.attacksFrom(s).includes(m.from)) continue;
      const t = beyond(g, s, m.from);
      if (t !== null && (g.board[t] & 8) !== mine && ((g.board[t] & 7) === K || worth(g.board[t]) >= 3)) out.push(t);
    }
    return out;
  }

  function checkers(g) {
    let n = 0;
    for (let s = 0; s < 120; s++) {
      if (!(s & 0x88) && g.board[s] && colorOf(g.board[s]) !== g.turn && g.attacksFrom(s).includes(g.kings[g.turn])) n++;
    }
    return n;
  }

  // ---------- Forced mates and won endings ----------

  // The side to move mates in at most n moves against any defence.
  const mates = (g, n) => g.legal().some((m) => after(g, m, (x) => mated(x, n - 1)));
  // The side to move is mated now, or in at most n more moves whatever it plays.
  function mated(g, n) {
    if (!g.hasLegal()) return g.inCheck();
    return n > 0 && g.legal().every((m) => after(g, m, (x) => mates(x, n)));
  }

  // How far two heavy pieces are from finishing the ladder (the lone king is to move; lower is better).
  // The king is driven to one of the four edges; the piece on the nearest line behind it is the wall.
  function ladder(g) {
    const king = g.kings[g.turn], heavy = [];
    for (let s = 0; s < 120; s++) if (!(s & 0x88) && [R, Q].includes(g.board[s] & 7)) heavy.push(s);
    const toEdge = [(s) => s >> 4, (s) => 7 - (s >> 4), (s) => s & 7, (s) => 7 - (s & 7)];
    const best = Math.min(...toEdge.map((line) => {
      const k = line(king), lines = heavy.map(line);
      if (lines.includes(k) && lines.includes(k + 1)) return k; // check with the wall in place: the king steps back
      return Math.min(9, ...lines.filter((l) => l > k));
    }));
    const near = heavy.filter((s) => Math.max(Math.abs((s >> 4) - (king >> 4)), Math.abs((s & 7) - (king & 7))) <= 2);
    return best * 10 + near.length * 3;
  }

  // Best move of the winning side: exact in three-piece endings, otherwise mate if it is near, else the next step of the ladder.
  function winningMove(g, goal) {
    const score = (m) => after(g, m, (x) => {
      if (isMate(x)) return -1000;
      if (m.promo) return -900 - worth(m.promo);
      const exact = Endgame.probe(x);
      if (exact !== null) return exact;
      if (mated(x, 1)) return -500;
      // The best step I still have after the king's most stubborn answer; repeating a position is no progress.
      const next = Math.max(...x.legal().map((k) => after(x, k, (y) => Math.min(...y.legal().map((o) => after(y, o, ladder))))));
      return next + ladder(x) / 100 + (g.keys.includes(x.key()) ? 100 : 0);
    });
    const good = g.legal().filter((m) => GOALS[goal.type](g, m, goal) === null);
    return toUci(good.map((m) => [score(m), m]).sort((a, b) => a[0] - b[0])[0][1]);
  }

  // The defender's most stubborn reply. `goal` already counts the moves left after mine.
  function stubbornReply(g, goal) {
    const score = (m) => after(g, m, (x) => {
      if (goal.type === 'mateIn') {
        let n = 1;
        while (n < goal.n && !mates(x, n)) n++;
        return n * 100 - x.legal().filter((o) => after(x, o, (y) => mated(y, n - 1))).length;
      }
      const exact = Endgame.probe(x);
      if (exact !== null) return exact;
      return -Math.max(Math.abs((m.to >> 4) - 3.5), Math.abs((m.to & 7) - 3.5)); // towards the centre
    });
    return toUci(g.legal().map((m) => [score(m), m]).sort((a, b) => b[0] - a[0])[0][1]);
  }

  // ---------- Goals: (game before the move, move, goal) -> null when solved, else a feedback code ----------

  const HOME = { w: { n: ['b1', 'g1'], b: ['c1', 'f1'] }, b: { n: ['b8', 'g8'], b: ['c8', 'f8'] } };

  const GOALS = {
    freeCapture(g, m) {
      if (!m.captured) return 'notCapture';
      return net(g, m) >= taken(m) ? null : 'recaptured';
    },
    bestCapture(g, m) {
      if (after(g, m, isMate)) return null;
      if (!m.captured) return 'notCapture';
      const v = net(g, m);
      if (m.promo && g.legal(true).some((o) => o.from === m.from && o.to === m.to && net(g, o) > v)) return 'otherPromotion';
      if (v <= 0) return 'recaptured';
      return v === Math.max(...g.legal(true).map((o) => net(g, o))) ? null : 'smallCatch';
    },
    // keep: the attacked piece must stay where it is (protect it instead of running away)
    // protect: this own piece must be guarded after the move, counterattack is not enough
    // not: moves with a tactical flaw that pure capture counting does not see
    safe(g, m, goal) {
      if (goal.not && goal.not.includes(toUci(m))) return 'badDefence';
      if (goal.keep && m.from === sqIndex(goal.keep)) return 'mustProtect';
      if (after(g, m, canMate)) return 'mateThreat';
      if (goal.protect && !after(g, m, (x) => x.attacked(sqIndex(goal.protect), x.turn ^ 1))) return 'notProtected';
      return isSafe(g, m) ? null : 'stillHanging';
    },
    check(g, m) {
      if (!after(g, m, (x) => x.inCheck())) return 'noCheck';
      return net(g, m) >= 0 ? null : lossCode(g, m);
    },
    // how: 'king' (step away) | 'block' | 'capture'
    escape(g, m, goal) {
      const how = m.captured ? 'capture' : (m.piece & 7) === K ? 'king' : 'block';
      return how === goal.how ? null : 'otherEscape';
    },
    mate(g, m) {
      if (after(g, m, isMate)) return null;
      if (after(g, m, (x) => !x.hasLegal())) return 'stalemate';
      return after(g, m, (x) => x.inCheck()) ? 'onlyCheck' : 'notMate';
    },
    castle(g, m, goal) {
      if (m.flag === (goal.side === 'k' ? FLAG.CASTLE_K : FLAG.CASTLE_Q)) return null;
      return m.flag >= FLAG.CASTLE_K ? 'otherCastle' : 'notCastle';
    },
    promote(g, m, goal) {
      if (!m.promo) return 'notPromotion';
      return LETTERS[m.promo] === (goal.to || 'q') ? null : 'otherPromotion';
    },
    enPassant(g, m) {
      return m.flag === FLAG.EP ? null : 'notEnPassant';
    },
    fork(g, m) {
      return after(g, m, (x) => {
        const me = x.board[m.to];
        const targets = x.attacksFrom(m.to).filter((s) => {
          const p = x.board[s];
          if (!p || (p & 8) === (me & 8)) return false;
          return (p & 7) === K || worth(p) > worth(me) || !x.attacked(s, x.turn);
        });
        if (targets.length < 2) return 'notFork';
        return forcedGain(x) >= 2 ? null : 'forkFails';
      });
    },
    // target: optional square of the piece that must become pinned
    pin(g, m, goal) {
      const pinned = after(g, m, (x) => pinsBy(x, m.to).map((p) => sqName(p.square)));
      if (!pinned.length || (goal.target && !pinned.includes(goal.target))) return 'notPin';
      return lossCode(g, m);
    },
    attackPinned(g, m) {
      const code = after(g, m, (x) => {
        const mine = x.board[m.to] & 8;
        const pinned = new Set();
        for (let s = 0; s < 120; s++) {
          if (!(s & 0x88) && x.board[s] && (x.board[s] & 8) === mine) pinsBy(x, s).forEach((p) => pinned.add(p.square));
        }
        if (!x.attacksFrom(m.to).some((s) => pinned.has(s) && worth(x.board[s]) > worth(x.board[m.to]))) return 'notAttackPinned';
        return forcedGain(x) >= 2 ? null : 'forkFails';
      });
      return code === 'forkFails' ? lossCode(g, m) || code : code;
    },
    // attacks: optional piece letter the developed piece must hit
    develop(g, m, goal) {
      const type = LETTERS[m.piece & 7], home = HOME[g.side][type];
      if (!home || !home.includes(sqName(m.from))) return 'notDevelop';
      if (type === 'n' && [0, 7].includes(m.to & 7)) return 'knightOnEdge';
      const loss = lossCode(g, m);
      if (loss) return loss;
      const back = g.turn ? 16 : -16, bit = g.turn ? 8 : 0, file = m.to & 7;
      // A bishop right in front of an unmoved d or e pawn, or a knight in front of the bishop's way out.
      if (type === 'b' && (file === 3 || file === 4) && m.to >> 4 === (g.turn ? 5 : 2)
        && g.board[m.to + back] === (P | bit)) return 'blocksPawn';
      if (type === 'n' && m.to >> 4 === (g.turn ? 6 : 1) && (file === 3 || file === 4)
        && g.board[m.to + back + (file === 4 ? 1 : -1)] === (B | bit)) return 'blocksBishop';
      if (goal.attacks && !after(g, m, (x) => x.attacksFrom(m.to).some((s) =>
        x.board[s] && (x.board[s] & 8) !== (m.piece & 8) && LETTERS[x.board[s] & 7] === goal.attacks))) return 'noAttack';
      return null;
    },
    // A line piece hits a dear piece (or the king) and another one stands behind it.
    skewer(g, m) {
      if (!after(g, m, (x) => skewersBy(x, m.to).length)) return 'notSkewer';
      return after(g, m, forcedGain) >= 2 ? null : lossCode(g, m) || 'forkFails';
    },
    // The moved piece opens a line for another own piece, which then attacks the king or a piece.
    discovered(g, m) {
      if (!after(g, m, (x) => openedBy(x, m).length)) return 'notDiscovered';
      return after(g, m, forcedGain) + taken(m) >= 2 ? null : lossCode(g, m) || 'forkFails';
    },
    doubleCheck(g, m) {
      const n = after(g, m, checkers);
      return n > 1 ? null : n ? 'oneCheck' : 'noCheck';
    },
    // Wins at least `gain` points by force, counting what this move takes.
    combo(g, m, goal) {
      return taken(m) + after(g, m, forcedGain) >= goal.gain ? null : 'comboFails';
    },
    // Forced mate in at most n moves, this one included.
    mateIn(g, m, goal) {
      if (after(g, m, (x) => mated(x, goal.n - 1))) return null;
      if (goal.n > 1) return after(g, m, (x) => !x.hasLegal()) ? 'stalemate' : 'noForcedMate';
      return GOALS.mate(g, m);
    },
    // Keep a won ending won; the task ends with mate.
    win(g, m) {
      return after(g, m, (x) => {
        if (!x.hasLegal()) return x.inCheck() ? null : 'stalemate';
        const exact = Endgame.probe(x);
        if (exact) return null;
        if (gain(x) > 0) return 'losesPiece';
        return exact === null ? null : 'losesWin';
      });
    },
    // The same with a pawn; the task ends with a promotion that wins.
    escort(g, m) {
      if (m.promo && ![Q, R].includes(m.promo)) return 'otherPromotion';
      return GOALS.win(g, m);
    },
    // The lone king holds the draw.
    hold(g, m) {
      return m.captured || after(g, m, Endgame.probe) === 0 ? null : 'pawnRuns';
    },
    moves(g, m, goal) {
      return goal.accept.includes(toUci(m)) ? null : 'otherMove';
    },
  };

  const judge = (g, uci, goal) => {
    const m = g.find(uci);
    return m ? GOALS[goal.type](g, m, goal) : 'illegal';
  };
  const accepted = (g, goal) => g.moves().filter((u) => judge(g, u, goal) === null);

  // ---------- Quizzes: the right option is computed from the position ----------

  const QUIZZES = {
    castle: { options: ['Можна', 'Не можна'], answer: (g, t) => (g.castleProblem(t.side) === null ? 0 : 1) },
    enPassant: { options: ['Можна', 'Не можна'], answer: (g) => (g.legal().some((m) => m.flag === FLAG.EP) ? 0 : 1) },
    status: {
      options: ['Мат', 'Пат', 'Лише шах'],
      answer: (g) => {
        const s = g.status();
        return s.reason === 'mate' ? 0 : s.reason === 'stalemate' ? 1 : s.check ? 2 : -1;
      },
    },
    // Can the lone king stop the pawn? The side to move is as in the position.
    race: { options: ['Дожене', 'Не дожене'], answer: (g) => (Endgame.probe(g) ? 1 : 0) },
    trade: {
      options: ['Вигідно', 'Рівний обмін', 'Невигідно'],
      answer: (g, t) => { const v = net(g, g.find(t.move)); return v > 0 ? 0 : v === 0 ? 1 : 2; },
    },
  };

  // Goals played over several moves against a stubborn defender.
  const LONG = ['mateIn', 'win', 'escort'];

  // ---------- Playing a solved position on ----------

  // Non-king pieces of one side, as types.
  const army = (g, side) => Array.from(g.board).filter((p, s) => !(s & 0x88) && p && (p & 7) !== K && colorOf(p) === side).map((p) => p & 7);
  // Enough to win with: a rook or a queen, or two smaller pieces, but not just knights. One pawn is not enough: nearly always
  // a draw, and the tables that know better take too long to build right after a solved task.
  const canWin = (list) => list.some((t) => t === R || t === Q) || (list.length > 1 && list.some((t) => t !== N));
  const total = (list) => list.reduce((sum, t) => sum + WORTH[t], 0);

  // Is there a game left in this position for the child playing `side` ('w' or 'b')? It is legal and not over, the child has
  // something to win with, the opponent cannot take that at once, and is not ahead by a piece or more.
  function playable(g, side) {
    if (validateFen(g.fen()) || g.status().over) return false;
    const me = side === 'b' ? 1 : 0, own = (x) => army(x, me);
    if (!canWin(own(g))) return false;
    const mine = g.turn === me;
    if (!mine && !g.legal(true).every((m) => after(g, m, (x) => canWin(own(x))))) return false;
    return total(own(g)) - total(army(g, me ^ 1)) + (mine ? 1 : -1) * gain(g) > -3;
  }

  // ---------- Session ----------

  // The strongest answer against the player's threat: loses the least material.
  function bestDefence(g) {
    let best = null, low = Infinity;
    for (const m of g.legal()) {
      const v = after(g, m, gain) - taken(m);
      if (v < low) { low = v; best = m; }
    }
    return best && toUci(best);
  }

  // One attempt at one task. The UI (or a test) feeds it moves or quiz answers.
  class Session {
    constructor(task) {
      this.task = task;
      this.game = new Game(task.fen);
      this.done = false;
      this.long = !!task.goal && LONG.includes(task.goal.type);
      this.left = this.long ? task.goal.n || task.goal.within : 0; // my moves left in a long task
      this.follow = false;
      this.index = 0;
      if (task.line) {
        if (task.side !== this.game.side) this.introMove = this.autoLine();
      } else if (task.pre) {
        this.introMove = task.pre;
        if (!this.game.play(task.pre)) throw new Error('Illegal pre move ' + task.pre);
      }
      this.side = this.game.side;
      if (task.quiz) {
        this.options = QUIZZES[task.quiz].options;
        this.right = QUIZZES[task.quiz].answer(this.game, task);
      }
    }

    get goal() {
      if (this.follow) return { type: 'bestCapture' };
      return this.long && this.task.goal.n ? { ...this.task.goal, n: this.left } : this.task.goal;
    }

    // The solved position can be played to the end against a bot.
    get playable() { return this.done && !this.task.quiz && playable(this.game, this.side); }

    autoLine() {
      const step = this.task.line[this.index++];
      if (!step || !this.game.play(step[0])) throw new Error('Broken line at ' + this.index);
      return step[0];
    }

    answer(i) {
      if (i !== this.right) return { ok: false, code: 'wrongAnswer' };
      this.done = true;
      return { ok: true, done: true };
    }

    // -> {ok:false, code} | {ok:true, done, why?, reply?}; `reply` is the opponent's move already played.
    attempt(uci) {
      if (this.task.line) {
        const step = this.task.line[this.index];
        if (uci !== step[0]) return { ok: false, code: 'otherLineMove' };
        this.game.play(uci);
        this.index++;
        const res = { ok: true, why: step[1] };
        if (this.index < this.task.line.length) res.reply = this.autoLine();
        res.done = this.done = this.index >= this.task.line.length;
        return res;
      }
      const code = judge(this.game, uci, this.goal);
      if (code) return { ok: false, code };
      this.game.play(uci);
      if (this.long) return this.advance(uci);
      if (this.task.follow && !this.follow && !this.game.status().over) {
        this.follow = true;
        const reply = bestDefence(this.game);
        this.game.play(reply);
        return { ok: true, done: false, reply };
      }
      this.done = true;
      return { ok: true, done: true };
    }

    // After a good move in a long task: finished, out of moves (start over), or the defender replies.
    advance(uci) {
      this.left--;
      if (this.game.status().reason === 'mate' || (this.task.goal.type === 'escort' && uci.length > 4)) {
        this.done = true;
        return { ok: true, done: true };
      }
      if (!this.left) {
        this.game = new Game(this.task.fen);
        this.left = this.task.goal.within;
        return { ok: false, code: 'tooLong' };
      }
      const reply = stubbornReply(this.game, this.goal);
      this.game.play(reply);
      return { ok: true, done: false, reply };
    }

    // The move to suggest now.
    solution() {
      if (this.task.line) return this.task.line[this.index][0];
      if (this.follow) return accepted(this.game, this.goal)[0];
      if (this.long && this.game.played.length) {
        return this.task.goal.n ? accepted(this.game, this.goal)[0] : winningMove(this.game, this.goal);
      }
      return this.task.solution;
    }
  }

  // Mistakes and hints both count; one slip still earns three stars.
  const starsFor = (slips, tasks) => (slips <= 1 ? 3 : slips <= Math.ceil(tasks / 2) + 1 ? 2 : 1);

  return { GOALS, QUIZZES, Session, judge, accepted, gain, mates, playable, starsFor };
});
