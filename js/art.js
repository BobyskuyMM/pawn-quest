// Own SVG drawings: chess pieces, bot portraits, icons. Strings only, no DOM.
(function (root) {
  'use strict';

  const BASE = '<path d="M9.5 40.5h26v-2.6c0-1.9-1.5-3.4-3.4-3.4H12.9c-1.9 0-3.4 1.5-3.4 3.4z"/>';
  // `body` is filled and outlined; `line` holds details drawn with the outline colour only.
  const SHAPES = {
    p: { body: '<path d="M17.4 20.5h10.2c-.6 5.2 3.2 8 4.6 14H12.8c1.4-6 5.2-8.8 4.6-14z"/><circle cx="22.5" cy="14" r="6.6"/>' },
    r: { body: '<path d="M14.6 20h15.8l1.8 14.5H12.8z"/><path d="M11 7.5h5.6v4h3.2v-4h5.4v4h3.2v-4H34v9.3L30.4 21H14.6L11 16.8z"/>', line: '<path d="M14.8 21h15.4"/>' },
    n: { body: '<path d="M13.2 34.5c-.5-6.300 6.400-8.200 7.300-14-2.300 1.700-5 1.900-6.700 3.900-1.500 1.800-4.900 1.200-5.300-1.400-.5-3 3.400-5.500 4.600-9.100.8-2.500 2.200-4.200 4.300-5.200L18.200 4l4.300 3.900C31 9.300 35.200 18 32.800 34.500z"/>', line: '<path d="M27 13.500c2.600 4 3.300 8.500 2.700 14"/><circle class="dot" cx="17.900" cy="14" r="1.500"/><circle class="dot" cx="11.300" cy="22" r=".9"/>' },
    b: { body: '<path d="M16.500 27h12l2.500 7.500H14z"/><path d="M22.500 9.500c5.300 4.200 8.200 8 8.200 12.300 0 2.600-1.200 4.400-3 5.700H17.300c-1.800-1.300-3-3.100-3-5.700 0-4.300 2.900-8.100 8.200-12.300z"/><circle cx="22.500" cy="7.300" r="2.700"/>', line: '<path d="M26 14.200l-4.500 6.300M16.500 27.500h12"/>' },
    q: { body: '<path d="M8.500 14.500l5.300 7 2.900-11 5.800 10 5.800-10 2.900 11 5.300-7-4.300 20H12.800z"/><circle cx="8" cy="12.500" r="2.500"/><circle cx="16.500" cy="8" r="2.500"/><circle cx="28.500" cy="8" r="2.500"/><circle cx="37" cy="12.500" r="2.500"/>', line: '<path d="M12.200 28.800h20.600"/>' },
    k: { body: '<path d="M20.700 3h3.600v3h3v3.500h-3V14h-3.600V9.500h-3V6h3z"/><path d="M22.500 17c2.200-4.600 12.500-4.600 12.500 3.200 0 5.800-4.600 8.300-5.200 14.300H15.200c-.6-6-5.200-8.500-5.200-14.300 0-7.800 10.300-7.800 12.500-3.200z"/>', line: '<path d="M22.500 17v12M14.800 29.500h15.400"/>' },
  };
  const NAMES = { p: 'пішак', n: 'кінь', b: 'слон', r: 'тура', q: 'ферзь', k: 'король' };

  const piece = (color, type) => {
    const s = SHAPES[type];
    return `<svg class="pc pc-${color}" viewBox="2.5 1.500 40 40" aria-hidden="true"><g class="pc-body">${s.body}${BASE}</g><g class="pc-line">${s.line || ''}</g></svg>`;
  };

  const face = (bg, inner) => `<svg class="face" viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="32" fill="${bg}"/>${inner}</svg>`;
  const eyes = (x1, x2, y, r) => [x1, x2].map((x) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x}" cy="${y + r * 0.15}" r="${r * 0.55}" fill="#20303a"/>`).join('');
  const PORTRAITS = {
    snail: face('#cfe8b4', `<path d="M10 50c0-6 6-7 12-7h26c4 0 6 3 6 7z" fill="#e9b872"/><path d="M42 48V26M50 46V27" stroke="#e9b872" stroke-width="4" stroke-linecap="round"/><path d="M40 48V32c0-3 12-3 12 0v16z" fill="#e9b872"/>${eyes(42, 51, 24, 4.500)}<circle cx="25" cy="32" r="15" fill="#b5673c"/><path d="M25 32c0-4 6-3 6 1 0 6-11 6-12-1-1-8 11-11 16-4" fill="none" stroke="#f3d3ab" stroke-width="3" stroke-linecap="round"/><path d="M45 38q3 2.500 5 0" fill="none" stroke="#20303a" stroke-width="2" stroke-linecap="round"/>`),
    fox: face('#bfe0ee', `<path d="M10 12l14 8h16l14-8-3 24-19 19L13 36z" fill="#e8792b"/><path d="M13 36c8-3 15 2 19 9 4-7 11-12 19-9L32 55z" fill="#fff4e6"/><path d="M14 17l7 5-6 5zM50 17l-7 5 6 5z" fill="#6b3517"/>${eyes(24, 40, 32, 4)}<ellipse cx="32" cy="50" rx="4" ry="3" fill="#20303a"/>`),
    owl: face('#d9d0f2', `<path d="M14 14l9 5h18l9-5v24c0 12-8 18-18 18s-18-6-18-18z" fill="#7a5fb0"/><path d="M22 46c4-4 16-4 20 0-2 7-18 7-20 0z" fill="#cbbdf0"/>${eyes(24, 40, 30, 8)}<path d="M32 33l4 6-4 5-4-5z" fill="#f2a93b"/>`),
    griffin: face('#fff0b8', `<path d="M12 10l12 9h16l12-9-2 22c0 14-8 23-18 23s-18-9-18-23z" fill="#c98a2b"/><path d="M18 30c0-9 28-9 28 0 0 13-6 21-14 21s-14-8-14-21z" fill="#fff8e6"/>${eyes(24, 40, 30, 5.500)}<path d="M26 37c3-3 9-3 12 0 0 6-3 8-6 13-1-4-6-7-6-13z" fill="#e8792b"/><path d="M27 41q5 2 10 0" fill="none" stroke="#7a3b10" stroke-width="1.500"/>`),
    dragon: face('#ffd9c9', `<path d="M16 8l8 12h16l8-12 2 22-6 24H20l-6-24z" fill="#1f8a70"/><path d="M28 20l4-9 4 9z" fill="#f2a93b"/><path d="M19 42c0-6 26-6 26 0v6c0 8-26 8-26 0z" fill="#63c0a0"/><circle cx="27" cy="43" r="2" fill="#14513f"/><circle cx="37" cy="43" r="2" fill="#14513f"/><path d="M25 49q7 4 14 0" fill="none" stroke="#14513f" stroke-width="2" stroke-linecap="round"/>${eyes(24, 40, 29, 5)}`),
  };

  const icon = (d) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICONS = {
    back: icon('<path d="M15 5l-7 7 7 7"/>'),
    next: icon('<path d="M9 5l7 7-7 7"/>'),
    hint: icon('<path d="M9 18h6M10 21h4M8.500 14.500a6 6 0 1 1 7 0c-.6.600-1 1.300-1 2h-5c0-.700-.4-1.400-1-2z"/>'),
    undo: icon('<path d="M8 5L4 9l4 4M4 9h10a5 5 0 0 1 0 10H9"/>'),
    again: icon('<path d="M19 12a7 7 0 1 1-2-5M19 3v5h-5"/>'),
    music: icon('<path d="M9 17.500V5.500l10-2v12M9 9l10-2"/><circle cx="6.500" cy="17.500" r="2.500"/><circle cx="16.500" cy="15.500" r="2.500"/>'),
    effects: icon('<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4.500 4.500 0 0 1 0 6M18 6.500a8 8 0 0 1 0 11"/>'),
    off: icon('<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM16 9.500l5 5M21 9.500l-5 5"/>'),
    read: icon('<path d="M4 5h16v11h-8l-4 4v-4H4z"/><path d="M10.500 8v5l4-2.500z"/>'),
    stop: icon('<rect x="6.500" y="6.500" width="11" height="11" rx="1.500"/>'),
    first: icon('<path d="M18 5l-7 7 7 7M7 5v14"/>'),
    last: icon('<path d="M6 5l7 7-7 7M17 5v14"/>'),
    lock: icon('<path d="M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3"/>'),
  };
  const star = (on) => `<svg class="star${on ? ' on' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.500l2.900 6.100 6.600.900-4.800 4.600 1.200 6.700L12 17.600l-5.900 3.200 1.200-6.700L2.500 9.500l6.600-.900z"/></svg>`;
  const stars = (n) => `<span class="stars" role="img" aria-label="Зірок: ${n} з 3">${[1, 2, 3].map((i) => star(i <= n)).join('')}</span>`;

  root.ChessArt = { piece, NAMES, PORTRAITS, ICONS, star, stars };
})(window);
