/**
 * The service worker script, as plain JS for the browser.
 *
 * - Install: caches every file of this build under a cache named for the build's version, then
 *   takes over at once (skipWaiting), so a new deploy is used from the next launch on.
 * - Activate: deletes the caches of older builds and claims open pages.
 * - Fetch: serves the app shell and built files from the cache, falling back to the network.
 *   Anything under `bypass` (the Step 0 speech test) and any other page is left to the browser.
 */
export function renderServiceWorker(options: { version: string; precache: string[]; bypass: string[] }): string {
  return `// Copy That service worker. Generated at build time by pwa/serviceWorker.ts.
const PREFIX = 'copy-that-';
const CACHE = PREFIX + ${JSON.stringify(options.version)};
const SCOPE = new URL('./', self.location).href;
const PRECACHE = ${JSON.stringify(options.precache)};
const BYPASS = ${JSON.stringify(options.bypass)}.map((path) => new URL(path, SCOPE).href);
const SHELL = [SCOPE, new URL('index.html', SCOPE).href];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(PRECACHE.map((path) => new Request(new URL(path, SCOPE).href, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) => Promise.all(names.filter((n) => n.startsWith(PREFIX) && n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  const href = url.href;
  if (!href.startsWith(SCOPE) || BYPASS.some((prefix) => href.startsWith(prefix))) return;
  if (request.mode === 'navigate') {
    if (!SHELL.includes(href)) return;
    event.respondWith(fromCache(SCOPE).then((hit) => hit || fetch(request)));
    return;
  }
  event.respondWith(fromCache(request).then((hit) => hit || fetch(request)));
});

function fromCache(request) {
  return caches.open(CACHE).then((cache) => cache.match(request, { ignoreSearch: true }));
}
`;
}
