// Keeps narration clips on the device after the first listen, so repeat visits start instantly.
// Only /audio/narration/<hash>.mp3 is handled (names change when a line is re-recorded); everything
// else goes to the network as usual.
const CACHE = 'cosmic-tales-narration-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('cosmic-tales-narration-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin || !/^\/audio\/narration\/[0-9a-f]+\.mp3$/.test(url.pathname) || e.request.headers.has('range')) return;
  e.respondWith(caches.open(CACHE).then(async (cache) => {
    const hit = await cache.match(url.pathname);
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.status === 200) cache.put(url.pathname, res.clone());
    return res;
  }));
});
