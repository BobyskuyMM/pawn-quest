// The question for adults in front of the reset button. No DOM.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ChessGate = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 13..19 times 13..19: outside the times table that children of 7-9 learn by heart.
  const factor = (random) => 13 + Math.floor(random() * 7);
  const question = (random = Math.random) => ({ a: factor(random), b: factor(random) });

  // `text` is what was typed: digits only, spaces around them are fine.
  const passes = ({ a, b }, text) => /^\d+$/.test(text.trim()) && Number(text) === a * b;

  return { question, passes };
});
