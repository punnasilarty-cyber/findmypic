// Keeps the big files that never change under one address, so the next visit does not fetch them
// again: the face models, the onnxruntime build, and files stamped with ?v=<content hash>.
// Pages, sign-in, searches and photos always go to the network.
// A new model file under the same name needs a new CACHE name.
const CACHE = 'findmypic-v1';

const lasting = (url) => (url.origin === location.origin
  ? url.pathname.includes('/models/') || url.searchParams.has('v')
  : url.origin === 'https://cdn.jsdelivr.net' && url.pathname.startsWith('/npm/onnxruntime-web@'));

addEventListener('install', () => skipWaiting());
// clients.claim: a first visit is served by this worker too, so files fetched early (app.js warms the face reader) are kept
addEventListener('activate', (e) => e.waitUntil(caches.keys().then((names) => Promise.all(names.filter((n) => n !== CACHE).map((n) => caches.delete(n)))).then(() => clients.claim())));

addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || !lasting(url)) return;
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const kept = await cache.match(e.request);
    if (kept) return kept;
    const res = await fetch(e.request);
    if (res.status === 200) {
      // an older stamp of the same file is no longer asked for
      if (url.searchParams.has('v')) await cache.delete(e.request, { ignoreSearch: true });
      e.waitUntil(cache.put(e.request, res.clone()).catch(() => {}));
    }
    return res;
  }));
});
