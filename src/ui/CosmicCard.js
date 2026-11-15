import gsap from 'gsap';
import { CONFIG } from '../config.js';
import { bus, esc } from '../core/bus.js';
import { val, fmtISO, machineImage } from '../core/store.js';
import { preloadFirstEvent } from '../narration/preload.js';

// Original sci-fi "identity card" - no real government emblems.
export function openCard(m) {
  const layer = document.getElementById('card-layer');
  preloadFirstEvent(m);   // the timeline's first narration line is ready before "Timeline" is pressed
  const img = machineImage(m);
  const year = m.abandoned ? `${esc(m.abandoned)} <small>(${esc(m.status)})</small>` : esc(val(m.status));
  const serial = m.id.toUpperCase().replace(/[^A-Z0-9]/g, '').padEnd(10, '0').slice(0, 10);
  const bars = Array.from(serial).map((c, i) => `<i style="width:${(c.charCodeAt(0) % 3) + 1}px;margin-right:${(i % 2) + 1}px"></i>`).join('').repeat(3);
  const qr = Array.from({ length: 49 }, (_, i) => `<b class="${(serial.charCodeAt(i % 10) * (i + 3)) % 3 ? '' : 'on'}"></b>`).join('');
  layer.innerHTML = `
  <div class="card-scene" role="dialog" aria-modal="true" aria-label="Cosmic Card: ${esc(m.name)}">
    <div class="card" tabindex="-1">
      <div class="card-face card-front">
        <div class="holo"></div>
        <div class="card-top">
          <div class="card-org"><span class="orbit-logo"></span><div><b>COSMIC CARD</b><small>Interplanetary Machine ID</small></div></div>
          <button class="icon-btn card-close" aria-label="${CONFIG.strings.close}">✕</button>
        </div>
        <div class="card-body">
          <div class="photo-col">
            <div class="photo ${img.placeholder ? 'ph' : ''}"><img src="${img.src}" alt="${img.placeholder ? 'No photo in dataset for ' : 'Photo of '}${esc(m.name)}" loading="lazy" /></div>
            ${img.credit ? `<small class="photo-credit" title="${esc(img.caption || '')}">📷 ${esc(img.credit)}</small>` : ''}
            <div class="chip"><span></span><span></span><span></span><span></span></div>
          </div>
          <dl class="fields">
            <div><dt>Name</dt><dd class="name">${esc(m.name)}</dd></div>
            <div><dt>Launch date</dt><dd>${esc(fmtISO(m.launch?.date))}</dd></div>
            <div><dt>Launch location</dt><dd class="${m.launch?.site ? '' : 'na'}">${esc(val(m.launch?.site))}</dd></div>
            <div><dt>Purpose</dt><dd class="wrap">${esc(val(m.purpose))}</dd></div>
            <div><dt>${m.abandoned ? 'Year abandoned' : 'Status'}</dt><dd>${year}</dd></div>
            <div><dt>Destination</dt><dd>${esc(val(m.destination))}</dd></div>
          </dl>
        </div>
        <div class="card-foot">
          <div class="mrz">${serial}&lt;&lt;${esc(m.type || '').toUpperCase().replace(/[^A-Z]/g, '&lt;')}&lt;&lt;&lt;</div>
          <button class="next-btn flip-btn" aria-label="Show card back">↻</button>
          <button class="next-btn" data-next>${CONFIG.strings.next}</button>
        </div>
      </div>
      <div class="card-face card-back">
        <div class="holo"></div>
        <div class="stripe"></div>
        <div class="back-grid">
          <div class="qr" aria-hidden="true">${qr}</div>
          <dl class="fields small">
            <div><dt>Type</dt><dd>${esc(val(m.type))}</dd></div>
            <div><dt>Rocket</dt><dd class="${m.launch?.vehicle ? '' : 'na'}">${esc(val(m.launch?.vehicle))}</dd></div>
            <div><dt>Mass</dt><dd class="${m.mass ? '' : 'na'}">${esc(val(m.mass))}</dd></div>
            <div><dt>Also known as</dt><dd>${esc((m.aliases || []).slice(0, 3).join(', ') || CONFIG.fallback)}</dd></div>
            <div><dt>Source</dt><dd>${esc(m.source)}</dd></div>
          </dl>
        </div>
        <div class="barcode" aria-hidden="true">${bars}</div>
        <div class="card-foot"><span></span><button class="next-btn flip-btn">↻ Front</button><button class="next-btn" data-next>${CONFIG.strings.next}</button></div>
      </div>
    </div>
  </div>`;
  layer.hidden = false;
  const card = layer.querySelector('.card');
  gsap.fromTo(card, { rotateY: -90, opacity: 0, y: 40 }, { rotateY: 0, opacity: 1, y: 0, duration: 0.8, ease: 'back.out(1.4)' });
  card.focus();

  let flipped = false;
  layer.querySelectorAll('.flip-btn').forEach((b) => (b.onclick = () => { flipped = !flipped; gsap.to(card, { rotateY: flipped ? 180 : 0, duration: 0.7, ease: 'power2.inOut' }); }));
  // subtle 3D tilt + holo sheen following the pointer
  const onMove = (e) => {
    const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    if (Math.abs(x) > 0.8 || Math.abs(y) > 0.8) return;
    gsap.to(card, { rotateX: -y * 10, rotateY: (flipped ? 180 : 0) + x * 12, duration: 0.4 });
    card.style.setProperty('--hx', `${(x + 0.5) * 100}%`); card.style.setProperty('--hy', `${(y + 0.5) * 100}%`);
  };
  layer.addEventListener('pointermove', onMove);
  layer.querySelector('.card-close').onclick = () => closeCard();
  layer.querySelectorAll('[data-next]').forEach((b) => (b.onclick = () => { closeCard(true); bus.emit('timeline:open', m); }));
  layer.onclick = (e) => { if (e.target === layer || e.target.classList.contains('card-scene')) closeCard(); };
}

export function closeCard(silent) {
  const layer = document.getElementById('card-layer');
  if (layer.hidden) return;
  layer.hidden = true; layer.innerHTML = '';
  if (!silent) bus.emit('card:closed');
}
