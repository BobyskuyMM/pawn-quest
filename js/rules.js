// Complete chess rules on a 0x88 board. No DOM, no dependencies.
// Moves cross module borders as UCI strings ("e2e4", "a7a8q"); move objects are engine-internal.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessRules = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const P = 1, N = 2, B = 3, R = 4, Q = 5, K = 6; // black pieces have bit 8 set
  const LETTERS = ' pnbrqk';
  const FLAG = { NORMAL: 0, DOUBLE: 1, EP: 2, CASTLE_K: 3, CASTLE_Q: 4 };

  const KNIGHT = [33, 31, 18, 14, -33, -31, -18, -14];
  const DIAG = [17, 15, -17, -15];
  const LINE = [16, -16, 1, -1];
  const ALL = DIAG.concat(LINE);

  // Castling rights bits: 1 = K, 2 = Q, 4 = k, 8 = q. A move touching one of these squares clears the bits.
  const RIGHTS_LOST = { 0: 2, 4: 3, 7: 1, 112: 8, 116: 12, 119: 4 };

  const sqName = (s) => 'abcdefgh'[s & 7] + ((s >> 4) + 1);
  const sqIndex = (n) => (n.charCodeAt(1) - 49) * 16 + (n.charCodeAt(0) - 97);
  const colorOf = (p) => (p & 8 ? 1 : 0);

  function toUci(m) {
    return sqName(m.from) + sqName(m.to) + (m.promo ? LETTERS[m.promo] : '');
  }

  class Game {
    constructor(fen) {
      this.load(fen || START_FEN);
    }

    load(fen) {
      const error = validateFen(fen);
      if (error) throw new Error('Bad FEN (' + error + '): ' + fen);
      const [rows, turn, castling, ep, half, full] = fen.trim().split(/\s+/);
      this.board = new Array(128).fill(0);
      this.kings = [-1, -1];
      rows.split('/').forEach((row, i) => {
        let sq = (7 - i) * 16;
        for (const ch of row) {
          if (ch >= '1' && ch <= '8') { sq += +ch; continue; }
          const type = LETTERS.indexOf(ch.toLowerCase());
          const black = ch === ch.toLowerCase();
          this.board[sq] = type | (black ? 8 : 0);
          if (type === K) this.kings[black ? 1 : 0] = sq;
          sq++;
        }
      });
      this.turn = turn === 'b' ? 1 : 0;
      this.castling = 0;
      for (const ch of castling || '-') {
        const i = 'KQkq'.indexOf(ch);
        if (i >= 0) this.castling |= 1 << i;
      }
      this.ep = ep && ep !== '-' ? sqIndex(ep) : -1;
      this.half = +half || 0;
      this.full = +full || 1;
      this.stack = [];
      this.played = [];
      this.keys = [this.key()];
      if (this.attacked(this.kings[this.turn ^ 1], this.turn)) {
        throw new Error('Side not to move is in check: ' + fen);
      }
    }

    clone() {
      const g = Object.create(Game.prototype);
      Object.assign(g, this, {
        board: this.board.slice(), kings: this.kings.slice(),
        stack: this.stack.slice(), played: this.played.slice(), keys: this.keys.slice(),
      });
      return g;
    }

    get side() { return this.turn ? 'b' : 'w'; }

    // ---------- FEN and repetition key ----------

    placement() {
      const rows = [];
      for (let r = 7; r >= 0; r--) {
        let row = '', empty = 0;
        for (let f = 0; f < 8; f++) {
          const p = this.board[r * 16 + f];
          if (!p) { empty++; continue; }
          if (empty) { row += empty; empty = 0; }
          const ch = LETTERS[p & 7];
          row += p & 8 ? ch : ch.toUpperCase();
        }
        rows.push(row + (empty || ''));
      }
      return rows.join('/');
    }

    castlingText() {
      let s = '';
      for (let i = 0; i < 4; i++) if (this.castling & (1 << i)) s += 'KQkq'[i];
      return s || '-';
    }

    fen() {
      return [this.placement(), this.side, this.castlingText(),
        this.ep >= 0 ? sqName(this.ep) : '-', this.half, this.full].join(' ');
    }

    // The en passant square matters for repetition only when the capture is really possible.
    key() {
      const ep = this.ep >= 0 && this.legal().some((m) => m.flag === FLAG.EP) ? sqName(this.ep) : '-';
      return [this.placement(), this.side, this.castlingText(), ep].join(' ');
    }

    // ---------- Attacks ----------

    attacked(sq, by) {
      const b = this.board, bit = by ? 8 : 0;
      const back = by ? 16 : -16; // from a square towards the pawns that attack it
      for (const d of [back + 1, back - 1]) {
        const s = sq + d;
        if (!(s & 0x88) && b[s] === (P | bit)) return true;
      }
      for (const d of KNIGHT) {
        const s = sq + d;
        if (!(s & 0x88) && b[s] === (N | bit)) return true;
      }
      for (let i = 0; i < 8; i++) {
        const d = ALL[i], slider = (i < 4 ? B : R) | bit;
        let s = sq + d;
        if (!(s & 0x88) && b[s] === (K | bit)) return true;
        while (!(s & 0x88)) {
          const p = b[s];
          if (p) {
            if (p === slider || p === (Q | bit)) return true;
            break;
          }
          s += d;
        }
      }
      return false;
    }

    inCheck() { return this.attacked(this.kings[this.turn], this.turn ^ 1); }

    // Squares attacked by the piece standing on `sq` (own pieces included: that is protection).
    attacksFrom(sq) {
      const p = this.board[sq], type = p & 7, out = [];
      if (type === P) {
        const f = p & 8 ? -16 : 16;
        for (const s of [sq + f + 1, sq + f - 1]) if (!(s & 0x88)) out.push(s);
      } else if (type === N || type === K) {
        for (const d of type === N ? KNIGHT : ALL) if (!((sq + d) & 0x88)) out.push(sq + d);
      } else if (type) {
        for (const d of type === B ? DIAG : type === R ? LINE : ALL) {
          let s = sq + d;
          while (!(s & 0x88)) {
            out.push(s);
            if (this.board[s]) break;
            s += d;
          }
        }
      }
      return out;
    }

    // ---------- Move generation ----------

    pseudo(capturesOnly) {
      const out = [], b = this.board, us = this.turn;
      const add = (from, to, flag, promo) => out.push({
        from, to, piece: b[from], captured: flag === FLAG.EP ? (P | (us ? 0 : 8)) : b[to], promo: promo || 0, flag,
      });
      const pawn = (from, to, flag) => {
        const r = to >> 4;
        if (r === 0 || r === 7) for (const pr of [Q, R, B, N]) add(from, to, flag, pr);
        else add(from, to, flag);
      };
      for (let sq = 0; sq < 120; sq++) {
        if (sq & 0x88) { sq += 7; continue; }
        const p = b[sq];
        if (!p || colorOf(p) !== us) continue;
        const type = p & 7;
        if (type === P) {
          const f = us ? -16 : 16;
          if (!b[sq + f] && (!capturesOnly || (sq + f) >> 4 === (us ? 0 : 7))) {
            pawn(sq, sq + f, FLAG.NORMAL);
            if (!capturesOnly && sq >> 4 === (us ? 6 : 1) && !b[sq + 2 * f]) add(sq, sq + 2 * f, FLAG.DOUBLE);
          }
          for (const to of [sq + f + 1, sq + f - 1]) {
            if (to & 0x88) continue;
            if (b[to] && colorOf(b[to]) !== us) pawn(sq, to, FLAG.NORMAL);
            else if (to === this.ep) add(sq, to, FLAG.EP);
          }
          continue;
        }
        for (const to of this.attacksFrom(sq)) {
          if (b[to] ? colorOf(b[to]) !== us : !capturesOnly) add(sq, to, FLAG.NORMAL);
        }
        if (type === K && !capturesOnly) {
          if (this.castleProblem('k') === null) add(sq, sq + 2, FLAG.CASTLE_K);
          if (this.castleProblem('q') === null) add(sq, sq - 2, FLAG.CASTLE_Q);
        }
      }
      return out;
    }

    // Why the side to move cannot castle now:
    // null (it can) | 'noRights' | 'blocked' | 'inCheck' | 'through' | 'into'
    castleProblem(wing) {
      const us = this.turn, home = us ? 116 : 4, short = wing === 'k';
      if (!(this.castling & ((short ? 1 : 2) << (us ? 2 : 0)))) return 'noRights';
      const between = short ? [home + 1, home + 2] : [home - 1, home - 2, home - 3];
      if (between.some((s) => this.board[s])) return 'blocked';
      if (this.attacked(home, us ^ 1)) return 'inCheck';
      if (this.attacked(between[0], us ^ 1)) return 'through';
      if (this.attacked(between[1], us ^ 1)) return 'into';
      return null;
    }

    legal(capturesOnly) {
      return this.pseudo(capturesOnly).filter((m) => {
        this.make(m);
        const ok = !this.attacked(this.kings[this.turn ^ 1], this.turn);
        this.unmake();
        return ok;
      });
    }

    hasLegal() {
      for (const m of this.pseudo()) {
        this.make(m);
        const ok = !this.attacked(this.kings[this.turn ^ 1], this.turn);
        this.unmake();
        if (ok) return true;
      }
      return false;
    }

    // ---------- Low-level make / unmake (search uses these; they do not touch repetition keys) ----------

    make(m) {
      const b = this.board, us = this.turn;
      this.stack.push({ m, castling: this.castling, ep: this.ep, half: this.half });
      b[m.from] = 0;
      b[m.to] = m.promo ? m.promo | (us ? 8 : 0) : m.piece;
      if (m.flag === FLAG.EP) b[m.to + (us ? 16 : -16)] = 0;
      else if (m.flag === FLAG.CASTLE_K) { b[m.to - 1] = b[m.to + 1]; b[m.to + 1] = 0; }
      else if (m.flag === FLAG.CASTLE_Q) { b[m.to + 1] = b[m.to - 2]; b[m.to - 2] = 0; }
      if ((m.piece & 7) === K) this.kings[us] = m.to;
      this.castling &= ~((RIGHTS_LOST[m.from] || 0) | (RIGHTS_LOST[m.to] || 0));
      this.ep = m.flag === FLAG.DOUBLE ? (m.from + m.to) / 2 : -1;
      this.half = m.captured || (m.piece & 7) === P ? 0 : this.half + 1;
      if (us) this.full++;
      this.turn = us ^ 1;
    }

    unmake() {
      const { m, castling, ep, half } = this.stack.pop();
      const b = this.board, us = this.turn ^ 1;
      this.turn = us;
      if (us) this.full--;
      this.castling = castling; this.ep = ep; this.half = half;
      b[m.from] = m.piece;
      b[m.to] = m.flag === FLAG.EP ? 0 : m.captured;
      if (m.flag === FLAG.EP) b[m.to + (us ? 16 : -16)] = m.captured;
      else if (m.flag === FLAG.CASTLE_K) { b[m.to + 1] = b[m.to - 1]; b[m.to - 1] = 0; }
      else if (m.flag === FLAG.CASTLE_Q) { b[m.to - 2] = b[m.to + 1]; b[m.to + 1] = 0; }
      if ((m.piece & 7) === K) this.kings[us] = m.from;
    }

    // ---------- Public play API ----------

    find(uci) { return this.legal().find((m) => toUci(m) === uci) || null; }

    moves() { return this.legal().map(toUci); }

    // Plays a legal move and returns its description, or null when the move is illegal.
    play(uci) {
      const m = this.find(uci);
      if (!m) return null;
      const info = { uci, text: this.notation(m), captured: !!m.captured, castle: m.flag >= FLAG.CASTLE_K };
      this.make(m);
      this.keys.push(this.key());
      this.played.push(info);
      return info;
    }

    undo() {
      if (!this.played.length) return null;
      this.unmake();
      this.keys.pop();
      return this.played.pop();
    }

    // True when the piece moves that way but the own king would be left in check.
    exposesKing(from, to) {
      const f = sqIndex(from), t = sqIndex(to);
      const same = (m) => m.from === f && m.to === t;
      return this.pseudo().some(same) && !this.legal().some(same);
    }

    needsPromotion(from, to) {
      const f = sqIndex(from), t = sqIndex(to);
      return this.legal().some((m) => m.from === f && m.to === t && m.promo);
    }

    // [{square, color, type}] for drawing.
    pieces() {
      const out = [];
      for (let s = 0; s < 120; s++) {
        if (!(s & 0x88) && this.board[s]) {
          out.push({ square: sqName(s), color: this.board[s] & 8 ? 'b' : 'w', type: LETTERS[this.board[s] & 7] });
        }
      }
      return out;
    }

    pieceAt(name) {
      const p = this.board[sqIndex(name)];
      return p ? { color: p & 8 ? 'b' : 'w', type: LETTERS[p & 7] } : null;
    }

    // Ukrainian short notation: Кр Ф Т С К, castling 0-0 / 0-0-0.
    notation(m) {
      const NAMES = ['', '', 'К', 'С', 'Т', 'Ф', 'Кр'];
      let s;
      if (m.flag === FLAG.CASTLE_K) s = '0-0';
      else if (m.flag === FLAG.CASTLE_Q) s = '0-0-0';
      else {
        const type = m.piece & 7;
        s = NAMES[type];
        if (type === P) {
          if (m.captured) s += 'abcdefgh'[m.from & 7];
        } else {
          const twins = this.legal().filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from);
          if (twins.length) {
            const n = sqName(m.from);
            if (!twins.some((o) => (o.from & 7) === (m.from & 7))) s += n[0];
            else if (!twins.some((o) => o.from >> 4 === m.from >> 4)) s += n[1];
            else s += n;
          }
        }
        s += (m.captured ? '×' : '') + sqName(m.to) + (m.promo ? '=' + NAMES[m.promo] : '');
      }
      this.make(m);
      if (this.inCheck()) s += this.hasLegal() ? '+' : '#';
      this.unmake();
      return s;
    }

    // ---------- End of game ----------

    insufficientMaterial() {
      let minors = 0, knights = 0;
      const bishopColors = new Set();
      for (let s = 0; s < 120; s++) {
        if (s & 0x88 || !this.board[s]) continue;
        const type = this.board[s] & 7;
        if (type === K) continue;
        if (type !== N && type !== B) return false;
        minors++;
        if (type === N) knights++;
        else bishopColors.add(((s >> 4) + s) & 1);
      }
      return minors <= 1 || (knights === 0 && bishopColors.size === 1);
    }

    repetitions() {
      const last = this.keys[this.keys.length - 1];
      return this.keys.filter((k) => k === last).length;
    }

    // { over, reason: null|'mate'|'stalemate'|'material'|'repetition'|'fifty', winner: null|'w'|'b', check }
    status() {
      const check = this.inCheck();
      const end = (reason, winner) => ({ over: true, reason, winner: winner || null, check });
      if (!this.hasLegal()) return check ? end('mate', this.turn ? 'w' : 'b') : end('stalemate');
      if (this.insufficientMaterial()) return end('material');
      if (this.repetitions() >= 3) return end('repetition');
      if (this.half >= 100) return end('fifty');
      return { over: false, reason: null, winner: null, check };
    }

    perft(depth) {
      if (!depth) return 1;
      const moves = this.legal();
      if (depth === 1) return moves.length;
      let n = 0;
      for (const m of moves) { this.make(m); n += this.perft(depth - 1); this.unmake(); }
      return n;
    }
  }

  // Returns null for a well-formed, consistent FEN or a short reason.
  function validateFen(fen) {
    const parts = String(fen).trim().split(/\s+/);
    if (parts.length < 4) return 'fields';
    const rows = parts[0].split('/');
    if (rows.length !== 8) return 'rows';
    const grid = [];
    for (const row of rows) {
      let line = '';
      for (const ch of row) {
        if (/[1-8]/.test(ch)) line += '.'.repeat(+ch);
        else if (/[pnbrqkPNBRQK]/.test(ch)) line += ch;
        else return 'piece';
      }
      if (line.length !== 8) return 'row length';
      grid.unshift(line);
    }
    const at = (name) => grid[+name[1] - 1]['abcdefgh'.indexOf(name[0])];
    const all = grid.join('');
    if (all.split('K').length !== 2 || all.split('k').length !== 2) return 'kings';
    if (/[pP]/.test(grid[0] + grid[7])) return 'pawn on last rank';
    if (!/^[wb]$/.test(parts[1])) return 'turn';
    if (!/^(-|K?Q?k?q?)$/.test(parts[2])) return 'castling';
    const need = { K: ['e1K', 'h1R'], Q: ['e1K', 'a1R'], k: ['e8k', 'h8r'], q: ['e8k', 'a8r'] };
    for (const c of parts[2]) {
      if (c !== '-' && need[c].some((n) => at(n) !== n[2])) return 'castling rights without king or rook at home';
    }
    if (parts[3] !== '-') {
      const white = parts[1] === 'w';
      if (!(white ? /^[a-h]6$/ : /^[a-h]3$/).test(parts[3])) return 'en passant square';
      if (at(parts[3][0] + (white ? 5 : 4)) !== (white ? 'p' : 'P')) return 'en passant pawn';
    }
    return null;
  }

  return { Game, START_FEN, FLAG, P, N, B, R, Q, K, LETTERS, sqName, sqIndex, colorOf, toUci, validateFen };
});
