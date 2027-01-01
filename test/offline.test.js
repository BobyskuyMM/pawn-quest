'use strict';
// Runs the real sw.js with a fake cache storage and a fake web host that serves this folder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const VERSION = require('../js/version.js');
const VOICES = require('../js/voices.js');
const { rewrite } = require('../tools/hashes.js');

const ROOT = path.join(__dirname, '..');
const SCOPE = 'https://example.org/pawn-quest/';
const SW = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const recordings = [...new Set(Object.values(VOICES))];

const disk = (url) => {
  const file = path.join(ROOT, decodeURIComponent(new URL(url).pathname.slice('/pawn-quest/'.length)) || 'index.html');
  return fs.existsSync(file) ? new Response(fs.readFileSync(file)) : new Response('', { status: 404 });
};

// A browser with one origin: `host(url)` answers the network or throws, `stores` survives a change of the worker.
function device(host = disk) {
  const stores = new Map();
  const caches = {
    async open(name) {
      if (!stores.has(name)) stores.set(name, new Map());
      const m = stores.get(name);
      return {
        // Keeps the bytes, as a real cache does: a Response cloned in Node may lose its body to the garbage collector.
        match: async (r) => { const hit = m.get(r.url || r); return hit && new Response(hit.body, { headers: hit.headers }); },
        put: async (url, answer) => { m.set(url, { body: await answer.arrayBuffer(), headers: [...answer.headers] }); },
        delete: async (r) => m.delete(r.url || r),
        keys: async () => [...m.keys()].map((url) => ({ url })),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name) => stores.delete(name),
  };
  const d = { stores, host, asked: [], skipped: 0 };
  d.worker = (source = SW) => {
    const on = {};
    const self = { registration: { scope: SCOPE }, clients: { claim: async () => {} }, skipWaiting: () => { d.skipped++; }, addEventListener: (type, fn) => { on[type] = fn; } };
    const context = vm.createContext({ self, caches, URL, Request, Response, console, crypto: globalThis.crypto,
      fetch: async (r) => { d.asked.push(r.url || r); return d.host(r.url || r); } });
    vm.runInContext(source, context);
    const event = async (type, data) => { let work; on[type]({ data, waitUntil: (p) => { work = p; } }); await work; };
    return {
      event,
      // What the page gets; undefined: the worker leaves the request to the browser.
      get: async (url, { mode = 'no-cors', range, method = 'GET' } = {}) => {
        let answer;
        on.fetch({ request: { url: new URL(url, SCOPE).href, mode, method, headers: new Headers(range ? { range } : {}) }, respondWith: (p) => { answer = p; } });
        return answer;
      },
    };
  };
  return d;
}
const offline = () => { throw new TypeError('Failed to fetch'); };
async function installed(d, source) {
  const w = d.worker(source);
  await w.event('install');
  await w.event('activate');
  return w;
}

test('sw.js has the current version', () => {
  assert.equal(/const VERSION = '(.*)';/.exec(SW)[1], VERSION);
});

test('sw.js has the hashes of the files on the disk', () => {
  assert.equal(rewrite(SW, (file) => fs.readFileSync(path.join(ROOT, file))), SW, 'run: node tools/hashes.js');
});

test('a file that differs from its hash rejects the whole installation', async () => {
  for (const name of ['js/bot.js', 'icons/icon-512.png', '/pawn-quest/']) {
    const d = device(async (url) => (url.split('?')[0].endsWith(name) ? new Response(`${await disk(url).text()} `) : disk(url)));
    await assert.rejects(d.worker().event('install'), /another release/, name);
    assert.equal(d.stores.size, 0, name);
  }
});

test('activation keeps the saved copy of a newer release', async () => {
  const d = device();
  for (const name of ['pawn-quest-0.9.0', 'pawn-quest-1.0.10', 'pawn-quest-10.0.0', 'pawn-quest-audio']) d.stores.set(name, new Map());
  await installed(d);
  assert.deepEqual([...d.stores.keys()].sort(), [`pawn-quest-${VERSION}`, 'pawn-quest-1.0.10', 'pawn-quest-10.0.0', 'pawn-quest-audio'].sort());
});

test('everything the page and the manifest refer to is saved, and every recording', async () => {
  const d = device(), w = await installed(d);
  const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?\s(?:src|href)="([^"]*)"/g)].map((m) => m[1]);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.webmanifest'), 'utf8'));
  const wanted = ['', ...refs, ...manifest.icons.map((i) => i.src)].map((f) => SCOPE + f);
  assert.deepEqual([...d.stores.get(`pawn-quest-${VERSION}`).keys()].sort(), wanted.sort());
  await w.event('message', 'audio');
  assert.deepEqual([...d.stores.get('pawn-quest-audio').keys()].sort(), recordings.map((f) => `${SCOPE}audio/${f}`).sort());
});

