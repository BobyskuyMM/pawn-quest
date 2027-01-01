// Saved progress: stars per map node, unlocking, and the bot game in progress. No DOM.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessProgress = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The key keeps the game's first working name: changing it would lose saved progress.
  const KEY = 'chess-trail-v1';
  // map: 2 = today's map order, 1 = this save keeps the order of the prototype
  const empty = () => ({ stars: {}, game: null, free: null, name: null, map: 2 });

  // The prototype had the openings (summit) before the mates (tower).
  function oldOrder(nodes) {
    const rest = nodes.filter((n) => n.region !== 'tower');
    const at = rest.map((n) => n.region).lastIndexOf('summit') + 1;
    return [...rest.slice(0, at), ...nodes.filter((n) => n.region === 'tower'), ...rest.slice(at)];
  }

  // Which order a save needs. Prototype saves have no `map`. In the new order a child who was let into the openings
  // would lose them or see an empty tower behind, so that save keeps the old order until the tower is done; then both
  // orders are the same for it. Tower stars without the dragon are possible only in the new order.
  function mapOf(map, stars) {
    if (map === 2) return 2;
    return stars.owl && !stars.rookmate && (stars.dragon || !stars.ladder) ? 1 : 2;
  }

  // Player's name as shown on screen: one line, at most 20 characters.
  const cleanName = (text) => Array.from(String(text).replace(/\s+/g, ' ').trim()).slice(0, 20).join('').trim();

  // `storage` is localStorage or null; when it is blocked or full, progress lives until the page closes.
  // `nodes`: the map in unlock order. `extra`: lessons outside the map, always open.
  class Progress {
    constructor(nodes, storage, extra = []) {
      this.orders = { 1: oldOrder(nodes), 2: nodes };
      this.extra = extra;
      this.storage = storage;
      this.data = empty();
      try {
        const saved = JSON.parse(storage.getItem(KEY));
        if (saved && typeof saved.stars === 'object' && saved.stars) {
          for (const n of [...nodes, ...extra]) {
            const s = saved.stars[n.id];
            if (s >= 1 && s <= 3) this.data.stars[n.id] = Math.floor(s);
          }
          this.data.map = mapOf(saved.map, this.data.stars);
          if (typeof saved.name === 'string') this.data.name = cleanName(saved.name);
          for (const slot of ['game', 'free']) {
            const g = saved[slot];
            if (g && Array.isArray(g.moves) && ['w', 'b'].includes(g.side)) this.data[slot] = g;
          }
        }
      } catch (e) { /* no storage or damaged data: start fresh */ }
    }

    // The map in the order of this save.
    get nodes() { return this.orders[this.data.map]; }

    // False when the browser did not store it and progress is only in memory.
    save() {
      try { this.storage.setItem(KEY, JSON.stringify(this.data)); return true; } catch (e) { return false; }
    }

    stars(id) { return this.data.stars[id] || 0; }

    unlocked(id) {
      if (this.extra.some((n) => n.id === id)) return true;
      const i = this.nodes.findIndex((n) => n.id === id);
      return i === 0 || (i > 0 && (this.stars(id) > 0 || this.stars(this.nodes[i - 1].id) > 0));
    }

    // The first node without stars, or null when the whole map is done.
    current() { return this.nodes.find((n) => !this.stars(n.id)) || null; }

    next(id) {
      const list = this.extra.some((n) => n.id === id) ? this.extra : this.nodes;
      return list[list.findIndex((n) => n.id === id) + 1] || null;
    }

    // Keeps the best result.
    complete(id, stars) {
      if (stars > this.stars(id)) { this.data.stars[id] = stars; this.save(); }
    }

    // Stars on the map; `extra` lessons are counted only in everything().
    total() { return this.nodes.reduce((sum, n) => sum + this.stars(n.id), 0); }

    everything() { return this.extra.reduce((sum, n) => sum + this.stars(n.id), this.total()); }

    // slot: 'game' for a bot on the map, 'free' for the free game (also remembers its settings)
    setGame(game, slot = 'game') { this.data[slot] = game; this.save(); }

    // name: null = not asked yet, '' = the child skipped the question
    setName(text) { this.data.name = cleanName(text); this.save(); }

    reset() { this.data = empty(); this.save(); }

    // data: what ChessTransfer.decode returned. Returns the result of save().
    replace(data) { this.data = data; return this.save(); }

    // Nothing here would be missed if it were replaced.
    isEmpty() {
      const { game, free, name } = this.data;
      return !this.everything() && !name && ![game, free].some((g) => g && g.moves.length);
    }
  }

  return { Progress, KEY, cleanName, mapOf };
});
