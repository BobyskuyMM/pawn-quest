// Saved progress: stars per map node, unlocking, and the bot game in progress. No DOM.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessProgress = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // The key keeps the game's first working name: changing it would lose saved progress.
  const KEY = 'chess-trail-v1';
  // tasks: how many tasks each finished lesson had when it was last played.
  // last: the map node finished last, except replays in a region already done.
  // opened: map nodes without stars that are already open, so that a lesson inserted before them does not lock them.
  // welcomed: false only until the first-run steps are done or skipped; saves without it are older than those steps.
  const empty = () => ({ stars: {}, tasks: {}, opened: [], last: null, game: null, free: null, name: null, welcomed: false });

  // Player's name as shown on screen: one line, at most 20 characters.
  const cleanName = (text) => Array.from(String(text).replace(/\s+/g, ' ').trim()).slice(0, 20).join('').trim();

  // `storage` is localStorage or null; when it is blocked or full, progress lives until the page closes.
  // `nodes`: the map in its recommended order, [{id, region, tasks?}]. Regions are independent of each other; inside a
  // region nodes open one after another. `extra`: lessons outside the map, always open.
  class Progress {
    constructor(nodes, storage, extra = []) {
      this.nodes = nodes;
      this.extra = extra;
      this.storage = storage;
      this.data = empty();
      let old = false;
      try {
        const saved = JSON.parse(storage.getItem(KEY));
        if (saved && typeof saved.stars === 'object' && saved.stars) {
          const tasks = saved.tasks || {};
          for (const n of [...nodes, ...extra]) {
            const s = saved.stars[n.id];
            if (s >= 1 && s <= 3) this.data.stars[n.id] = Math.floor(s);
            if (this.data.stars[n.id] && Number.isInteger(tasks[n.id]) && tasks[n.id] >= 1) this.data.tasks[n.id] = tasks[n.id];
          }
          old = !Array.isArray(saved.opened);
          if (!old) this.data.opened = nodes.map((n) => n.id).filter((id) => saved.opened.includes(id));
          if (nodes.some((n) => n.id === saved.last)) this.data.last = saved.last;
          this.data.welcomed = saved.welcomed !== false;
          if (typeof saved.name === 'string') this.data.name = cleanName(saved.name);
          for (const slot of ['game', 'free']) {
            const g = saved[slot];
            if (g && Array.isArray(g.moves) && ['w', 'b'].includes(g.side)) this.data[slot] = g;
          }
        }
      } catch (e) { /* no storage or damaged data: start fresh */ }
      this.settle();
      if (old) this.save(); // an old save: what is new or open is counted from today's map
    }

    // Fills in what older saves and codes do not have, and notes which nodes are open now.
    settle() {
      const { stars, tasks } = this.data;
      for (const n of [...this.nodes, ...this.extra]) if (n.tasks && stars[n.id] && !tasks[n.id]) tasks[n.id] = n.tasks;
      this.data.opened = this.nodes.filter((n) => !stars[n.id] && this.unlocked(n.id)).map((n) => n.id);
    }

    // False when the browser did not store it and progress is only in memory.
    save() {
      try { this.storage.setItem(KEY, JSON.stringify(this.data)); return true; } catch (e) { return false; }
    }

    stars(id) { return this.data.stars[id] || 0; }

    // All nodes of the region `id` belongs to, in order.
    siblings(id) {
      const all = [...this.nodes, ...this.extra], node = all.find((n) => n.id === id);
      return node ? all.filter((n) => n.region === node.region) : [];
    }

    // Open: the first of its region, or any node from the previous one to the end of the region is done. Looking at later
    // nodes too keeps a lesson open when it is inserted in a part the child has passed.
    unlocked(id) {
      if (this.extra.some((n) => n.id === id)) return true;
      const list = this.siblings(id), i = list.findIndex((n) => n.id === id);
      return i === 0 || (i > 0 && (this.data.opened.includes(id) || list.slice(i - 1).some((n) => this.stars(n.id) > 0)));
    }

    // The node to try next, or null when the whole map is done. Always an open one: the first without stars in its region.
    // The region is the one played last; when that is finished, the next unfinished one after it, then from the start.
    // Old saves do not know what was played last: there a region already begun goes first.
    current() {
      const todo = this.nodes.filter((n) => !this.stars(n.id));
      const at = this.nodes.findIndex((n) => n.id === this.data.last);
      if (at < 0) return todo.find((n) => this.siblings(n.id).some((x) => this.stars(x.id))) || todo[0] || null;
      const { region } = this.nodes[at];
      return todo.find((n) => n.region === region) || todo.find((n) => this.nodes.indexOf(n) > at) || todo[0] || null;
    }

    // The next node of the same region, or null at its end.
    next(id) {
      const list = this.siblings(id);
      return list[list.findIndex((n) => n.id === id) + 1] || null;
    }

    regionDone(id) { return this.siblings(id).every((n) => this.stars(n.id)); }

    // The lesson got more tasks since it was last played.
    hasNew(id) {
      const node = [...this.nodes, ...this.extra].find((n) => n.id === id);
      return !!node && this.stars(id) > 0 && node.tasks > this.data.tasks[id];
    }

    // Keeps the best result.
    complete(id, stars) {
      const node = [...this.nodes, ...this.extra].find((n) => n.id === id);
      // Playing again in a finished region does not lead away from the one in progress.
      if (this.nodes.includes(node) && !this.regionDone(id)) this.data.last = id;
      this.data.stars[id] = Math.max(stars, this.stars(id));
      if (node.tasks) this.data.tasks[id] = node.tasks;
      this.settle();
      this.save();
    }

    // Stars on the map; `extra` lessons are counted only in everything().
    total() { return this.nodes.reduce((sum, n) => sum + this.stars(n.id), 0); }

    everything() { return this.extra.reduce((sum, n) => sum + this.stars(n.id), this.total()); }

    // slot: 'game' for a bot on the map, 'free' for the free game (also remembers its settings)
    setGame(game, slot = 'game') { this.data[slot] = game; this.save(); }

    // name: null = not asked yet, '' = the child skipped the question
    setName(text) { this.data.name = cleanName(text); this.save(); }

    // The first-run steps are only for a player who has nothing here yet.
    isNew() { return !this.data.welcomed && this.isEmpty(); }
    welcome() { this.data.welcomed = true; this.save(); }

    reset() { this.replace(empty()); }

    // data: what ChessTransfer.decode returned. Returns the result of save().
    replace(data) { this.data = Object.assign({ welcomed: true }, data); this.settle(); return this.save(); }

    // Nothing here would be missed if it were replaced.
    isEmpty() {
      const { game, free, name } = this.data;
      return !this.everything() && !name && ![game, free].some((g) => g && g.moves.length);
    }
  }

  return { Progress, KEY, cleanName };
});
