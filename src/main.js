import gsap from 'gsap';
import { CONFIG } from './config.js';
import { bus } from './core/bus.js';
import { store } from './core/store.js';
import { SolarScene } from './scene/SolarScene.js';
import { initHeader } from './ui/Header.js';
import { openCard, closeCard } from './ui/CosmicCard.js';
import { openTimeline, closeTimeline } from './ui/Timeline.js';
import { Ambient } from './ui/Ambient.js';
import { initAssistant } from './ui/Assistant.js';

const loaderText = document.getElementById('loader-text'), fill = document.getElementById('loader-fill');
const progress = (p, msg) => { fill.style.width = Math.round(p * 100) + '%'; if (msg) loaderText.textContent = msg; };

// Camera flights run on wall-clock time; GSAP's default lag smoothing would stall them on slow frames.
gsap.ticker.lagSmoothing(0);

async function boot() {
  try {
    progress(0.1, 'Loading mission files…');
    await store.load();
    progress(0.3, 'Building the solar system…');
    const scene = new SolarScene(document.getElementById('scene'));
    scene.addMachines(store.machines);
    scene.start();
    initHeader();
    new Ambient(document.getElementById('sound-btn'));
    initAssistant();
    progress(0.5, 'Looking for Moon & Mars models…');

    let view = 'home';
    const setView = (v) => { view = v; bus.emit('view', v); };

    bus.on('home', () => { closeCard(true); closeTimeline(true); bus.emit('panel', {}); scene.setVisibleMachines(null); scene.home(); setView('home'); });
    bus.on('body:select', (id) => {
      closeCard(true); closeTimeline(true);
      if (id === 'deepspace') { scene.setVisibleMachines(null); bus.emit('panel', { body: id }); setView(id); return; }
      if (!scene.bodies[id]) return;
      // Show only machines for this body while zoomed in.
      // Show only machines for this body while zoomed in (planets without machines keep everything visible).
      const hasData = store.bodies.some((b) => b.id === id);
      scene.setVisibleMachines(hasData ? (mid) => store.get(mid).body === id : null);
      scene.focusBody(id); bus.emit('panel', { body: hasData ? id : null }); setView(id);
    });
    bus.on('machine:select', async ({ id }) => {
      const m = store.get(id); if (!m) return;
      closeTimeline(true); closeCard(true);
      // show this machine's group (deep-space machines were left hidden after visiting the Moon or Mars)
      scene.setVisibleMachines(m.body === 'deepspace' ? null : (mid) => store.get(mid).body === m.body);
      setView(m.body);
      scene.focusMachine(id);
      setTimeout(() => openCard(m), 700);
    });
    bus.on('card:open', (m) => openCard(m));
    bus.on('timeline:open', (m) => openTimeline(m));
    addEventListener('keydown', (e) => { if (e.key === 'Escape') { closeTimeline(); closeCard(); } });

    const missing = [];
    bus.on('model:missing', (id) => missing.push(id));
    scene.loadMachineModels();   // the lander model streams in alongside the planets
    await scene.loadHeroModels((id, p) => progress(0.5 + p * 0.45, `Loading ${id} model… ${Math.round(p * 100)}%`));
    if (missing.length) console.warn(`[${CONFIG.appName}] Using placeholder spheres for: ${missing.join(', ')}. Put GLB/GLTF files in public/models/<body>/`);
    window.__cosmic = { missingModels: missing, scene };

    progress(1, 'Ready for launch!');
    setTimeout(() => document.getElementById('loader').classList.add('done'), 400);
    setTimeout(() => document.getElementById('hint').classList.add('fade'), 7000);
  } catch (err) {
    console.error(err);
    loaderText.textContent = 'Houston, we have a problem: ' + err.message;
  }
}
boot();

// Production only: keep narration clips on the device for repeat visits (public/sw.js).
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
