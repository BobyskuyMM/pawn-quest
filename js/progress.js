// Saved progress: stars per map node, unlocking, and the bot game in progress. No DOM.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessProgress = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The key keeps the game's first working name: changing it would lose saved progress.
  const KEY = 'chess-trail-v1';
  const empty = () => ({ stars: {}, game: null });

  // `storage` is localStorage or null; when it is blocked or full, progress lives until the page closes.
  class Progress {
    constructor(nodes, storage) {
      this.nodes = nodes;
      this.storage = storage;
      this.data = empty();
      try {
        const saved = JSON.parse(storage.getItem(KEY));
        if (saved && typeof saved.stars === 'object' && saved.stars) {
          for (const n of nodes) {
            const s = saved.stars[n.id];
            if (s >= 1 && s <= 3) this.data.stars[n.id] = Math.floor(s);
          }
          if (saved.game && Array.isArray(saved.game.moves)) this.data.game = saved.game;
        }
      } catch (e) { /* no storage or damaged data: start fresh */ }
    }

    save() {
      try { this.storage.setItem(KEY, JSON.stringify(this.data)); } catch (e) { /* keep in memory */ }
    }

    stars(id) { return this.data.stars[id] || 0; }

    unlocked(id) {
      const i = this.nodes.findIndex((n) => n.id === id);
      return i === 0 || (i > 0 && (this.stars(id) > 0 || this.stars(this.nodes[i - 1].id) > 0));
    }

    // The first node without stars, or null when the whole map is done.
    current() { return this.nodes.find((n) => !this.stars(n.id)) || null; }

    next(id) { return this.nodes[this.nodes.findIndex((n) => n.id === id) + 1] || null; }

    // Keeps the best result.
    complete(id, stars) {
      if (stars > this.stars(id)) { this.data.stars[id] = stars; this.save(); }
    }

    total() { return Object.values(this.data.stars).reduce((a, b) => a + b, 0); }

    setGame(game) { this.data.game = game; this.save(); }

    reset() { this.data = empty(); this.save(); }
  }

  return { Progress, KEY };
});