test('without internet the page, its files and the recordings come from the device', async () => {
  const d = device(), w = await installed(d);
  await w.event('message', 'audio');
  d.host = offline;
  for (const url of ['', 'index.html', '?from=home']) assert.match(await (await w.get(url, { mode: 'navigate' })).text(), /Пішак-мандрівник/);
  assert.equal((await w.get(`js/app.js?v=${VERSION}`)).status, 200);
  assert.equal((await w.get(`audio/${recordings[0]}`)).status, 200);
});

test('requests of others are left alone', async () => {
  const w = await installed(device());
  assert.equal(await w.get('https://example.org/other/'), undefined);
  assert.equal(await w.get('audio/x.mp3', { method: 'HEAD' }), undefined);
  assert.equal(await w.get('docs/TODO.md', { mode: 'navigate' }), undefined);
});

test('a recording is given in parts, as Safari asks for it', async () => {
  const d = device(), w = await installed(d), url = `audio/${recordings[0]}`;
  await w.event('message', 'audio');
  d.host = offline;
  const whole = fs.readFileSync(path.join(ROOT, url)), size = whole.length;
  const part = async (range) => {
    const r = await w.get(url, { range });
    return [r.status, r.headers.get('content-range'), Buffer.from(await r.arrayBuffer())];
  };
  const cases = [['bytes=0-1', 0, 1], ['bytes=0-', 0, size - 1], ['bytes=100-199', 100, 199], ['bytes=100-999999999', 100, size - 1], ['bytes=-50', size - 50, size - 1]];
  for (const [range, a, b] of cases) assert.deepEqual(await part(range), [206, `bytes ${a}-${b}/${size}`, whole.subarray(a, b + 1)], range);
  assert.deepEqual((await part(`bytes=${size}-`)).slice(0, 2), [416, `bytes */${size}`]);
});

test('the list of recordings is the saved one; without it nothing is added or deleted', async () => {
  const d = device(), w = await installed(d);
  d.host = (url) => (url.includes('voices.js') ? new Response('"Інше": "0123456789ab.mp3",') : disk(url)); // another release on the host
  await w.event('message', 'audio');
  assert.equal(d.stores.get('pawn-quest-audio').size, recordings.length);
  d.stores.get(`pawn-quest-${VERSION}`).delete(`${SCOPE}js/voices.js?v=${VERSION}`);
  d.asked = [];
  await w.event('message', 'audio');
  assert.equal(d.stores.get('pawn-quest-audio').size, recordings.length);
  assert.deepEqual(d.asked, []);
});

test('an interrupted download of recordings goes on where it stopped', async () => {
  const d = device(), w = await installed(d);
  let left = 100;
  d.host = (url) => (left-- > 0 ? disk(url) : offline());
  await w.event('message', 'audio');
  assert.equal(d.stores.get('pawn-quest-audio').size, 100);
  d.host = disk;
  d.asked = [];
  await w.event('message', 'audio');
  assert.equal(d.asked.length, recordings.length - 100);
  assert.equal(d.stores.get('pawn-quest-audio').size, recordings.length);
});

