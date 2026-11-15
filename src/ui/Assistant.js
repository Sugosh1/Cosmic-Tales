import { CONFIG } from '../config.js';
import { esc, prefs } from '../core/bus.js';
import { prepare, answer, stem, words } from '../assistant/engine.js';

// Floating astronaut: drag it anywhere; click to open the space-guide chat around it. The chat
// shrinks back into the astronaut after a quiet spell. Answers come only from the mission documents
// (see assistant/engine.js) - nothing is sent anywhere.
const ASTRONAUT = `<svg viewBox="0 0 64 64" aria-hidden="true">
  <defs>
    <radialGradient id="ah" cx="40%" cy="32%" r="70%"><stop offset="0" stop-color="#fff"/><stop offset=".75" stop-color="#dfe7f5"/><stop offset="1" stop-color="#9fb0cc"/></radialGradient>
    <linearGradient id="av" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#7df9ff"/><stop offset=".45" stop-color="#2b4ea8"/><stop offset="1" stop-color="#0b1440"/></linearGradient>
  </defs>
  <rect x="17" y="44" width="30" height="16" rx="8" fill="url(#ah)"/>
  <rect x="27" y="47" width="10" height="6" rx="2" fill="#ff6b6b" opacity=".85"/>
  <circle cx="32" cy="28" r="20" fill="url(#ah)" stroke="#c6d2e8" stroke-width="1"/>
  <rect x="17" y="18" width="30" height="21" rx="10.5" fill="url(#av)"/>
  <path d="M22 24c3-3.5 8-4.5 12-3.5" stroke="#fff" stroke-width="2.4" stroke-linecap="round" fill="none" opacity=".85"/>
  <circle cx="40" cy="33" r="1.6" fill="#fff" opacity=".7"/>
  <rect x="10" y="24" width="5" height="10" rx="2.5" fill="#c6d2e8"/><rect x="49" y="24" width="5" height="10" rx="2.5" fill="#c6d2e8"/>
  <line x1="45" y1="12" x2="49" y2="5" stroke="#c6d2e8" stroke-width="2" stroke-linecap="round"/><circle cx="49.5" cy="4.5" r="2.4" fill="#7df9ff"/>
</svg>`;

