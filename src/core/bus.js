// Tiny pub/sub so UI modules and the 3D scene stay decoupled (quiz mode, badges etc. can subscribe later).
const handlers = new Map();
export const bus = {
  on(evt, fn) { (handlers.get(evt) || handlers.set(evt, new Set()).get(evt)).add(fn); return () => handlers.get(evt).delete(fn); },
  emit(evt, payload) { handlers.get(evt)?.forEach((fn) => fn(payload)); },
};

// Persisted user prefs (sound now; favourites/progress later).
export const prefs = {
  get(k, d) { try { const v = localStorage.getItem('ct:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ct:' + k, JSON.stringify(v)); } catch {} },
};

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
