// Progress as a text code, for a saved file or for copying to another device. No DOM.
// Format 1: PAWNQUEST1.<base64 of JSON {stars, game, free, name, map}>.<checksum, 8 hex digits>
// A code comes from outside, so decode() checks everything and returns a fresh object made only of known fields.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./rules.js'), require('./content.js'), require('./progress.js'));
  else root.ChessTransfer = factory(root.ChessRules, root.ChessContent, root.ChessProgress);
})(typeof self !== 'undefined' ? self : this, function (Rules, Content, Progress) {
  'use strict';
  const { Game } = Rules;
  const { NODES, BASIC_NODES, BOTS } = Content;
  const { cleanName, mapOf } = Progress;

  const VERSION = 1; // raise it when older versions of the game would misread the code
  const MAX = 100000; // characters; a long game takes about 1000
  const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

  // FNV-1a. Catches a code that was cut or mistyped; it is no protection from forgery.
  function checksum(text) {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
  }

  // A saved game that can be continued, without extra fields; null when it is anything else.
  function cleanGame(g) {
    if (!isObject(g) || typeof g.bot !== 'string' || !has(BOTS, g.bot) || !['w', 'b'].includes(g.side) || !Array.isArray(g.moves)) return null;
    const replay = new Game();
    if (!g.moves.every((m) => typeof m === 'string' && replay.play(m)) || replay.status().over) return null;
    return { bot: g.bot, side: g.side, coach: g.coach !== false, moves: g.moves.slice() };
  }

  // A game that cannot be continued would make the whole code invalid: only its settings are kept.
  const exportGame = (g) => g && (cleanGame(g) || cleanGame(Object.assign({}, g, { moves: [] })));

  // data: Progress.data
  function encode(data) {
    const { stars, name, map } = data;
    const json = JSON.stringify({ stars, game: exportGame(data.game), free: exportGame(data.free), name, map });
    // btoa takes only Latin-1, so other letters become \uXXXX
    const body = btoa(json.replace(/[\u0080-\uffff]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')));
    return `PAWNQUEST${VERSION}.${body}.${checksum(body)}`;
  }

  // Returns {data} for Progress.replace, or {error}: 'empty', 'unknown' (not our code), 'damaged', 'newer'.
  function decode(text) {
    // Messengers and mail add line breaks and invisible characters; text around the code is ignored.
    const flat = text.length > MAX ? '' : text.replace(/[\s\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');
    if (!flat) return { error: text.length > MAX ? 'unknown' : 'empty' };
    const head = /PAWNQUEST(\d+)\./.exec(flat);
    if (!head) return { error: 'unknown' };
    if (Number(head[1]) > VERSION) return { error: 'newer' };
    const code = /PAWNQUEST1\.([A-Za-z0-9+/=]+)\.([0-9a-f]{8})/.exec(flat);
    if (!code || checksum(code[1]) !== code[2]) return { error: 'damaged' };
    let raw;
    try { raw = JSON.parse(atob(code[1])); } catch (e) { return { error: 'damaged' }; }
    return check(raw);
  }

  function check(raw) {
    const bad = { error: 'damaged' };
    if (!isObject(raw) || !isObject(raw.stars)) return bad;
    const data = { stars: {}, game: null, free: null, name: null, map: 2 };

    // Lessons and bots are only ever added, so an unknown one means a newer release of the game.
    for (const id of Object.keys(raw.stars)) {
      const s = raw.stars[id];
      if (![1, 2, 3].includes(s)) return bad;
      if (![...NODES, ...BASIC_NODES].some((n) => n.id === id)) return { error: 'newer' };
      data.stars[id] = s;
    }

    // Codes made before the map was reordered have no `map`.
    if (raw.map !== undefined && ![1, 2].includes(raw.map)) return Number.isInteger(raw.map) && raw.map > 2 ? { error: 'newer' } : bad;
    data.map = mapOf(raw.map, data.stars);

    if (raw.name !== null) {
      if (typeof raw.name !== 'string' || cleanName(raw.name) !== raw.name) return bad;
      data.name = raw.name;
    }

    for (const slot of ['game', 'free']) {
      const g = raw[slot];
      if (g === null) continue;
      if (isObject(g) && typeof g.bot === 'string' && !has(BOTS, g.bot)) return { error: 'newer' };
      data[slot] = cleanGame(g);
      if (!data[slot]) return bad;
    }
    return { data };
  }

  return { encode, decode, MAX };
});
