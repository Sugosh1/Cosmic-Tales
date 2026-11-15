import { defineConfig } from 'vite';

// Narration clips and built JS/CSS have content-hashed names (a change gives a new file), so browsers
// may keep them for a year; the manifest must be re-checked so new recordings are picked up.
function narrationCacheHeaders() {
  const mw = (req, res, next) => {
    const path = (req.url || '').split('?')[0];
    if (/^\/audio\/narration\/[0-9a-f]+\.mp3$/.test(path) || /^\/assets\/.+-[\w-]{8,}\.(js|css)$/.test(path)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    else if (path === '/audio/narration/manifest.json' || path === '/sw.js') res.setHeader('Cache-Control', 'no-cache');
    next();
  };
  // (block bodies: a returned value would be treated by Vite as a post-middleware hook)
  return { name: 'narration-cache-headers', configureServer(s) { s.middlewares.use(mw); }, configurePreviewServer(s) { s.middlewares.use(mw); } };
}

// host:true listens on all interfaces (IPv4 + IPv6) so the preview proxy can reach it.
export default defineConfig({
  plugins: [narrationCacheHeaders()],
  server: { host: true, port: 8000, strictPort: true, allowedHosts: true, hmr: { clientPort: 8000 } },
  preview: { host: true, port: 8000, strictPort: true, allowedHosts: true },
});