export function initAssistant() {
  const cfg = CONFIG.assistant;
  const btn = document.createElement('button');
  btn.id = 'astro-btn'; btn.type = 'button';
  btn.setAttribute('aria-label', 'Ask the space guide'); btn.title = 'Ask the space guide (drag to move)';
  btn.innerHTML = `${ASTRONAUT}<span class="astro-ping" aria-hidden="true"></span>`;
  const panel = document.createElement('section');
  panel.id = 'astro-chat'; panel.className = 'glass'; panel.hidden = true;
  panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', 'Space guide chat');
  panel.innerHTML = `
    <header class="ac-head" title="Drag to move">
      <span class="ac-avatar">${ASTRONAUT}</span>
      <div class="ac-title"><b>Space Guide</b><small>Answers from the mission documents</small></div>
      <button type="button" class="icon-btn ac-min" aria-label="Minimise chat">–</button>
    </header>
    <div class="ac-log" aria-live="polite"></div>
    <form class="ac-form" autocomplete="off">
      <input class="ac-input" type="text" maxlength="200" placeholder="Ask about a mission…" aria-label="Your question" />
      <button class="ac-send" type="submit" aria-label="Send">${'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11.5 20 4l-6.5 17-3-7.5z" fill="currentColor"/></svg>'}</button>
    </form>`;
  document.body.append(btn, panel);
  const log = panel.querySelector('.ac-log'), form = panel.querySelector('.ac-form'), input = panel.querySelector('.ac-input');

  // ---------- position (draggable, remembered) ----------
  const SIZE = 64;
  let pos = prefs.get('astro-pos', null);
  const clamp = (p) => ({ x: Math.min(Math.max(8, p.x), innerWidth - SIZE - 8), y: Math.min(Math.max(70, p.y), innerHeight - SIZE - 8) });
  // first-time spot sits a little high so it stays clear of the timeline's Detailed info button
  const place = () => { pos = clamp(pos || { x: innerWidth - SIZE - 24, y: innerHeight - SIZE - 160 }); Object.assign(btn.style, { left: pos.x + 'px', top: pos.y + 'px' }); if (!panel.hidden) layoutPanel(); };
  addEventListener('resize', place);

  // drag from the button (or the chat header); a tap without moving opens/closes the chat
  const draggable = (handle, onTap) => {
    let start = null, moved = false;
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('.ac-min')) return;
      start = { px: e.clientX, py: e.clientY, x: pos.x, y: pos.y }; moved = false;
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.px, dy = e.clientY - start.py;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      moved = true; document.body.classList.add('astro-dragging');
      pos = clamp({ x: start.x + dx, y: start.y + dy }); Object.assign(btn.style, { left: pos.x + 'px', top: pos.y + 'px' });
      if (!panel.hidden) layoutPanel();
    });
    const end = () => { if (!start) return; document.body.classList.remove('astro-dragging'); if (moved) prefs.set('astro-pos', pos); else onTap?.(); start = null; poke(); };
    handle.addEventListener('pointerup', end); handle.addEventListener('pointercancel', () => { start = null; document.body.classList.remove('astro-dragging'); });
  };
  draggable(btn, () => (panel.hidden ? open() : close()));
  draggable(panel.querySelector('.ac-head'));
  btn.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); panel.hidden ? open() : close(); } });

  /** Open the chat "around" the astronaut: toward whichever side of the screen has more room. */
  function layoutPanel() {
    const w = Math.min(380, innerWidth - 16), h = Math.min(540, innerHeight - 90);
    const cx = pos.x + SIZE / 2, cy = pos.y + SIZE / 2;
    let left = cx > innerWidth / 2 ? pos.x + SIZE - w : pos.x;
    let top = cy > innerHeight / 2 ? pos.y + SIZE - h : pos.y;
    left = Math.min(Math.max(8, left), innerWidth - w - 8); top = Math.min(Math.max(66, top), innerHeight - h - 8);
    Object.assign(panel.style, { left: left + 'px', top: top + 'px', width: w + 'px', height: h + 'px' });
    panel.style.transformOrigin = `${cx - left}px ${cy - top}px`;   // grows out of / shrinks into the astronaut
  }

  // ---------- open / close / idle ----------
  let K = null, loading = null, idle = null, ctx = {};
  const poke = () => { clearTimeout(idle); if (!panel.hidden) idle = setTimeout(close, cfg.idleCollapseMs); };
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'focusin', 'input'].forEach((ev) => panel.addEventListener(ev, poke, { passive: true }));
  function open() {
    layoutPanel(); panel.hidden = false; btn.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
    panel.classList.remove('closing'); void panel.offsetWidth; panel.classList.add('opening');
    if (!log.childElementCount) greet();
    load();
    setTimeout(() => input.focus({ preventScroll: true }), 60);
    poke();
  }
  function close() {
    if (panel.hidden || panel.classList.contains('closing')) return;
    clearTimeout(idle);
    panel.classList.remove('opening'); panel.classList.add('closing');
    setTimeout(() => { panel.hidden = true; panel.classList.remove('closing'); btn.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }, 260);
  }
  panel.querySelector('.ac-min').onclick = close;
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); } });

  const load = () => (loading ||= fetch(cfg.indexUrl).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((ix) => (K = prepare(ix))).catch(() => { loading = null; return null; }));

  // ---------- messages ----------
  const scrollDown = () => log.scrollTo({ top: log.scrollHeight, behavior: 'smooth' });
  const add = (who, html) => { const m = document.createElement('div'); m.className = `ac-msg ${who}`; m.innerHTML = html; log.appendChild(m); scrollDown(); return m; };
  const chips = (qs) => `<div class="ac-chips">${qs.map((q) => `<button type="button" class="ac-chip">${esc(q)}</button>`).join('')}</div>`;
  const machineList = () => (K?.docs || []).map((d) => esc(d.name)).join(', ');
  function greet() {
    add('bot', `<p>Hi, I'm your Space Guide! Ask me about the machines in Cosmic Tales. I answer only from the mission documents.</p>${chips(cfg.suggestions.slice(0, 3))}`);
  }
  log.addEventListener('click', (e) => { const c = e.target.closest('.ac-chip'); if (c) ask(c.textContent); });

  // Highlight the words of the question inside the quoted passage.
  const highlight = (text, terms) => {
    const set = new Set(terms || []);
    return esc(text).replace(/[A-Za-z0-9]+(?:'[a-z]+)?/g, (w) => { const t = words(w)[0]; return t && set.has(stem(t)) ? `<mark>${w}</mark>` : w; });
  };
  function reply(r) {
    if (r.kind === 'answer') {
      return `<b class="ac-about">${esc(r.name)}</b>${r.quotes.map((q) => `<p>${highlight(q.text, r.terms)}</p>`).join('')}<div class="ac-src">From: ${esc(r.source)}</div>`;
    }
    if (r.kind === 'smalltalk') {
      return {
        greet: `<p>Hello, space explorer! What would you like to know?</p>${chips(cfg.suggestions.slice(3, 6))}`,
        thanks: `<p>You're welcome! Ask me anything else about the missions.</p>`,
        bye: `<p>Bye for now! Click me any time you have a question.</p>`,
        who: `<p>I'm the Cosmic Tales Space Guide. I read the mission documents of this website and answer from them, word for word.</p>`,
        help: `<p>Ask me about a machine's launch, landing, crew, discoveries or what happened to it. I know about: ${machineList()}.</p>${chips(cfg.suggestions.slice(0, 3))}`,
        list: `<p>I know about: ${machineList()}.</p>`,
      }[r.topic] || '';
    }
    if (r.kind === 'unknown') return `<p>My documents about ${esc(r.name)} don't say that. Try asking about its launch, landing, crew or discoveries.</p>`;
    const nope = r.reason === 'mission' ? `I don't have any documents about ${esc(r.name)}.` : `Sorry, I can only answer questions about the space machines in Cosmic Tales.`;
    return `<p>${nope} I know about: ${machineList()}.</p>${chips(cfg.suggestions.slice(6, 9))}`;
  }
  async function ask(q) {
    q = q.trim(); if (!q) return;
    add('me', `<p>${esc(q)}</p>`);
    const wait = add('bot typing', '<span></span><span></span><span></span>');
    const [k] = await Promise.all([load(), new Promise((r) => setTimeout(r, 420))]);
    wait.remove();
    add('bot', k ? reply(answer(k, q, ctx)) : `<p>Sorry, I couldn't open my mission documents. Please try again.</p>`);
    poke();
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); const q = input.value; input.value = ''; ask(q); });

  place();
  // a gentle hint the first time
  if (!prefs.get('astro-seen', false)) { btn.classList.add('hello'); setTimeout(() => btn.classList.remove('hello'), 6000); prefs.set('astro-seen', true); }
  window.__astro = { open, close, ask, cfg };   // for tests
}
