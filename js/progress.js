// Saved progress: stars per map node, unlocking, and the bot game in progress. No DOM.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessProgress = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The key keeps the game's first working name: changing it would lose saved progress.
  const KEY = 'chess-trail-v1';
  const empty = () => ({ stars: {}, game: null, free: null, name: null });

  // Player's name as shown on screen: one line, at most 20 characters.
  const cleanName = (text) => Array.from(String(text).replace(/\s+/g, ' ').trim()).slice(0, 20).join('').trim();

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
          if (typeof saved.name === 'string') this.data.name = cleanName(saved.name);
          for (const slot of ['game', 'free']) {
            const g = saved[slot];
            if (g && Array.isArray(g.moves) && ['w', 'b'].includes(g.side)) this.data[slot] = g;
          }
        }
      } catch (e) { /* no storage or damaged data: start fresh */ }
    }

    // False when the browser did not store it and progress is only in memory.
    save() {
      try { this.storage.setItem(KEY, JSON.stringify(this.data)); return true; } catch (e) { return false; }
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
      return !this.total() && !name && ![game, free].some((g) => g && g.moves.length);
    }
  }

  return { Progress, KEY, cleanName };
});
