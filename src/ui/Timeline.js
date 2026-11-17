import gsap from 'gsap';
import { CONFIG } from '../config.js';
import { bus, esc } from '../core/bus.js';
import { formatDate } from '../core/store.js';
import { createGallery } from './Gallery.js';
import { Narrator, narrationSupported, loadRecordings } from '../narration/Narrator.js';
import { preloadAround } from '../narration/preload.js';
import { buildScript, splitSentences } from '../narration/script.js';

// YouTube-style scrubber that snaps to key events only (not a per-year slider).
// Markers are placed proportionally in time, so gaps between events read naturally.
export function openTimeline(m) {
  const layer = document.getElementById('timeline-layer');
  const evs = m.events;
  if (!evs.length) { layer.hidden = false; layer.innerHTML = `<div class="tl-empty">No timeline events in the dataset for ${esc(m.name)}. <button class="next-btn" data-close>${CONFIG.strings.close}</button></div>`; layer.querySelector('[data-close]').onclick = closeTimeline; return; }

  const t = (e) => { const [y, mo = 6, d = 15] = e.date.split('-').map(Number); return Date.UTC(y, mo - 1, d); };
  const t0 = t(evs[0]), t1 = t(evs[evs.length - 1]);
  // Blend true-time spacing with even spacing so same-day events don't overlap.
  const pos = evs.map((e, i) => 0.03 + 0.94 * ((t1 > t0 ? (t(e) - t0) / (t1 - t0) : 0) * 0.5 + (evs.length > 1 ? i / (evs.length - 1) : 0) * 0.5));

  // One Play/Pause button drives the slideshow AND the voice. A short ⟲ re-reads the shown event.
  const controls = `
        <div class="narr" role="group" aria-label="Story player">
          <button class="narr-btn" data-play aria-pressed="false"><span class="narr-eq" aria-hidden="true"><i></i><i></i><i></i></span><span class="narr-lbl"></span></button>
          ${narrationSupported ? `<button class="icon-btn narr-small" data-narr-restart title="Read this event again from the start" aria-label="Read this event again">⟲</button>` : ''}
          <span class="narr-msg" role="status" ${narrationSupported ? 'hidden' : ''}>${narrationSupported ? '' : CONFIG.strings.noSpeech}</span>
        </div>`;

  // Link to the machine's official NASA page, sitting just above the last year on the bar (outside the
  // bar itself so pressing it never starts a drag). Opens in a new tab so the explorer stays open.
  const info = /^https:\/\//.test(m.nasaUrl || '')
    ? `<a class="tl-info" style="left:calc(6px + ${pos[pos.length - 1]} * (100% - 12px))" href="${esc(m.nasaUrl)}" target="_blank" rel="noopener noreferrer">${esc(CONFIG.strings.detailedInfo)}<span aria-hidden="true">↗</span><span class="sr-only"> (opens the NASA page in a new tab)</span></a>` : '';
  layer.innerHTML = `
    <div class="tl-top">
      <div class="tl-title"><small>Mission story</small><h2>${esc(m.name)}</h2></div>
      <div class="tl-actions">
        ${controls}
        <button class="next-btn" data-back>${CONFIG.strings.backToCard}</button>
        <button class="icon-btn" data-close aria-label="${CONFIG.strings.close}">✕</button>
      </div>
    </div>
    <div class="tl-stage"><div class="tl-media"></div><div class="tl-texts" aria-live="polite"></div></div>
    <div class="tl-bar-wrap">
      <div class="tl-bar" role="slider" tabindex="0" aria-label="Mission timeline" aria-valuemin="1" aria-valuemax="${evs.length}">
        <div class="tl-track"></div><div class="tl-progress"></div>
        ${evs.map((e, i) => `<button class="tl-tick t-${e.type}" style="left:${pos[i] * 100}%" data-i="${i}" aria-label="${esc(formatDate(e))}: ${esc(e.title)}"><span class="tl-tip">${esc(CONFIG.eventLabels[e.type] || e.type)} · ${esc(e.title)}</span><em>${esc(e.date.slice(0, 4))}</em></button>`).join('')}
        <div class="tl-handle"></div>
      </div>
      ${info}
    </div>`;
  layer.hidden = false;
  gsap.fromTo(layer, { opacity: 0 }, { opacity: 1, duration: 0.4 });
  // centred over the last year, but never past the screen's right edge
  const infoEl = layer.querySelector('.tl-info');
  const fitInfo = () => { if (!infoEl) return; infoEl.style.setProperty('--shift', '0px');
    const r = infoEl.getBoundingClientRect(), over = r.right - (innerWidth - 10); if (over > 0) infoEl.style.setProperty('--shift', `${-over}px`); };
  fitInfo(); addEventListener('resize', fitInfo);

  // The photo window stays put (its own slideshow); only the event text slides between events.
  const stage = layer.querySelector('.tl-texts'), bar = layer.querySelector('.tl-bar');
  const gallery = createGallery(m); layer.querySelector('.tl-media').appendChild(gallery.el);
  const handle = layer.querySelector('.tl-handle'), prog = layer.querySelector('.tl-progress');
  let cur = -1, spinTimer = null;

  // ---------- story player: slideshow + narration under one button ----------
  // playing  - the button state (true = "Pause" shown). Starts false: nothing plays until Play is pressed.
  // silent   - no voice available (unsupported or it failed): slides advance on a timer instead.
  // doneAt   - the event whose narration has finished (so Play after a pause in the gap moves on).
  let playing = false, silent = !narrationSupported, doneAt = -1, advance = null, settle = null;
  const btn = layer.querySelector('[data-play]'), lbl = btn.querySelector('.narr-lbl'), msg = layer.querySelector('.narr-msg');
  const article = () => stage.lastElementChild;
  const render = () => {
    btn.classList.toggle('playing', playing); btn.classList.toggle('paused', !playing);
    btn.classList.toggle('voice', playing);   // equalizer animation while the story plays (replaces the ▶)
    gallery.setPlaying(playing);              // photos slide only while playing
    btn.setAttribute('aria-pressed', playing);
    lbl.textContent = playing ? CONFIG.strings.pause : CONFIG.strings.play;
    btn.title = playing ? 'Pause the story' : 'Play the story';
    if (!playing) btn.classList.remove('loading');
  };
  const say = (text) => { msg.hidden = !text; msg.textContent = text || ''; };
  loadRecordings();
  const narrator = narrationSupported ? new Narrator({
    onState: (s) => {
      if (s === 'error') {
        if (narrator.lastError === 'blocked') { playing = false; say(CONFIG.strings.tapToListen); }   // browser wants a tap first
        else { silent = true; say(CONFIG.strings.speechFailed); if (playing) advance = setTimeout(next, CONFIG.narration.silentSlideMs); }
      } else if (s === 'playing') say('');
      render();
    },
    // spinner only if a clip takes more than a moment, so it never flickers
    onLoading: (on) => { clearTimeout(spinTimer); if (on) spinTimer = setTimeout(() => btn.classList.add('loading'), 150); else btn.classList.remove('loading'); },
    onChunk: (c) => {
      const a = article(); if (!a) return;
      a.querySelectorAll('.speaking').forEach((el) => el.classList.remove('speaking'));
      a.classList.toggle('narrating', !!c);
      const el = c && a.querySelector(`[data-say="${c.target}"]`);
      if (el) { el.classList.add('speaking'); el.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' }); }
    },
    onDone: () => { doneAt = cur; if (playing) advance = setTimeout(next, CONFIG.narration.nextEventDelayMs); },
  }) : null;
  const scriptFor = (i) => buildScript(m, evs[i], { isLast: i === evs.length - 1, sentencePause: CONFIG.narration.sentencePauseMs, introPause: CONFIG.narration.introPauseMs });
  const clearTimers = () => { clearTimeout(advance); clearTimeout(settle); };
  /** Move on to the next event; after the last one the story is finished and the button shows Play. */
  function next() {
    if (!playing) return;
    if (cur >= evs.length - 1) { playing = false; render(); return; }
    show(cur + 1, true, true);
  }
  /** Begin the shown event from its start (voice, or a timed slide when silent). */
  function startEvent() {
    clearTimers();
    if (!playing || layer.hidden) return;
    doneAt = -1;
    if (narrator && !silent) narrator.play(scriptFor(cur));
    else advance = setTimeout(next, CONFIG.narration.silentSlideMs);
  }
  function play() {
    say('');
    if (cur >= evs.length - 1 && doneAt === cur) { playing = true; render(); show(0, true, true); return; }   // replay from the start
    playing = true; render();
    if (narrator?.state === 'paused') return narrator.resume();   // same line, same spot
    if (doneAt === cur) return next();                             // paused in the gap after an event
    startEvent();
  }
  function pause() {
    playing = false; clearTimers();
    narrator?.pause();
    render();
  }
  btn.onclick = () => (playing ? pause() : play());
  layer.querySelector('[data-narr-restart]')?.addEventListener('click', () => { playing = true; silent = !narrationSupported; say(''); render(); narrator?.stop(true); startEvent(); });
  // A new event always silences the old one at once. While playing, the new one starts by itself:
  // straight away when the slideshow advanced, after a short settle when the user moved the slider.
  const onEventChange = (auto) => {
    clearTimers(); doneAt = -1;
    narrator?.stop(true);
    if (!playing) return;
    settle = setTimeout(() => { if (!dragging) startEvent(); }, auto ? CONFIG.narration.slideInDelayMs : CONFIG.narration.autoNarrateDelayMs);
  };

  const show = (i, animate = true, auto = false) => {
    i = Math.max(0, Math.min(evs.length - 1, i));
    if (i === cur) { place(pos[i]); return; }
    const dir = i > cur ? 1 : -1; cur = i;
    const e = evs[i];
    place(pos[i], animate);
    layer.querySelectorAll('.tl-tick').forEach((tk, k) => tk.classList.toggle('active', k === i));
    bar.setAttribute('aria-valuenow', i + 1); bar.setAttribute('aria-valuetext', e.title);
    // data-say marks what the narrator highlights while speaking (see narration/script.js targets)
    const facts = Object.entries(e.facts || {}).map(([k, v], fi) => `<div data-say="f${fi}"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    const sentences = splitSentences(e.text || '').map((s, si) => `<span data-say="s${si}">${esc(s)}</span>`).join(' ');
    const html = `<article class="tl-event t-${e.type}">
      <div class="tl-text">
        <span class="badge t-${e.type}">${esc(CONFIG.eventLabels[e.type] || e.type)}</span>
        <time data-say="time">${esc(formatDate(e))}</time>
        <h3 data-say="title">${esc(e.title)}</h3>
        <p>${sentences}</p>
        ${facts ? `<dl class="facts">${facts}</dl>` : ''}
        <div class="tl-count">Event ${i + 1} of ${evs.length}</div>
      </div></article>`;
    // Only one event's text on screen: on quick key presses, texts still sliding are removed at once,
    // and the last one slides out before the new one slides in (so they never overlap).
    const olds = [...stage.children];
    olds.forEach((o) => gsap.killTweensOf(o));
    const old = olds.pop();
    olds.forEach((o) => o.remove());
    const OUT = 0.15;
    if (old && animate) gsap.to(old, { x: -40 * dir, opacity: 0, duration: OUT, ease: 'power1.in', onComplete: () => old.remove() });
    else old?.remove();
    stage.insertAdjacentHTML('beforeend', html);
    gsap.fromTo(stage.lastElementChild, { x: 60 * dir, opacity: 0 }, { x: 0, opacity: 1, duration: 0.4, delay: animate && old ? OUT : 0, ease: 'power2.out' });
    onEventChange(auto);
    if (narrator) preloadAround(m, i);   // this event's clips now, the neighbours right after
  };
  const place = (p, animate = true) => { gsap.to(handle, { left: p * 100 + '%', duration: animate ? 0.35 : 0, ease: 'power2.out' }); gsap.to(prog, { width: p * 100 + '%', duration: animate ? 0.35 : 0 }); };
  const nearest = (p) => pos.reduce((b, v, i) => (Math.abs(v - p) < Math.abs(pos[b] - p) ? i : b), 0);
  const fromX = (x) => { const r = bar.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - r.left) / r.width)); };

  // drag / click: handle follows pointer, then snaps to closest event on release
  let dragging = false;
  bar.addEventListener('pointerdown', (e) => { dragging = true; bar.setPointerCapture(e.pointerId); const p = fromX(e.clientX); gsap.set(handle, { left: p * 100 + '%' }); gsap.set(prog, { width: p * 100 + '%' }); });
  bar.addEventListener('pointermove', (e) => { if (!dragging) return; const p = fromX(e.clientX); gsap.set(handle, { left: p * 100 + '%' }); gsap.set(prog, { width: p * 100 + '%' }); const n = nearest(p); if (n !== cur) show(n); });
  bar.addEventListener('pointerup', (e) => {
    if (!dragging) return; dragging = false; const n = nearest(fromX(e.clientX));
    if (cur !== n) show(n);
    else { place(pos[n]); if (playing && narrator?.state === 'idle' && doneAt !== cur) { clearTimers(); settle = setTimeout(startEvent, CONFIG.narration.autoNarrateDelayMs); } }
  });
  const onKey = (e) => {
    if (layer.hidden || e.target.closest?.('input, label')) return;
    if (e.key === 'ArrowRight') { show(cur + 1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { show(cur - 1); e.preventDefault(); }
    else if (e.key === 'Home') show(0); else if (e.key === 'End') show(evs.length - 1);
  };
  document.addEventListener('keydown', onKey);

  // Leaving the page or switching tabs must never leave a voice talking in the background.
  const onHide = () => { if (document.hidden && playing) pause(); };
  const onLeave = () => narrator?.stop();
  document.addEventListener('visibilitychange', onHide);
  addEventListener('pagehide', onLeave);
  const teardown = () => {
    playing = false; clearTimers(); clearTimeout(spinTimer); narrator?.destroy(); gallery.destroy();
    removeEventListener('resize', fitInfo); document.removeEventListener('keydown', onKey); document.removeEventListener('visibilitychange', onHide); removeEventListener('pagehide', onLeave);
  };
  layer.querySelector('[data-close]').onclick = () => { teardown(); closeTimeline(); };
  layer.querySelector('[data-back]').onclick = () => { teardown(); closeTimeline(true); bus.emit('card:open', m); };
  layer._teardown = teardown;
  layer._narrator = narrator;   // for tests
  narrator?.unlock();   // inside the click that opened the timeline, so a later Play can start with sound
  render();
  show(0, false);       // opens paused on the first event; Play starts the voice and the slideshow
  bar.focus();
}

export function closeTimeline(silent) {
  const layer = document.getElementById('timeline-layer');
  if (layer.hidden) return;
  layer._teardown?.();
  layer.hidden = true; layer.innerHTML = '';
  if (!silent) bus.emit('card:closed');
}
