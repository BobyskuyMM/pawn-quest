// The version players see. index.html repeats it as `?v=` on every script and style, so that a browser is unlikely to
// mix cached files of two releases. Bump both for every release; test/release.test.js fails when the two differ.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessVersion = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  return '1.0.2';
});
