// Service worker: keeps the whole game on the device, so that it also opens without internet. js/offline.js registers it
// (https and localhost only) and decides when a new release may take over.
//
// The program is cached in one piece when the worker is installed, and pages get it from there and never from the network,
// so files of two releases do not mix. The recordings are many and big: they are added later, on a message from the page,
// and an interrupted download goes on next time. Their names depend on their content, so all releases share one cache.
'use strict';

// Repeats js/version.js. It stands here because browsers look for a new release by comparing this very file:
// without a new number the players keep the old one. test/offline.test.js compares the two.
const VERSION = '1.0.2';

const PREFIX = 'pawn-quest-'; // other sites of the same owner share the cache storage of github.io
const PROGRAM = PREFIX + VERSION;
const AUDIO = PREFIX + 'audio';
const SCOPE = self.registration.scope;
const PAGE = new URL('./', SCOPE).href;
// The page and everything it loads, each with its SHA-256: the host may go on giving out files of the previous release for
// some minutes, under any query string. `node tools/hashes.js` writes the hashes, one file a line.
const FILES = {
  'index.html': '95cd798ce56a7dd561b67fd7964fcba405965a18bfa55636029ddad2ba086318',
  'css/style.css': '6a3586134f80c3f5bb7c70c8011775eb8b919d44b03fef200f7545e2d61e4fbd',
  'js/version.js': 'e1a9642b9202c7c1b235fdae661d42fb26ff350e8cb44b7f3453b8c5410b3417',
  'js/rules.js': 'f8d4f014dcebdd7ba555416ef6b4fa2a63ea7a430256867bd502705ebb196229',
  'js/bot.js': 'd13caf904cc151391cac80546a3224663c70a475e54ae91a8995c0e112726a74',
  'js/endgame.js': '427dd2dae8fa0e4b18cb3cc17fe9235a5659906aee80523aae42406a16c1dc2c',
  'js/tasks.js': '03e2c59c5824a3f2ec7391b89df824e56b1b194afbbdafeb3f67ad35a2765c74',
  'js/content.js': '6bb30668f6756f7dc4cbbe96949ed404bd2cba29d99d7de8ce1951545012cb81',
  'js/coach.js': 'e7b2dd8a96ac9a45a7782d266d907fe3f04ac315bc3598af23d4cd8024e205e4',
  'js/phrases.js': '0c4b6e9c399533f12be12ac56d6a09ca847f988cb1c7b169e83273a14807535a',
  'js/progress.js': 'e5db8578a18048c578bad3c91cd0cc7744d3a8c00c72f904e053ddb9109de93a',
  'js/transfer.js': 'df451eba2724a7e6d60bd847c432912ea693308f2c51136a6e588909d85f33c4',
  'js/gate.js': '611cd5d48e0ce2b3cec2754b2a2948fa132c0a7ae226d1c0f3e4de3883ecdfd2',
  'js/art.js': 'b034dfbdf8ff7687aa565d33105c94a6013b1e938a6a0b173d373fe771d886ea',
  'js/sound.js': '7a729a2231db83ff0992a7d5db2e1f2c2539313968797627007c67b520325021',
  'js/speech.js': 'd650c664658211928ddc74726b9fda33f5f31e10854713c753c5fc83d6f423bf',
  'js/voices.js': '9f13d23bb0cfd050e74e4ba7856133984b0589cd020bdb5101046b2c12f7e050',
  'js/board.js': '7a47201e772e3baf8c2e7e34c552d26fc3a054daa514c5b3a55f2e6c05c4081e',
  'js/offline.js': 'c0c2a8352fd2fb6fcb792c2fb280f4ce871f79f0c57fb8b9b6b7b317babba98e',
  'js/app.js': 'ffab01354211bd40197f627916f6eff11cf1ea8bd5f25fed6746baa310ff5ed8',
  'manifest.webmanifest': '7cc2f1f9196b6a0211f3261ddffe2b94d6f4a2f454c0a75db7d8812252b178f3',
  'icons/icon-32.png': '3cac459aca06dddd6d44ef5457a8f54e2c698a0ccb674181f96959587442c8f7',
  'icons/apple-touch-icon.png': '21e3b34dc3fb36c055afef30141aedc123211d8196a52d1608834a6587489af1',
  'icons/icon-192.png': 'd64efdadf009bac813ffb066b92be7486b1d80168d4e4c2132b4a0da9e3cd8a9',
  'icons/icon-512.png': '26bb00c75a7326b0e7f4a775f032950c51d50111b1e090b4ce628f4c8c2cff8e',
  'icons/maskable-512.png': '807f13e4e57038b4b05878d9937867d57e0c5483f07b8d922f5f23ed38920a34',
};
// The manifest names these without a version.
const PLAIN = /^icons\/(icon-192|icon-512|maskable-512)\.png$/;
const address = (file) => (file === 'index.html' ? PAGE : new URL(PLAIN.test(file) ? file : `${file}?v=${VERSION}`, SCOPE).href);

