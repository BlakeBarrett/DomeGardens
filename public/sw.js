// Service worker: cache-first app shell so the game *loads* offline.
// World state needs the connection — that's fine and cozy.

const SHELL = 'dome-gardens-shell-v51';
const ASSETS = [
  '/',
  '/style.css',
  '/main.js',
  '/net.js',
  '/input.js',
  '/ui.js',
  '/chat.js',
  '/garden-view.js',
  '/growth.js',
  '/kitchen.js',
  '/layout.js',
  '/game',
  '/marketing.css',
  '/shared/terrain.js',
  '/shared/i18n-dict.js',
  '/i18n.js',
  '/shared/fishing.js',
  '/shared/market.js',
  '/shared/protocol.js',
  '/shared/crops.js',
  '/shared/recipes.js',
  '/public/manifest.webmanifest',
  '/public/icons/icon.svg',
  '/vendor/three/three.module.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(SHELL)
      .then((c) => c.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Never cache websocket or API traffic.
  if (url.pathname.startsWith('/ws') || url.pathname.startsWith('/api/')) return;
  // The big stable vendor bundle stays cache-first; everything we own is
  // network-first with a cache fallback, so a deploy never strands a
  // visitor on a stale bundle (that bit us twice: a swallowed sign-in
  // link click, and a camera default that never showed up). Offline
  // still works — the cache is the fallback, not the primary.
  const cacheFirst = url.pathname.startsWith('/vendor/');
  const fromNetwork = () =>
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(SHELL).then((c) => c.put(e.request, copy));
      return res;
    });
  const fromCache = () => caches.match(e.request).then((hit) => hit || caches.match('/'));
  if (cacheFirst) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fromNetwork().catch(fromCache)));
    return;
  }
  e.respondWith(fromNetwork().catch(fromCache));
});
