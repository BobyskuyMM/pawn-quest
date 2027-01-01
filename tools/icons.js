// Draws icons/*.png from the white pawn of js/art.js. Run it again when the drawing changes: node tools/icons.js
// Needs Google Chrome and sips (macOS). CHROME=path/to/chrome names another browser.
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
global.window = {};
require('../js/art.js');
const pawn = window.ChessArt.piece('w', 'p');

// The pawn on a hill under a star. All that matters is inside the middle 80%: Android may cut the rest off.
const star = 'M12 2.500l2.900 6.100 6.600.900-4.800 4.600 1.200 6.700L12 17.600l-5.900 3.200 1.200-6.700L2.500 9.500l6.600-.900z';
const html = (radius) => `<!DOCTYPE html><style>
  html, body { margin: 0; background: transparent; }
  .tile { position: relative; width: 512px; height: 512px; overflow: hidden; border-radius: ${radius}px; background: #17324d; }
  .hill { position: absolute; left: -90px; top: 330px; width: 692px; height: 400px; border-radius: 50%; background: #d3eabb; }
  .pc { position: absolute; left: 96px; top: 92px; width: 320px; height: 320px; }
  .pc-body { fill: #fffdf5; stroke: #1c2b38; stroke-width: 1.7; stroke-linejoin: round; }
  .star { position: absolute; left: 330px; top: 84px; width: 92px; height: 92px; fill: #ffbf2e; }
</style><div class="tile"><div class="hill"></div>${pawn}<svg class="star" viewBox="0 0 24 24"><path d="${star}"/></svg></div>`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
function draw(name, radius) {
  const page = path.join(tmp, name + '.html'), out = path.join(tmp, name + '.png');
  fs.writeFileSync(page, html(radius));
  execFileSync(CHROME, ['--headless=new', `--user-data-dir=${path.join(tmp, 'profile')}`, '--no-first-run', '--hide-scrollbars', '--force-device-scale-factor=1',
    '--default-background-color=00000000', '--window-size=512,512', `--screenshot=${out}`, 'file://' + page], { stdio: 'ignore' });
  return out;
}
const save = (from, size, name) => execFileSync('sips', ['-z', size, size, from, '--out', path.join(ROOT, 'icons', name)], { stdio: 'ignore' });

fs.mkdirSync(path.join(ROOT, 'icons'), { recursive: true });
const round = draw('round', 112), full = draw('full', 0);
save(round, '32', 'icon-32.png');
save(round, '192', 'icon-192.png');
save(round, '512', 'icon-512.png');
save(full, '512', 'maskable-512.png');
save(full, '180', 'apple-touch-icon.png'); // iOS rounds the corners itself
fs.rmSync(tmp, { recursive: true, force: true });
