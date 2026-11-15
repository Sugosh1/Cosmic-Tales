import { CONFIG } from '../config.js';
import { esc } from '../core/bus.js';
import { placeholderArt } from '../core/store.js';

// Timeline photo window: the machine's own photos crossfade every CONFIG.gallerySlideMs and loop,
// but only while the story is playing (setPlaying); paused, it stays on the current photo.
// "All Images" below it opens a full-screen viewer that steps through them one by one.
export function createGallery(m) {
  const photos = m.gallery || [];
  const el = document.createElement('div');
  el.className = 'tl-gallery';
  if (!photos.length) {
    // no photos for this machine: keep the illustrated placeholder
    el.innerHTML = `<div class="gal-frame"><img class="gal-img show" src="${placeholderArt(m.name, 'milestone', 3)}" alt="No photos for ${esc(m.name)} yet" /></div>`;
    return { el, setPlaying() {}, destroy() {} };
  }
  el.innerHTML = `
    <div class="gal-frame" role="img" aria-label="Photos of ${esc(m.name)}">
      <div class="gal-bg"></div>
      <img class="gal-img" alt="" decoding="async" /><img class="gal-img" alt="" decoding="async" />
      ${photos.length > 1 ? `<div class="gal-dots" aria-hidden="true">${photos.map(() => '<i></i>').join('')}</div>` : ''}
    </div>
    <button type="button" class="gal-all">All Images</button>`;
  const [a, b] = el.querySelectorAll('.gal-img'), bg = el.querySelector('.gal-bg'), dots = [...el.querySelectorAll('.gal-dots i')];
  let i = -1, front = a, timer = null, alive = true, playing = false;
  const load = (src) => new Promise((res) => { const im = new Image(); im.decoding = 'async'; im.onload = im.onerror = () => res(); im.src = src; });
  const go = async (k) => {
    k = (k + photos.length) % photos.length;
    await load(photos[k].src);                // swap only once the next photo is ready: no blank frames
    if (!alive) return;
    const back = front === a ? b : a;
    back.src = photos[k].src; back.alt = `Photo ${k + 1} of ${photos.length}: ${m.name}`;
    back.classList.add('show'); front.classList.remove('show'); front = back;
    bg.style.backgroundImage = `url("${photos[k].src}")`;
    dots.forEach((d, j) => d.classList.toggle('on', j === k));
    i = k;
    load(photos[(k + 1) % photos.length].src); // warm the next one
  };
  const run = () => { clearInterval(timer); if (playing && photos.length > 1) timer = setInterval(() => go(i + 1), CONFIG.gallerySlideMs); };
  go(0);
  el.querySelector('.gal-all').onclick = () => { clearInterval(timer); openViewer(m, photos, Math.max(0, i), (last) => { go(last); run(); }); };
  return { el, setPlaying(on) { if (on !== playing) { playing = on; run(); } }, destroy() { alive = false; clearInterval(timer); } };
}

/** Full-screen viewer: one photo at a time, arrows / swipe / keys, Esc or ✕ to close. */
function openViewer(m, photos, start, onClose) {
  const v = document.createElement('div');
  v.className = 'lightbox';
  v.setAttribute('role', 'dialog'); v.setAttribute('aria-modal', 'true'); v.setAttribute('aria-label', `All images of ${m.name}`);
  v.innerHTML = `
    <div class="lb-top"><span class="lb-title">${esc(m.name)}</span><span class="lb-count" aria-live="polite"></span>
      <button type="button" class="icon-btn lb-close" aria-label="Close">✕</button></div>
    <button type="button" class="lb-nav lb-prev" aria-label="Previous photo">‹</button>
    <figure class="lb-stage"><img alt="" /></figure>
    <button type="button" class="lb-nav lb-next" aria-label="Next photo">›</button>
    <div class="lb-strip">${photos.map((p, k) => `<button type="button" data-k="${k}" aria-label="Photo ${k + 1}"><img src="${p.src}" alt="" loading="lazy" /></button>`).join('')}</div>`;
  document.body.appendChild(v);
  const img = v.querySelector('.lb-stage img'), count = v.querySelector('.lb-count'), thumbs = [...v.querySelectorAll('.lb-strip button')];
  let k = start;
  const show = (n) => {
    k = (n + photos.length) % photos.length;
    img.classList.remove('in'); void img.offsetWidth;
    img.src = photos[k].src; img.alt = `Photo ${k + 1} of ${photos.length}: ${m.name}`; img.classList.add('in');
    count.textContent = `${k + 1} / ${photos.length}`;
    thumbs.forEach((t, j) => t.classList.toggle('on', j === k));
    thumbs[k]?.scrollIntoView({ block: 'nearest', inline: 'center' });
  };
  const close = () => { removeEventListener('keydown', onKey, true); v.classList.add('out'); setTimeout(() => v.remove(), 200); onClose?.(k); };
  // capture phase, so Esc / arrows here don't also close or move the timeline underneath
  const onKey = (e) => {
    if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') show(k + 1); else if (e.key === 'ArrowLeft') show(k - 1); else return;
    e.preventDefault(); e.stopPropagation();
  };
  addEventListener('keydown', onKey, true);
  v.querySelector('.lb-close').onclick = close;
  v.querySelector('.lb-prev').onclick = () => show(k - 1);
  v.querySelector('.lb-next').onclick = () => show(k + 1);
  v.querySelector('.lb-strip').onclick = (e) => { const t = e.target.closest('[data-k]'); if (t) show(+t.dataset.k); };
  v.addEventListener('click', (e) => { if (!swiped && (e.target === v || e.target.classList.contains('lb-stage'))) close(); });
  let x0 = null, swiped = false;
  v.addEventListener('pointerdown', (e) => { x0 = e.clientX; swiped = false; });
  v.addEventListener('pointerup', (e) => { if (x0 != null && Math.abs(e.clientX - x0) > 50) { swiped = true; show(k + (e.clientX < x0 ? 1 : -1)); } x0 = null; });
  if (photos.length < 2) v.querySelectorAll('.lb-nav, .lb-strip').forEach((n) => (n.hidden = true));
  show(k);
  v.querySelector('.lb-close').focus();
}
