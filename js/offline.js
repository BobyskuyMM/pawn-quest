// Registers the service worker (sw.js), which keeps the game on the device, and switches to a new release.
// A new release is downloaded in the background and waits. It takes over on the map, where a reload loses nothing:
// never in the middle of a lesson or a game.
(function (root) {
  'use strict';
  const HOUR = 3600000;
  const here = root.location;
  // From file:// there are no service workers, and none are needed: all files are on the device already.
  const allowed = here.protocol === 'https:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(here.hostname);
  let workers = null;
  try { workers = (allowed && root.navigator.serviceWorker) || null; } catch (e) { /* blocked: the game just needs internet */ }

  let registration = null;
  let asked = false; // this page told the new release to take over
  let outdated = false; // another tab did: this page still runs the old program
  let checked = Date.now();

  // The map calls it every time it is shown.
  function onMap() {
    if (!registration) return;
    if (outdated) here.reload();
    else if (registration.waiting) {
      asked = true;
      registration.waiting.postMessage('activate');
    } else if (Date.now() - checked > HOUR) { // an installed game may stay open for weeks
      checked = Date.now();
      registration.update().catch(() => {});
    }
  }

  if (workers) {
    let controlled = !!workers.controller;
    workers.addEventListener('controllerchange', () => {
      if (asked) here.reload();
      else if (controlled) outdated = true;
      controlled = true; // the first one comes after the first visit: the same release, nothing to reload
    });
    root.addEventListener('load', () => {
      workers.register('sw.js').then((r) => {
        registration = r;
        if (root.document.querySelector('.map') && !root.document.querySelector('.veil')) onMap();
        return workers.ready;
      }).then((r) => r.active.postMessage('audio')).catch(() => { /* no offline mode this time */ });
    });
  }

  root.ChessOffline = { onMap };
})(window);
