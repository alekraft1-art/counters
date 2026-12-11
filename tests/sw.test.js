// Runs sw.js against a fake browser (cache + network) to check the offline behaviour.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const SCOPE = 'https://me.github.io/counters/';
const source = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

function setup({ online = true, files = {} } = {}) {
  const stores = new Map();
  const net = { online, files, requests: [] };
  const openCache = async (name) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name);
    const key = (r) => new URL(typeof r === 'string' ? r : r.url, SCOPE).href.split('?')[0];
    return {
      match: async (r) => m.get(key(r))?.clone(),
      put: async (r, res) => { m.set(key(r), res); },
      addAll: async (list) => {
        for (const u of list) {
          const res = await fakeFetch(new URL(u, SCOPE).href);
          if (!res.ok) throw new Error(`addAll failed for ${u}`);
          m.set(key(u), res);
        }
      },
      keys: async () => [...m.keys()],
    };
  };
  async function fakeFetch(url) {
    net.requests.push(url);
    if (!net.online) throw new TypeError('Failed to fetch');
    const path = new URL(url).pathname.replace('/counters/', '') || 'index.html';
    const body = net.files[path === '' ? 'index.html' : path];
    return body == null ? new Response('nope', { status: 404 }) : new Response(body, { status: 200 });
  }
  const listeners = {};
  const self = {
    location: new URL(`${SCOPE}sw.js`),
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const caches = {
    open: openCache,
    keys: async () => [...stores.keys()],
    delete: async (k) => stores.delete(k),
  };
  vm.runInNewContext(source, { self, caches, fetch: (u) => fakeFetch(typeof u === 'string' ? u : u.url), URL, Response, Promise });

  async function dispatch(type, extra = {}) {
    const waits = [];
    let response;
    const event = {
      ...extra,
      waitUntil: (p) => waits.push(p),
      respondWith: (p) => { response = p; },
    };
    listeners[type](event);
    const res = await response;
    await Promise.all(waits);
    return res;
  }
  return { net, stores, dispatch };
}

const FILES = {
  'index.html': '<html>v1</html>', 'styles.css': 'css', 'app.js': 'app', 'core.js': 'core', 'store.js': 'store',
  'manifest.webmanifest': '{}', 'icons/icon.svg': 'svg', 'icons/icon-192.png': 'p', 'icons/icon-512.png': 'p',
  'icons/apple-touch-icon.png': 'p',
};

test('install caches every app file (and fails loudly if one is missing)', async () => {
  const ok = setup({ files: FILES });
  await ok.dispatch('install');
  assert.equal(ok.stores.get('counters-v1').size, 11);
  const missing = setup({ files: { ...FILES, 'core.js': undefined } });
  await assert.rejects(missing.dispatch('install'));
});

test('offline: the app opens from the cache, any page path gets index.html', async () => {
  const sw = setup({ files: FILES });
  await sw.dispatch('install');
  sw.net.online = false;
  const page = await sw.dispatch('fetch', { request: { method: 'GET', mode: 'navigate', url: `${SCOPE}?source=pwa` } });
  assert.equal(await page.text(), '<html>v1</html>');
  const js = await sw.dispatch('fetch', { request: { method: 'GET', mode: 'cors', url: `${SCOPE}app.js` } });
  assert.equal(await js.text(), 'app');
});

test('online: serves the cached copy now and stores the new version for next launch', async () => {
  const sw = setup({ files: FILES });
  await sw.dispatch('install');
  sw.net.files = { ...FILES, 'app.js': 'app v2' };
  const first = await sw.dispatch('fetch', { request: { method: 'GET', mode: 'cors', url: `${SCOPE}app.js` } });
  assert.equal(await first.text(), 'app');
  const second = await sw.dispatch('fetch', { request: { method: 'GET', mode: 'cors', url: `${SCOPE}app.js` } });
  assert.equal(await second.text(), 'app v2');
});

test('offline and not cached: a clear 503 rather than a crash', async () => {
  const sw = setup({ files: FILES, online: false });
  const res = await sw.dispatch('fetch', { request: { method: 'GET', mode: 'cors', url: `${SCOPE}nothing.js` } });
  assert.equal(res.status, 503);
});

test('activate removes old caches', async () => {
  const sw = setup({ files: FILES });
  sw.stores.set('counters-v0', new Map()); // left over from an older version
  await sw.dispatch('install');
  await sw.dispatch('activate');
  assert.deepEqual([...sw.stores.keys()], ['counters-v1']);
});
