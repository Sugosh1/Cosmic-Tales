import { defineConfig } from 'vite';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * PWA service worker (production build only): writes dist/sw.js from src/pwa/sw.template.js with
 *  - shell: the page, built JS/CSS, manifest and icons (saved at install so the app opens fast),
 *  - files: every other static file (models, images, audio, decoders) with a content hash, so they are
 *    saved only when first used and re-downloaded only when they change,
 *  - version: changes whenever any of that changes, so a redeploy always installs a new worker.
 *  - data: the small JSON files in /data, saved at install too but always refreshed from the network first.
 */
function pwa() {
  let outDir = 'dist', root = '.';
  return {
    name: 'cosmic-tales-pwa',
    apply: 'build',
    configResolved(c) { root = c.root; outDir = join(c.root, c.build.outDir); },
    closeBundle() {
      const all = [];
      const walk = (d) => readdirSync(d).forEach((f) => { const p = join(d, f); statSync(p).isDirectory() ? walk(p) : all.push(p); });
      walk(outDir);
      const url = (p) => '/' + relative(outDir, p).split(sep).join('/');
      const hash = (p) => createHash('sha1').update(readFileSync(p)).digest('hex').slice(0, 10);
      const shell = ['/'], files = {}, data = [], h = createHash('sha1');
      for (const p of all.sort()) {
        const u = url(p);
        if (u === '/sw.js' || u === '/_headers') continue;
        if (u.startsWith('/data/')) { data.push(u); h.update(u + hash(p)); continue; }
        if (u === '/index.html') { h.update(u + hash(p)); continue; }   // saved as "/"
        const inShell = (/^\/assets\/[^/]+\.(js|css)$/.test(u) && !/\/assets\/draco/.test(u)) || u === '/manifest.webmanifest' || u.startsWith('/icons/');
        if (inShell) shell.push(u); else files[u] = hash(p);
        h.update(u + (files[u] || hash(p)));
      }
      const build = { version: h.digest('hex').slice(0, 12), shell, data, files };
      const sw = readFileSync(join(root, 'src/pwa/sw.template.js'), 'utf8').replace('__BUILD_JSON__', JSON.stringify(build));
      writeFileSync(join(outDir, 'sw.js'), sw);
      console.log(`pwa: sw.js ${build.version} - ${shell.length} app-shell + ${data.length} data files saved at install, ${Object.keys(files).length} saved when first used`);
    },
  };
}

// Narration clips and built JS/CSS have content-hashed names (a change gives a new file), so browsers
// may keep them for a year; the manifest must be re-checked so new recordings are picked up.
function narrationCacheHeaders() {
  const mw = (req, res, next) => {
    const path = (req.url || '').split('?')[0];
    if (/^\/audio\/narration\/[0-9a-f]+\.mp3$/.test(path) || /^\/assets\/.+-[\w-]{8,}\.(js|css)$/.test(path)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    else if (path === '/audio/narration/manifest.json' || path === '/sw.js' || path === '/manifest.webmanifest' || path === '/' || path === '/index.html') res.setHeader('Cache-Control', 'no-cache');
    next();
  };
  // (block bodies: a returned value would be treated by Vite as a post-middleware hook)
  return { name: 'narration-cache-headers', configureServer(s) { s.middlewares.use(mw); }, configurePreviewServer(s) { s.middlewares.use(mw); } };
}

// host:true listens on all interfaces (IPv4 + IPv6) so the preview proxy can reach it.
export default defineConfig({
  plugins: [narrationCacheHeaders(), pwa()],
  server: { host: true, port: 8000, strictPort: true, allowedHosts: true, hmr: { clientPort: 8000 } },
  preview: { host: true, port: 8000, strictPort: true, allowedHosts: true },
});
