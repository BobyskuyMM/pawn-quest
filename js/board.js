// Board view: draws a position and turns taps, mouse drags and arrow keys into (from, to) pairs.
// It knows no rules; the owner says which targets are legal and what to do with a move.
(function (root) {
  'use strict';
  const { piece, NAMES } = root.ChessArt;
  const FILES = 'abcdefgh';

  class Board {
    // onMove(from, to): called for any target square, legal or not. targets(from) -> [squares]
    // onSelect(square or null), optional: a piece was picked or dropped
    constructor(host, { onMove, targets, onSelect }) {
      this.onMove = onMove;
      this.onSelect = onSelect || (() => {});
      this.targets = targets;
      this.side = null; // colour the child may move now, or null when locked
      this.selected = null;
      this.cursor = 'e2';
      this.map = new Map(); // square -> {el, code}
      host.innerHTML = '<div class="board"><div class="squares" role="grid" aria-label="Шахова дошка"></div><div class="pieces"></div><svg class="arrows" viewBox="0 0 8 8" aria-hidden="true"></svg></div>';
      this.el = host.firstChild;
      [this.squares, this.layer, this.svg] = this.el.children;
      this.flip(false);
      this.squares.addEventListener('click', (e) => {
        const sq = this.at(e);
        if (sq && !this.dragged) this.tap(sq);
        this.dragged = false;
      });
      this.squares.addEventListener('keydown', (e) => this.key(e));
      this.squares.addEventListener('pointerdown', (e) => this.dragStart(e));
    }

    at(e) {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      const cell = e.type === 'click' ? e.target.closest('.sq') : el && el.closest('.sq');
      return cell && this.squares.contains(cell) ? cell.dataset.sq : null;
    }

    flip(black) {
      this.black = black;
      let html = '';
      for (let row = 0; row < 8; row++) {
        html += '<div role="row" class="row">';
        for (let col = 0; col < 8; col++) {
          const f = black ? 7 - col : col, r = black ? row : 7 - row;
          const name = FILES[f] + (r + 1);
          html += `<button type="button" role="gridcell" tabindex="-1" class="sq ${(f + r) % 2 ? 'light' : 'dark'}" data-sq="${name}">`
            + (col === 0 ? `<i class="rank">${r + 1}</i>` : '') + (row === 7 ? `<i class="file">${FILES[f]}</i>` : '') + '</button>';
        }
        html += '</div>';
      }
      this.squares.innerHTML = html;
      this.cells = {};
      this.squares.querySelectorAll('.sq').forEach((c) => { this.cells[c.dataset.sq] = c; });
      this.cells[this.cursor].tabIndex = 0;
      for (const [sq, p] of this.map) this.place(p.el, sq);
    }

    xy(sq) {
      const f = FILES.indexOf(sq[0]), r = +sq[1] - 1;
      return this.black ? [7 - f, r] : [f, 7 - r];
    }

    place(el, sq) {
      const [x, y] = this.xy(sq);
      el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
    }

    // Draws the position; pieces that moved slide to the new square.
    show(game, { animate = true, last = null } = {}) {
      this.pieces = game.pieces();
      const want = new Map(this.pieces.map((p) => [p.square, p.color + p.type]));
      const free = [];
      for (const [sq, p] of this.map) if (want.get(sq) !== p.code) { free.push(p); this.map.delete(sq); }
      this.layer.classList.toggle('still', !animate);
      for (const [sq, code] of want) {
        if (this.map.has(sq)) continue;
        const i = free.findIndex((p) => p.code === code);
        let p = i >= 0 ? free.splice(i, 1)[0] : null;
        if (!p) {
          p = { code, el: document.createElement('div') };
          p.el.className = 'piece';
          p.el.innerHTML = piece(code[0], code[1]);
          this.layer.append(p.el);
        }
        this.place(p.el, sq);
        this.map.set(sq, p);
      }
      free.forEach((p) => p.el.remove());
      for (const [sq, c] of Object.entries(this.cells)) {
        const code = want.get(sq);
        c.setAttribute('aria-label', sq + (code ? `, ${code[0] === 'w' ? 'білі' : 'чорні'}: ${NAMES[code[1]]}` : ''));
      }
      const king = game.inCheck() ? this.pieces.find((p) => p.type === 'k' && p.color === game.side).square : null;
      this.mark('check', king ? [king] : []);
      this.mark('last', last ? [last.slice(0, 2), last.slice(2, 4)] : []);
      this.select(null);
    }

    mark(cls, squares) {
      for (const [sq, c] of Object.entries(this.cells)) c.classList.toggle(cls, squares.includes(sq));
    }

    arrows(list) {
      this.svg.innerHTML = (list || []).map((a) => {
        const [x1, y1] = this.xy(a.slice(0, 2)).map((v) => v + 0.5), [x2, y2] = this.xy(a.slice(2, 4)).map((v) => v + 0.5);
        const len = Math.hypot(x2 - x1, y2 - y1), ux = (x2 - x1) / len, uy = (y2 - y1) / len;
        const p = (d, w) => `${x1 + ux * d - uy * w},${y1 + uy * d + ux * w}`;
        const e = len - 0.12, h = e - 0.4;
        return `<polygon points="${[p(0.25, 0.08), p(h, 0.08), p(h, 0.24), p(e, 0), p(h, -0.24), p(h, -0.08), p(0.25, -0.08)].join(' ')}"/>`;
      }).join('');
    }

    unlock(side) { this.side = side; this.el.classList.toggle('active', !!side); if (!side) this.select(null); }

    own(sq) { return !!this.side && this.pieces.some((p) => p.square === sq && p.color === this.side); }

    select(sq) {
      this.selected = sq;
      this.mark('sel', sq ? [sq] : []);
      const to = sq ? this.targets(sq) : [];
      this.mark('to', to);
      this.mark('hit', to.filter((t) => this.pieces.some((p) => p.square === t)));
      this.onSelect(sq);
    }

    tap(sq) {
      if (!this.side) return;
      if (this.own(sq)) this.select(sq === this.selected ? null : sq);
      else if (this.selected) this.onMove(this.selected, sq);
    }

    key(e) {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
      if (e.key === 'Escape') this.select(null);
      if (!step) return;
      e.preventDefault();
      const s = this.black ? -1 : 1;
      const f = FILES.indexOf(this.cursor[0]) + step[0] * s, r = +this.cursor[1] + step[1] * s;
      if (f < 0 || f > 7 || r < 1 || r > 8) return;
      this.cells[this.cursor].tabIndex = -1;
      this.cursor = FILES[f] + r;
      this.cells[this.cursor].tabIndex = 0;
      this.cells[this.cursor].focus();
    }

    // Mouse only: on touch screens a tap is easier for small hands and does not fight with scrolling.
    dragStart(e) {
      this.dragged = false;
      const from = this.at(e);
      if (e.pointerType !== 'mouse' || e.button !== 0 || !from || !this.own(from)) return;
      const p = this.map.get(from), box = this.el.getBoundingClientRect(), size = box.width / 8;
      let moving = false;
      const move = (ev) => {
        if (!moving && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6) return;
        if (!moving) { moving = true; this.select(from); p.el.classList.add('drag'); }
        p.el.style.transform = `translate(${ev.clientX - box.left - size / 2}px, ${ev.clientY - box.top - size / 2}px)`;
      };
      const end = (ev) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        if (!moving) return;
        p.el.classList.remove('drag');
        this.dragged = true;
        setTimeout(() => { this.dragged = false; }, 0); // no click follows when released on another square
        const to = ev.type === 'pointerup' ? this.at(ev) : null;
        if (this.map.get(from) === p) this.place(p.el, from);
        if (to && to !== from && this.side) {
          if (this.own(to)) this.select(null);
          else this.onMove(from, to);
        }
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
    }
  }

  root.ChessBoard = Board;
})(window);
