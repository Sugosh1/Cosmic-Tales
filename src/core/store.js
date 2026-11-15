import { CONFIG } from '../config.js';

// Loads the normalised JSON and exposes lookups. Nothing about specific machines is hard-coded.
class Store {
  machines = [];
  bodies = [];
  async load() {
    const res = await fetch(CONFIG.dataUrl);
    if (!res.ok) throw new Error('Could not load ' + CONFIG.dataUrl);
    const data = await res.json();
    // Photos come from the user's photo folders (scripts/import_photos.py -> photos.json):
    // card = the Cosmic Card photo (only when the folder has a photo of the machine itself),
    // gallery = every photo in that machine's folder, for the timeline slideshow.
    const [photos, links] = await Promise.all([CONFIG.photosUrl, CONFIG.nasaLinksUrl].map((u) => fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    this.bodies = data.bodies;
    this.machines = data.machines.map((m) => {
      const ph = photos?.machines?.[m.id];
      return {
        ...m,
        images: ph?.card ? [{ src: ph.card.src }] : m.images || [],
        gallery: ph?.gallery || [],
        nasaUrl: links?.links?.[m.id]?.url || null,   // no link -> no 'Detailed info' button
        events: [...m.events].sort((a, b) => a.date.localeCompare(b.date)),
      };
    });
    return this;
  }
  get(id) { return this.machines.find((m) => m.id === id); }
  byBody(body) { return this.machines.filter((m) => m.body === body); }
  search(q) {
    q = q.trim().toLowerCase();
    if (!q) return [];
    return this.machines
      .map((m) => {
        const hay = [m.name, ...(m.aliases || [])].map((s) => s.toLowerCase());
        const score = hay.some((h) => h.startsWith(q)) ? 2 : hay.some((h) => h.includes(q)) ? 1 : 0;
        const alias = (m.aliases || []).find((a) => a.toLowerCase().includes(q) && !m.name.toLowerCase().includes(q));
        return { m, score, alias };
      })
      .filter((r) => r.score)
      .sort((a, b) => b.score - a.score);
  }
}
export const store = new Store();

export const val = (v) => (v == null || v === '' ? CONFIG.fallback : v);

export function formatDate(e) {
  if (e.dateLabel) return e.dateLabel;
  const [y, m, d] = e.date.split('-');
  if (!m) return y;
  const mon = new Date(Date.UTC(+y, +m - 1, 1)).toLocaleString('en', { month: 'short', timeZone: 'UTC' });
  return d ? `${+d} ${mon} ${y}` : `${mon} ${y}`;
}
export const fmtISO = (iso) => (iso ? formatDate({ date: iso }) : CONFIG.fallback);

// Image rule: event-specific image > an unused extra machine image (images[1..], never the card's
// images[0]) > tasteful placeholder. No photo is ever shown in two slots.
const TYPE_ART = {
  launch: { hue: 20, glyph: '🚀' }, arrival: { hue: 200, glyph: '🪂' }, discovery: { hue: 140, glyph: '🔭' },
  anomaly: { hue: 0, glyph: '⚠️' }, milestone: { hue: 270, glyph: '⭐' }, end: { hue: 230, glyph: '🌙' },
};
export function placeholderArt(label, kind = 'milestone', seed = 0) {
  const t = TYPE_ART[kind] || TYPE_ART.milestone;
  const h = t.hue, stars = Array.from({ length: 40 }, (_, i) => {
    const x = (Math.sin(i * 91.7 + seed) * 0.5 + 0.5) * 400, y = (Math.cos(i * 37.3 + seed) * 0.5 + 0.5) * 250;
    return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${(i % 3) * 0.5 + 0.4}" fill="#fff" opacity="${0.3 + (i % 5) / 8}"/>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 250"><defs><radialGradient id="g" cx="70%" cy="30%"><stop offset="0" stop-color="hsl(${h},80%,55%)"/><stop offset="1" stop-color="hsl(${h + 40},60%,8%)"/></radialGradient></defs><rect width="400" height="250" fill="url(#g)"/>${stars}<text x="200" y="130" font-size="70" text-anchor="middle">${t.glyph}</text><text x="200" y="215" font-size="15" fill="#fff" opacity=".75" text-anchor="middle" font-family="sans-serif">No photo in dataset yet</text></svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}
export function eventImage(machine, ev, idx) {
  if (ev.image) return { src: ev.image, caption: ev.caption || ev.title, credit: ev.credit };
  const extra = (machine.images || []).slice(1);
  const taken = new Set(machine.events.filter((e) => e.image).map((e) => e.image));
  const free = extra.filter((im) => !taken.has(im.src || im));
  const slot = machine.events.filter((e) => !e.image).indexOf(ev);
  if (slot >= 0 && slot < free.length) { const im = free[slot]; return { src: im.src || im, caption: im.caption || ev.title, credit: im.credit }; }
  return { src: placeholderArt(ev.title, ev.type, idx * 13), caption: ev.title, placeholder: true };
}
export function machineImage(m) {
  const im = m.images?.[0];
  return im ? { src: im.src || im, credit: im.credit, caption: im.caption, placeholder: false } : { src: placeholderArt(m.name, 'milestone', m.id.length), placeholder: true };
}