// ---------- Filling the caches ----------

async function sha256(answer) {
  const digest = await crypto.subtle.digest('SHA-256', await answer.clone().arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// All files or none: after a failure the browser tries again on a later visit.
async function saveProgram() {
  const answers = await Promise.all(Object.entries(FILES).map(async ([file, hash]) => {
    const url = address(file), answer = await fetch(new Request(url, { cache: 'reload' }));
    if (answer.status !== 200 || answer.redirected) throw new Error(`Not saved: ${url} ${answer.status}`);
    if (await sha256(answer) !== hash) throw new Error(`Not saved: ${url} is of another release`);
    return [url, answer];
  }));
  const cache = await caches.open(PROGRAM);
  await Promise.all(answers.map(([url, answer]) => cache.put(url, answer)));
}

// Adds the recordings that are missing and deletes those no text uses any more.
async function saveAudio() {
  const list = await find(PROGRAM, address('js/voices.js')); // the saved copy: its hash was checked
  if (!list) return;
  const files = (await list.text()).match(/[0-9a-f]+\.mp3(?=",?$)/gm) || [];
  const cache = await caches.open(AUDIO);
  const missing = new Set(files.map((f) => new URL('audio/' + f, SCOPE).href));
  for (const request of await cache.keys()) if (!missing.delete(request.url)) await cache.delete(request);
  const queue = [...missing];
  const worker = async () => {
    while (queue.length) {
      const url = queue.shift(), answer = await fetch(url);
      if (answer.status !== 200) throw new Error(`Not saved: ${url} ${answer.status}`);
      await cache.put(url, answer);
    }
  };
  // A failure ends one of the six: without internet they all stop at once, a single bad file does not hold up the rest.
  await Promise.all(Array.from({ length: 6 }, () => worker().catch(() => {})));
}

self.addEventListener('install', (e) => e.waitUntil(saveProgram()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  // Only older releases go: a newer one may already be saved and waiting.
  const older = (name) => name.startsWith(PREFIX) && name !== AUDIO && name.localeCompare(PROGRAM, 'en', { numeric: true }) < 0;
  for (const name of await caches.keys()) if (older(name)) await caches.delete(name);
  await self.clients.claim(); // the very first visit can go offline without a reload
})()));

let saving = null;
self.addEventListener('message', (e) => {
  if (e.data === 'activate') self.skipWaiting();
  if (e.data === 'audio') {
    saving = saving || saveAudio().catch(() => {}).then(() => { saving = null; });
    e.waitUntil(saving);
  }
});

// ---------- Answering the page ----------

const find = async (name, url) => (await caches.open(name)).match(url, { ignoreVary: true });

async function program(request, url) {
  const saved = await find(PROGRAM, url);
  if (saved) return saved;
  // A page of another release, still loading while this one took over: better an error screen with a "reload" button than
  // a mixture of two programs.
  if (url.includes('?v=') && await find(PROGRAM, PAGE)) return Response.error();
  return fetch(request);
}

// Safari asks for media in parts ("Range: bytes=0-1" first) and plays nothing when it gets the whole file instead.
async function recording(request) {
  const saved = await find(AUDIO, request.url);
  if (!saved) return fetch(request);
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get('range') || '');
  if (!range || !(range[1] || range[2])) return saved;
  const body = await saved.arrayBuffer(), size = body.byteLength;
  const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2])); // "-500": the last 500 bytes
  const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
  if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  return new Response(body.slice(start, end + 1), {
    status: 206,
    headers: {
      'Content-Type': 'audio/mpeg', 'Accept-Ranges': 'bytes',
      'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1),
    },
  });
}

self.addEventListener('fetch', (e) => {
  const { request } = e, url = request.url.split('#')[0];
  if (request.method !== 'GET' || !url.startsWith(SCOPE)) return;
  const path = url.slice(SCOPE.length);
  if (request.mode === 'navigate') {
    if (/^(index\.html)?(\?|$)/.test(path)) e.respondWith(program(request, PAGE));
  } else e.respondWith(path.startsWith('audio/') ? recording(request) : program(request, url));
});
