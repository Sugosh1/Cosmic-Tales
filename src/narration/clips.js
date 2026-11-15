// Kokoro narration clips: the manifest (line -> mp3) and an in-memory clip cache.
// Clips are fetched once, kept as blob URLs, and replayed instantly. Nothing is fetched until a
// machine's card or timeline asks for it; only that machine's lines are loaded, a few at a time.
import { CONFIG } from '../config.js';

let lines = null, manifestP = null;
/** Load manifest.json (line text -> { src, dur }); ~40 KB of text, no audio. */
export function loadManifest() {
  if (typeof fetch !== 'function') return Promise.resolve(null);
  return (manifestP ||= fetch(CONFIG.narration.recordingsUrl).then((r) => (r.ok ? r.json() : null)).catch(() => null)
    .then((m) => (lines = m?.lines || null)));
}
export const manifestLoaded = () => lines !== null;
export const recordingFor = (text) => lines?.[text] || null;

const clips = new Map();   // src -> Promise<blob URL>
const ready = new Set();   // srcs fully downloaded
/** The clip as a blob URL (fetched once, then served from memory). */
export function clipUrl(src) {
  let p = clips.get(src);
  if (!p) {
    p = fetch(src).then((r) => { if (!r.ok) throw new Error(`${r.status} ${src}`); return r.blob(); })
      .then((b) => { ready.add(src); return URL.createObjectURL(b); });
    p.catch(() => clips.delete(src));   // a failed fetch can be retried later
    clips.set(src, p);
  }
  return p;
}
export const clipReady = (src) => ready.has(src);

/** Preload the recordings for these lines, in order, a few at a time. */
export async function preloadLines(texts, concurrency = 3) {
  if (!(await loadManifest())) return;
  const srcs = [...new Set(texts.map((t) => recordingFor(t)?.src).filter(Boolean))].filter((s) => !clips.has(s));
  let i = 0;
  const worker = async () => { while (i < srcs.length) await clipUrl(srcs[i++]).catch(() => {}); };
  await Promise.all(Array.from({ length: Math.min(concurrency, srcs.length) }, worker));
}
