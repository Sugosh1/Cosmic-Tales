import { CONFIG } from '../config.js';
import { bus, esc } from '../core/bus.js';
import { store, machineImage } from '../core/store.js';

// Header: brand/home, data-driven body filters, search with autocomplete, side panels.
export function initHeader() {
  document.getElementById('app-name').textContent = CONFIG.appName;
  document.title = CONFIG.appName;
  document.getElementById('home-btn').onclick = () => bus.emit('home');

  const filters = document.getElementById('filters');
  filters.innerHTML = store.bodies.map((b) => {
    const img = CONFIG.bodyImages?.[b.id];
    return `<button class="filter${img ? ' has-img' : ''}" data-body="${b.id}" aria-pressed="false"${img ? ` style="--chip-img:url('${img}')"` : ''}><em>${esc(b.label)}</em></button>`;
  }).join('');
  filters.onclick = (e) => { const b = e.target.closest('[data-body]'); if (b) bus.emit('body:select', b.dataset.body); };
  bus.on('view', (v) => filters.querySelectorAll('.filter').forEach((f) => { const on = f.dataset.body === v; f.classList.toggle('active', on); f.setAttribute('aria-pressed', on); }));

  // ---- search ----
  const input = document.getElementById('search'), list = document.getElementById('suggestions');
  let results = [], sel = -1;
  const render = () => {
    list.innerHTML = results.length
      ? results.slice(0, 6).map(({ m, alias }, i) => `<li role="option" data-id="${m.id}" class="${i === sel ? 'sel' : ''}" aria-selected="${i === sel}"><img src="${machineImage(m).src}" alt="" /><span><b>${esc(m.name)}</b><small>${alias ? 'aka ' + esc(alias) + ' · ' : ''}${esc(store.bodies.find((b) => b.id === m.body)?.label || '')}</small></span></li>`).join('')
      : input.value.trim() ? `<li class="empty">${CONFIG.strings.noResults}</li>` : '';
    list.classList.toggle('open', !!list.innerHTML);
  };
  const choose = (id) => { input.value = ''; results = []; render(); input.blur(); bus.emit('machine:select', { id, fly: true }); };
  input.oninput = () => { results = store.search(input.value); sel = results.length ? 0 : -1; render(); };
  input.onkeydown = (e) => {
    if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, Math.min(results.length, 6) - 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, 0); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && results[sel]) choose(results[sel].m.id);
    else if (e.key === 'Escape') { input.value = ''; results = []; render(); }
  };
  list.onpointerdown = (e) => { const li = e.target.closest('[data-id]'); if (li) { e.preventDefault(); choose(li.dataset.id); } };
  input.onblur = () => setTimeout(() => list.classList.remove('open'), 150);
  input.onfocus = () => render();
  addEventListener('keydown', (e) => { if (e.key === '/' && !e.target.closest?.('input, textarea')) { e.preventDefault(); input.focus(); } });

  // ---- panels ----
  document.querySelectorAll('.panel [data-close]').forEach((b) => (b.onclick = () => { b.closest('.panel').hidden = true; }));

  // ---- machines at the chosen destination: names only, in a horizontal bar along the bottom ----
  const bar = document.getElementById('machine-bar'), barList = document.getElementById('machine-bar-list'), barTitle = document.getElementById('machine-bar-title');
  const showBar = (on) => { bar.hidden = !on; document.body.classList.toggle('has-machine-bar', on); };
  bar.querySelector('[data-close]').onclick = () => showBar(false);
  barList.onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) bus.emit('machine:select', { id: b.dataset.id, fly: true }); };
  bus.on('panel', ({ body }) => {
    if (!body) return showBar(false);
    const b = store.bodies.find((x) => x.id === body), ms = store.byBody(body);
    barTitle.textContent = body === 'deepspace' ? 'In Deep Space' : `On ${b?.place || b?.label || body}`;
    barList.innerHTML = ms.map((m) => `<li><button data-id="${m.id}" title="Open the Cosmic Card">${esc(m.name)}</button></li>`).join('') || `<li class="empty">${CONFIG.fallback}</li>`;
    showBar(true);
    barList.scrollLeft = 0; edges();
  });
  // fade the edge(s) of the bar that hide more names (wheel scrolls it sideways too)
  const edges = () => { const max = barList.scrollWidth - barList.clientWidth; barList.classList.toggle('more-left', barList.scrollLeft > 2); barList.classList.toggle('more-right', barList.scrollLeft < max - 2); };
  barList.addEventListener('scroll', edges, { passive: true }); addEventListener('resize', edges);
  barList.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && barList.scrollWidth > barList.clientWidth) { barList.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

  // Sources panel: public/data/sources.json, built from the user's SOURCES.md (scripts/build_sources.py)
  const cBtn = document.getElementById('credits-btn'), cPanel = document.getElementById('credits-panel');
  const link = (u) => (/^https:\/\//.test(u || '') ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(u.replace(/^https:\/\//, ''))}</a>` : '');
  cBtn.onclick = async () => {
    if (!cPanel.hidden) { cPanel.hidden = true; return; }
    const ul = document.getElementById('credits-list'), intro = document.getElementById('credits-intro');
    try {
      const s = await (await fetch(CONFIG.sourcesUrl)).json();
      document.getElementById('credits-title').textContent = s.title || 'Sources';
      intro.innerHTML = esc(s.intro || '').replace(/https:\/\/\S+?(?=\s|$)/g, (u) => link(u.replace(/&amp;/g, '&')));
      ul.innerHTML = (s.items || []).map((it, k) => `<li><b>${k + 1}. ${esc(it.title)}</b><br>${[it.nasa_id && 'NASA ID ' + esc(it.nasa_id), it.center && esc(it.center), it.date && esc(it.date)].filter(Boolean).join(' · ')}<br>${link(it.page)}</li>`).join('')
        || `<li>${CONFIG.fallback}</li>`;
    } catch { intro.textContent = ''; ul.innerHTML = `<li>${CONFIG.fallback}</li>`; }
    cPanel.hidden = false;
  };

  // hover tooltip
  const tip = document.getElementById('tooltip');
  bus.on('hover', (h) => {
    if (!h) { tip.classList.remove('show'); return; }
    tip.innerHTML = h.machine ? `<b>${esc(h.label)}</b><small>Click to open Cosmic Card</small>` : esc(h.label);
    tip.style.transform = `translate(${h.x + 16}px, ${h.y + 12}px)`;
    tip.classList.add('show'); tip.classList.toggle('machine', h.machine);
  });
}
