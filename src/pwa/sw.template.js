// Cosmic Tales service worker. This file is a TEMPLATE: `npm run build` (the pwa plugin in
// vite.config.js) writes dist/sw.js from it, filling in self.__BUILD__ with
//   version  - fingerprint of this build's app shell
//   shell    - the app shell (page, built JS/CSS, manifest, icons): saved at install for fast starts
//   data     - the small JSON files in /data: saved at install (the first visit loads them before the
//              worker is ready), then always refreshed from the network first
//   files    - every model, image, audio clip and decoder with a short content hash: saved the first
//              time it is used (never all up front); a file is re-downloaded only if its hash changes
// The dev server has no sw.js, and the page unregisters any old worker there (see src/pwa/register.js).
self.__BUILD__ = __BUILD_JSON__;

const B = self.__BUILD__;
const SHELL = `ct-shell-${B.version}`;   // replaced as a whole on every deploy
const RUNTIME = 'ct-runtime';            // models, images, audio: kept across deploys, pruned by hash
const DATA = 'ct-data';                  // JSON data: newest from the network, saved copy when offline
const OFFLINE_HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cosmic Tales</title><body style="margin:0;display:grid;place-items:center;min-height:100vh;background:#01020a;color:#eaf6ff;font:16px system-ui,sans-serif;text-align:center">
<div><div style="font-size:48px">🪐</div><p>You're offline, and Cosmic Tales isn't saved on this device yet.<br>Connect to the internet and try again.</p></div>`;

self.addEventListener('install', (e) => e.waitUntil(Promise.all([
  caches.open(SHELL).then((c) => c.addAll(B.shell.map((u) => new Request(u, { cache: 'reload' })))),
  caches.open(DATA).then((c) => Promise.all(B.data.map((u) => fetch(new Request(u, { cache: 'reload' })).then((r) => r.ok && c.put(u, r)).catch(() => {})))),
]).then(() => self.skipWaiting())));   // a new deploy takes over straight away (no stuck old version)

self.addEventListener('activate', (e) => e.waitUntil((async () => {
  const keys = await caches.keys();
  // old app shells, and the narration-only cache from before the PWA
  await Promise.all(keys.filter((k) => (k.startsWith('ct-shell-') && k !== SHELL) || k.startsWith('cosmic-tales-narration-')).map((k) => caches.delete(k)));
  // drop saved files that changed (or were removed) in this deploy; unchanged ones stay
  const rt = await caches.open(RUNTIME);
  for (const req of await rt.keys()) {
    const u = new URL(req.url);
    if (B.files[u.pathname] !== u.searchParams.get('v')) await rt.delete(req);
  }
  await self.clients.claim();
})()));

/** Tell open pages that something could not be shown because we are offline and it isn't saved. */
let lastNotice = 0;
async function offlineMiss(path) {
  if (Date.now() - lastNotice < 4000) return;
  lastNotice = Date.now();
  for (const c of await self.clients.matchAll({ type: 'window' })) c.postMessage({ type: 'offline-miss', path });
}
const fail = (path) => { offlineMiss(path); return Response.error(); };

/** Answer a Range request (audio seeking) from a full saved response. */
async function ranged(req, full) {
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.get('range') || '');
  if (!m || full.status !== 200) return full;
  const buf = await full.arrayBuffer(), size = buf.byteLength;
  let start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  let end = m[1] !== '' && m[2] !== '' ? Number(m[2]) : size - 1;
  if (start >= size || start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  end = Math.min(end, size - 1);
  const h = new Headers(full.headers);
  h.set('Content-Range', `bytes ${start}-${end}/${size}`); h.set('Content-Length', String(end - start + 1)); h.set('Accept-Ranges', 'bytes');
  return new Response(buf.slice(start, end + 1), { status: 206, statusText: 'Partial Content', headers: h });
}
const headOnly = (res) => new Response(null, { status: res.status, statusText: res.statusText, headers: res.headers });

/** Models, images, audio, decoders: saved copy first; otherwise download the whole file once and save it. */
async function runtimeFile(req, path) {
  const key = `${path}?v=${B.files[path]}`;
  const cache = await caches.open(RUNTIME);
  let res = await cache.match(key);
  if (!res) {
    try { res = await fetch(new Request(path, { credentials: 'same-origin' })); }   // whole file, even for a Range request
    catch { return fail(path); }
    if (res.status === 200) await cache.put(key, res.clone());
    else return res;
  }
  if (req.method === 'HEAD') return headOnly(res);
  return req.headers.has('range') ? ranged(req, res) : res;
}

/** Pages: always the newest from the network; the saved app shell only when offline. */
async function savedPage() {
  const res = await caches.match('/', { cacheName: SHELL });
  if (!res) return null;
  // a host may have answered "/" through a redirect; pages can't be served from a redirected response
  return res.redirected ? new Response(await res.blob(), { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
}
async function page(req) {
  try {
    const res = await fetch(req);
    if (res.ok || res.type === 'opaqueredirect') return res;
    return (await savedPage()) || res;
  } catch {
    return (await savedPage()) || new Response(OFFLINE_HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

/** Everything else on this site (JSON data, manifest...): newest from the network, saved copy offline. */
async function networkFirst(req, path) {
  const cache = await caches.open(DATA);
  try {
    const res = await fetch(req);
    if (res.status === 200 && req.method === 'GET') await cache.put(path, res.clone());
    return res;
  } catch {
    const saved = (await caches.match(path, { cacheName: SHELL })) || (await cache.match(path));
    if (saved) return req.method === 'HEAD' ? headOnly(saved) : saved;
    return fail(path);
  }
}

// The page lists files it loaded before this worker was in charge; save the ones we keep.
self.addEventListener('message', (e) => {
  if (e.data?.type !== 'save-used') return;
  e.waitUntil((async () => {
    const cache = await caches.open(RUNTIME);
    for (const u of e.data.urls || []) {
      const path = new URL(u).pathname, v = B.files[path];
      if (!v || await cache.match(`${path}?v=${v}`)) continue;
      try { const res = await fetch(path); if (res.status === 200) await cache.put(`${path}?v=${v}`, res); } catch {}
    }
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (url.origin !== self.location.origin || (req.method !== 'GET' && req.method !== 'HEAD')) return;
  const path = url.pathname;
  // Running on the Vite dev server (it serves /@vite/ and /src/): step aside for good.
  if (path.startsWith('/@vite/') || path.startsWith('/src/') || path.startsWith('/node_modules/')) { self.registration.unregister(); return; }
  if (req.mode === 'navigate') return e.respondWith(page(req));
  if (B.files[path]) return e.respondWith(runtimeFile(req, path));
  if (path.startsWith('/assets/')) {   // built JS/CSS: names change whenever their content does
    return e.respondWith(caches.match(path, { cacheName: SHELL }).then((hit) => hit || fetch(req).catch(() => fail(path))));
  }
  e.respondWith(networkFirst(req, path));
});