test('a new release waits, then replaces the old one as a whole', async () => {
  const d = device(), old = await installed(d);
  await old.event('message', 'audio');
  d.stores.get('pawn-quest-audio').set(`${SCOPE}audio/gone.mp3`, new Response('old'));
  d.stores.set('another-site', new Map());
  const text = (url) => fs.readFileSync(path.join(ROOT, new URL(url, SCOPE).pathname.slice('/pawn-quest/'.length) || 'index.html'));
  const changed = (file) => Buffer.from(text(file).toString('latin1').split(VERSION).join('99.0.0') + (file.startsWith('js/') ? '// new' : ''), 'latin1');
  const release = (url) => new Response(changed(new URL(url).pathname.slice('/pawn-quest/'.length) || 'index.html'));
  const source = rewrite(SW.replace(`'${VERSION}'`, "'99.0.0'"), changed);

  d.host = disk; // the host still has the old page
  await assert.rejects(d.worker(source).event('install'), /another release/);
  assert.ok(!d.stores.has('pawn-quest-99.0.0'));
  d.host = (url) => (url.includes('js/bot.js') ? new Response('', { status: 503 }) : release(url));
  await assert.rejects(d.worker(source).event('install'), /Not saved/);
  assert.ok(!d.stores.has('pawn-quest-99.0.0'), 'all files or none');

  d.host = release;
  const next = d.worker(source);
  await next.event('install');
  assert.equal(d.skipped, 0, 'it waits for the page');
  assert.doesNotMatch(await (await old.get(`js/app.js?v=${VERSION}`)).text(), /\/\/ new/);
  assert.ok((await (await old.get('', { mode: 'navigate' })).text()).includes(`app.js?v=${VERSION}`), 'until then all files are old');
  await next.event('message', 'activate');
  assert.equal(d.skipped, 1);
  await next.event('activate');
  assert.deepEqual([...d.stores.keys()].sort(), ['another-site', 'pawn-quest-99.0.0', 'pawn-quest-audio']);
  assert.ok((await (await next.get('', { mode: 'navigate' })).text()).includes('app.js?v=99.0.0'));
  assert.equal((await next.get(`js/app.js?v=${VERSION}`)).type, 'error', 'a page of the old release does not get new files');

  d.asked = [];
  await next.event('message', 'audio');
  assert.deepEqual(d.asked, [], 'recordings that did not change are not downloaded again');
  assert.ok(!d.stores.get('pawn-quest-audio').has(`${SCOPE}audio/gone.mp3`));
});

// The button of the error screen in index.html, on a page that sw.js controls.
async function reloadButton({ waiting = false, online = true }) {
  const log = [], buttons = [], on = {};
  const element = () => ({ style: {}, setAttribute() {}, appendChild() {}, focus() {} });
  const registration = { waiting: waiting ? { postMessage: (m) => { log.push(m); on.controllerchange(); } } : null, unregister: async () => log.push('unregister') };
  const window = {
    addEventListener() {},
    fetch: async (url, options) => { assert.equal(options.method, 'HEAD'); if (!online) offline(); return new Response(''); },
    caches: { keys: async () => [`pawn-quest-${VERSION}`, 'pawn-quest-audio', 'another-site'], delete: async (n) => log.push(`delete ${n}`) },
  };
  const document = {
    body: element(),
    createElement: (tag) => { const el = element(); if (tag === 'button') buttons.push(el); return el; },
    addEventListener: (type, fn) => { on[type] = fn; },
  };
  const navigator = { serviceWorker: { controller: {}, getRegistration: async () => registration, addEventListener: (type, fn) => { on[type] = fn; } } };
  const location = { href: `${SCOPE}#/lesson`, protocol: 'https:', reload: () => log.push('reload') };
  vm.runInNewContext(/<script>([\s\S]*?)<\/script>/.exec(html)[1], { window, document, navigator, location, setTimeout, clearTimeout });
  on.DOMContentLoaded();
  buttons[0].onclick();
  await new Promise((resolve) => setImmediate(resolve));
  return log;
}

test('the error screen drops a broken saved copy only when the host answers', async () => {
  assert.deepEqual(await reloadButton({}), [`delete pawn-quest-${VERSION}`, 'unregister', 'reload']);
  assert.deepEqual(await reloadButton({ online: false }), ['reload']);
  assert.deepEqual(await reloadButton({ waiting: true }), ['activate', 'reload']);
});

test('only https and localhost get the service worker', () => {
  const source = fs.readFileSync(path.join(ROOT, 'js/offline.js'), 'utf8');
  const registers = (href) => {
    let used = false;
    const window = { location: new URL(href), addEventListener: () => { used = true; }, navigator: { serviceWorker: { addEventListener() {} } } };
    vm.runInNewContext(source, { window });
    window.ChessOffline.onMap();
    return used;
  };
  for (const href of ['https://bobyskuymm.github.io/pawn-quest/', 'http://localhost:8000/', 'http://127.0.0.1:8000/']) assert.ok(registers(href), href);
  for (const href of ['file:///game/index.html', 'http://192.168.0.5:8000/']) assert.ok(!registers(href), href);
});
