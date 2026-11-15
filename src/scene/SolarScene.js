import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import gsap from 'gsap';
import { CONFIG } from '../config.js';
import { bus } from '../core/bus.js';
import { planetTexture, cloudTexture, sunTexture, glowSprite } from './textures.js';
import { buildPlanet, LOOKS } from './planets.js';
import { loadBodyModel, loadMachineModel, placeholderBody, disposeTree } from './models.js';

const HOME_ELEVATION = THREE.MathUtils.degToRad(CONFIG.homeElevationDeg); // camera angle above the orbital plane in home view
const tmp = new THREE.Vector3();

export class SolarScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.bodies = {};         // id -> { group (moves), mesh, radius }
    this.markers = [];        // clickable machine markers
    this.pickables = [];
    this.follow = null;       // object the camera tracks while focused
    this.lastFollowPos = new THREE.Vector3();
    this.timeScale = 1;
    this.lastT = performance.now();
    this.elapsed = 0;

    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(Math.min(devicePixelRatio, 2));
    r.setSize(innerWidth, innerHeight);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.01, 4000);
    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.07, minDistance: 0.6, screenSpacePanning: true, zoomSpeed: 1.2 });
    this.camera.position.copy(this.homePos());
    this.controls.target.copy(this.homeTarget);
    this.atHome = true;

    // HTML labels that float above planets (always readable, never pixelated).
    this.labels = new CSS2DRenderer();
    this.labels.setSize(innerWidth, innerHeight);
    this.labels.domElement.className = 'label-layer';
    document.body.appendChild(this.labels.domElement);

    // Bloom at half resolution keeps the glow cheap on laptops.
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth / 2, innerHeight / 2), 0.9, 0.5, 0.82);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    // Brighter than physical so planets don't vanish into the black; the night side stays visible.
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.32));
    this.scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x332a22, 0.35));
    const sunLight = new THREE.PointLight(0xfff2dd, 4.6, 0, 0);
    this.scene.add(sunLight);

    this.#buildStars();
    this.#buildSun();
    this.#buildPlanets();
    this.#buildBelt();
    this.#bindPointer();
    addEventListener('resize', () => this.resize());
    this.controls.addEventListener('start', () => { gsap.killTweensOf(this.flyState || {}); this.atHome = false; });
  }

  // ---------- world ----------
  #buildStars() {
    const n = 7000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(900 + Math.random() * 900);
      pos.set([v.x, v.y, v.z], i * 3);
      const c = new THREE.Color().setHSL(0.55 + Math.random() * 0.15, 0.4, 0.7 + Math.random() * 0.3);
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0.9 }));
    this.scene.add(this.stars);
  }
  #buildSun() {
    // Group holds glow + label; the mesh inside is swapped for the supplied model once it loads.
    const R = CONFIG.sunRadius, group = new THREE.Group();
    const sun = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 32), new THREE.MeshBasicMaterial({ map: sunTexture(), color: 0xffffff }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite('#ffb347'), blending: THREE.AdditiveBlending, depthWrite: false }));
    glow.scale.setScalar(R * 4); group.add(glow, sun);
    sun.userData = { kind: 'planet', label: 'The Sun' };
    this.#label(group, 'Sun', '#ffb347', R + 1.5, null);
    this.scene.add(group); this.pickables.push(sun);
    this.bodies.sun = { group, mesh: sun, radius: R, label: 'The Sun' };
  }
  #buildPlanets() {
    CONFIG.planets.forEach((p, i) => {
      const pivot = new THREE.Group(); pivot.rotation.y = i * 1.7;
      const group = new THREE.Group(); group.position.x = p.distance; pivot.add(group);
      this.scene.add(pivot);
      // orbit line
      const ring = new THREE.Mesh(new THREE.RingGeometry(p.distance - 0.05, p.distance + 0.05, 256), new THREE.MeshBasicMaterial({ color: 0x6f8cff, transparent: true, opacity: 0.12, side: THREE.DoubleSide }));
      ring.rotation.x = -Math.PI / 2; this.scene.add(ring);

      let mesh, planet = null, labelH = p.radius + 1.1;
      if (p.id === 'mars') {
        mesh = placeholderBody(p.radius, '#a0522d'); mesh.userData.placeholder = true;
      } else if (LOOKS[p.id]) {
        // procedural planet: spinning sphere inside a tilt group that also holds its rings and glow
        planet = buildPlanet(this.renderer, p.id, p.radius, new THREE.Vector3(0, Math.sin(HOME_ELEVATION), Math.cos(HOME_ELEVATION)));
        mesh = planet.mesh; group.add(planet.tilt); planet.update(pivot.rotation.y);
        if (planet.ringOuter) { // keep the name tag above the top of the rings
          const ny = new THREE.Vector3(0, 1, 0).applyQuaternion(planet.worldTilt).y;
          labelH = Math.max(p.radius, planet.ringOuter * Math.sqrt(1 - ny * ny)) + 1.1;
        }
      } else {
        mesh = new THREE.Mesh(new THREE.SphereGeometry(p.radius, 64, 32), new THREE.MeshStandardMaterial({ map: planetTexture(p.id, p.color, i + 3), roughness: 0.85, emissive: 0xffffff, emissiveMap: null, emissiveIntensity: 0 }));
      }
      // Self-glow from the planet's own texture so the far side still reads as that planet.
      if (mesh.material.map && !mesh.userData.placeholder) Object.assign(mesh.material, { emissiveMap: mesh.material.map, emissiveIntensity: p.id === 'earth' ? 0.18 : 0.38 });
      mesh.userData = { ...mesh.userData, kind: 'planet', label: p.name, bodyId: p.id };
      if (!planet) group.add(mesh);
      this.pickables.push(mesh);
      this.#label(group, p.name, p.color, labelH, p.id);

      if (p.id === 'earth') {
        const clouds = new THREE.Mesh(new THREE.SphereGeometry(p.radius * 1.02, 64, 32), new THREE.MeshStandardMaterial({ map: cloudTexture(), transparent: true, depthWrite: false }));
        group.add(clouds); this.earthClouds = clouds;
        // Earthshine: a short-range light from Earth softly fills the Moon's night side (real effect),
        // so landing sites stay readable at any lunar phase. Range is too short to touch other planets.
        const earthshine = new THREE.PointLight(0xb8d4ff, 3.2, CONFIG.moonDistance * 2.2, 1); group.add(earthshine);
        const atm = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowSprite('#4aa3ff'), blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.3 }));
        atm.scale.setScalar(p.radius * 2.6); group.add(atm);
        // Moon orbits Earth; a pivot keeps the same face toward Earth (tidal locking).
        const mPivot = new THREE.Group(); group.add(mPivot);
        // the Moon's orbit line around Earth, drawn like the planets' orbits around the Sun
        const mRing = new THREE.Mesh(new THREE.RingGeometry(CONFIG.moonDistance - 0.025, CONFIG.moonDistance + 0.025, 160), new THREE.MeshBasicMaterial({ color: 0x9fb4ff, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }));
        mRing.rotation.x = -Math.PI / 2; group.add(mRing);
        const moonGroup = new THREE.Group(); moonGroup.position.x = CONFIG.moonDistance; mPivot.add(moonGroup);
        const moonMesh = placeholderBody(CONFIG.moonRadius, '#9a9a9a'); moonMesh.userData = { kind: 'planet', label: 'Moon', bodyId: 'moon', placeholder: true };
        moonGroup.add(moonMesh); this.pickables.push(moonMesh);
        this.#label(moonGroup, 'Moon', '#d8d8d8', CONFIG.moonRadius + 0.6, 'moon', true);
        this.bodies.moon = { group: moonGroup, mesh: moonMesh, radius: CONFIG.moonRadius, pivot: mPivot, label: 'Moon' };
      }
      // `frame`: how big the body looks for close-ups (rings included)
      this.bodies[p.id] = { group, mesh, radius: p.radius, pivot, period: p.period, label: p.name, planet, frame: Math.max(p.radius, (planet?.ringOuter || 0) * 0.62) };
    });
  }
  /** Clickable floating name tag. Attached to the (non-spinning) group so it stays on top. */
  #label(parent, text, color, height, bodyId, small = false) {
    const el = document.createElement('button');
    el.className = 'planet-label' + (small ? ' small' : '');
    el.innerHTML = `<i style="background:${color}"></i>${text}`;
    el.setAttribute('aria-label', `Fly to ${text}`);
    if (bodyId) el.onclick = () => bus.emit('body:select', bodyId); else el.onclick = () => bus.emit('home');
    const obj = new CSS2DObject(el); obj.position.set(0, height, 0); obj.center.set(0.5, 1);
    parent.add(obj);
    (this.labelObjs ||= []).push(obj);
  }

  /**
   * Home view that makes the outermost orbit as large as possible on screen.
   * Perspective makes the near half of the orbit project bigger, so the ellipse sits low; we fit the
   * projected *span* (not ±limits around the centre) and then slide camera+target along the view's
   * depth axis so the ellipse is centred in the free band between the header and the hint bar.
   */
  homePos() {
    const last = CONFIG.planets[CONFIG.planets.length - 1], R = last.distance + last.radius * 0.5;
    const cam = this.camera.clone(), dir = new THREE.Vector3(0, Math.sin(HOME_ELEVATION), Math.cos(HOME_ELEVATION));
    const ring = Array.from({ length: 64 }, (_, i) => new THREE.Vector3(Math.cos((i / 64) * Math.PI * 2) * R, 0, Math.sin((i / 64) * Math.PI * 2) * R));
    const { x: fx, top, bottom } = CONFIG.homeFill;
    const project = (d, tz) => {
      cam.position.copy(dir).multiplyScalar(d).add(new THREE.Vector3(0, 0, tz)); cam.lookAt(0, 0, tz);
      cam.updateMatrixWorld(); cam.updateProjectionMatrix();
      let xmax = 0, ymin = 9, ymax = -9;
      for (const v of ring) { const n = v.clone().project(cam); xmax = Math.max(xmax, Math.abs(n.x)); ymin = Math.min(ymin, n.y); ymax = Math.max(ymax, n.y); }
      return { xmax, ymin, ymax };
    };
    const centre = (top + bottom) / 2;
    const solveTz = (d) => { // slide so the projected ellipse is centred on `centre`
      let lo = -R, hi = R;
      for (let i = 0; i < 24; i++) { const mid = (lo + hi) / 2, p = project(d, mid); ((p.ymin + p.ymax) / 2 > centre) ? (hi = mid) : (lo = mid); }
      return (lo + hi) / 2;
    };
    const fits = (d) => { const tz = solveTz(d), p = project(d, tz); return p.xmax < fx && p.ymax - p.ymin < top - bottom; };
    let lo = R * 0.6, hi = R * 8;
    for (let i = 0; i < 26; i++) { const mid = (lo + hi) / 2; fits(mid) ? (hi = mid) : (lo = mid); }
    const tz = solveTz(hi);
    this.controls.maxDistance = hi * 2.5;
    this.homeTarget = new THREE.Vector3(0, 0, tz);
    return dir.multiplyScalar(hi).add(this.homeTarget);
  }

  #buildBelt() {
    const n = 2500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const a = Math.random() * Math.PI * 2, d = CONFIG.beltRange[0] + Math.random() * (CONFIG.beltRange[1] - CONFIG.beltRange[0]); pos.set([Math.cos(a) * d, (Math.random() - 0.5) * 1.5, Math.sin(a) * d], i * 3); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.belt = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.18, color: 0x9a8f80 }));
    this.scene.add(this.belt);
  }

  // Swap each placeholder/procedural body for the user's model as it lazily loads.
  async loadHeroModels(onProgress) {
    for (const id of CONFIG.modelLoadOrder) {
      const b = this.bodies[id]; if (!b || !CONFIG.models[id]) continue;
      const model = await loadBodyModel(CONFIG.models[id], b.radius, (p) => onProgress?.(id, p));
      if (!model) { bus.emit('model:missing', id); continue; }
      b.group.remove(b.mesh); disposeTree(b.mesh);
      this.pickables = this.pickables.filter((o) => o !== b.mesh);
      model.userData = { ...model.userData, kind: 'planet', label: b.label, bodyId: id === 'sun' ? null : id };
      model.traverse((o) => { if (o.isMesh) { o.userData = model.userData; this.pickables.push(o); } });
      if (id === 'earth' && this.earthClouds) {
        // Procedural clouds were only for the generated Earth; the supplied texture stands on its own.
        b.group.remove(this.earthClouds); disposeTree(this.earthClouds); this.earthClouds = null;
      }
      b.group.add(model); b.mesh = model;
      this.snapMarkersToTexture(id);
    }
  }

  /**
   * Models can ship in any orientation (the moon FBX is tilted), so instead of trusting a lat/lon
   * formula we find the vertex whose equirectangular UV matches each machine's lat/lon and put the
   * marker there. Works for any UV-mapped sphere; falls back silently if the model has no UVs.
   */
  snapMarkersToTexture(bodyId) {
    const b = this.bodies[bodyId];
    b.group.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(b.group.matrixWorld).invert();
    const targets = this.markers.filter((m) => m.parent === b.group && m.userData.latlon);
    // Extra lookups: lat0/lon0 and the north pole, used to orient tidally-locked bodies.
    const wants = [...targets.map((m) => m.userData.latlon), [0, 0], [89, 0]].map(([lat, lon]) => [(lon + 180) / 360, (lat + 90) / 180]);
    const best = wants.map(() => ({ d: Infinity }));
    b.mesh.traverse((o) => {
      if (!o.isMesh || !o.geometry.attributes.uv) return;
      const uv = o.geometry.attributes.uv.array;
      for (let i = 0, n = uv.length / 2; i < n; i++) {
        const u = uv[i * 2], v = uv[i * 2 + 1];
        for (let k = 0; k < wants.length; k++) {
          let du = Math.abs(u - wants[k][0]); du = Math.min(du, 1 - du);
          const d = du * du * Math.cos((v - 0.5) * Math.PI) ** 2 + (v - wants[k][1]) ** 2;
          if (d < best[k].d) best[k] = { d, o, i };
        }
      }
    });
    const local = (hit) => hit.o && new THREE.Vector3().fromBufferAttribute(hit.o.geometry.attributes.position, hit.i).applyMatrix4(hit.o.matrixWorld).applyMatrix4(inv);
    targets.forEach((mk, k) => {
      const p = local(best[k]); if (!p) return;
      // The probe is a 0.6-deep box centred on the marker and facing outward: lift it by half its
      // depth so its base rests on the ground (not half-sunk, not floating).
      const lift = 0.3 * mk.scale.x;
      mk.position.copy(p).setLength(p.length() + lift);
      mk.lookAt(b.group.localToWorld(mk.position.clone().multiplyScalar(2)));
    });
    // Tidal lock: Earth sits at the moon group's local -X, so rotate the body so that
    // lat0/lon0 faces -X and north points +Y. Markers are children, so they turn with it.
    const zero = local(best[wants.length - 2]), north = local(best[wants.length - 1]);
    if (bodyId === 'moon' && zero && north) {
      const a = zero.normalize(), n = north.normalize().addScaledVector(a, -north.dot(a)).normalize(), c = new THREE.Vector3().crossVectors(a, n);
      // rows map a -> -X, n -> +Y, (a x n) -> -Z  (keeps a right-handed basis)
      const R = new THREE.Matrix4().set(-a.x, -a.y, -a.z, 0, n.x, n.y, n.z, 0, -c.x, -c.y, -c.z, 0, 0, 0, 0, 1);
      b.group.quaternion.setFromRotationMatrix(R);
    }
  }

  // ---------- machines ----------
  addMachines(machines) {
    const glow = glowSprite('#7df9ff');
    const lat0Fallback = 18, lon0Fallback = -30; // no coordinates in the data: a fixed visible spot (flagged in the data-gap report)
    machines.forEach((m, i) => {
      const marker = new THREE.Group();
      // `probe` holds the machine model once it loads (see loadMachineModels); an invisible box is the click target.
      const probe = new THREE.Group();
      const pick = new THREE.Mesh(new THREE.BoxGeometry(2, 1.6, 2), new THREE.MeshBasicMaterial({ visible: false }));
      pick.position.y = 0.8; probe.add(pick);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false, color: m.body === 'mars' ? 0xffb37d : 0x7df9ff }));
      marker.add(probe, halo);
      marker.userData = { kind: 'machine', id: m.id, label: m.name, halo, probe, phase: i };
      let parent, size;
      if (m.body === 'moon' || m.body === 'mars') {
        const b = this.bodies[m.body];
        // Real lat/lon from data where available; otherwise a fixed visible spot (flagged in data-gap report).
        const lat = m.surface?.lat ?? lat0Fallback, lon = m.surface?.lon ?? lon0Fallback;
        const phi = THREE.MathUtils.degToRad(90 - lat), th = THREE.MathUtils.degToRad(lon);
        const r = b.radius * 1.02;
        marker.position.set(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
        marker.lookAt(marker.position.clone().multiplyScalar(2));
        parent = b.group; size = b.radius * 0.045;
      } else {
        // Deep-space probes roam on slow wide paths outside the planets (stylised, not real trajectories).
        const pivot = new THREE.Group(); pivot.rotation.y = i * 2.3; pivot.userData.period = CONFIG.deepProbePeriod * (1 + (i % 3) * 0.35);
        marker.position.set(30 + (i * 13) % 50, 3 + (i % 4) * 2.5, 0); pivot.add(marker); this.scene.add(pivot);
        this.deepPivots = [...(this.deepPivots || []), pivot];
        parent = null; size = 0.9;
      }
      marker.scale.setScalar(size);
      halo.scale.setScalar(2.4);
      // Surface machines stand on the ground (marker +Z points away from the planet; the old 0.6-deep
      // probe sat half below the marker, so the feet go at z = -0.3). Deep-space ones float upright, centred.
      if (parent) { probe.rotation.x = Math.PI / 2; probe.position.z = -0.3; } else probe.position.y = -0.65;
      marker.userData.surface = !!parent;
      if (parent && m.surface?.lat == null) marker.userData.latlon = [lat0Fallback, lon0Fallback]; // illustrative spot, snapped like the rest
      if (m.surface?.lat != null) {
        // Display position only: nudge west if another lander on this body is too close to click.
        let [lat, lon] = [m.surface.lat, m.surface.lon];
        const gap = CONFIG.minSurfaceMarkerGapDeg;
        while (this.markers.some((o) => o.userData.body === m.body && o.userData.latlon && Math.hypot(o.userData.latlon[0] - lat, o.userData.latlon[1] - lon) < gap)) lon -= gap;
        marker.userData.latlon = [lat, lon];
        if (lon !== m.surface.lon) {
          const phi = THREE.MathUtils.degToRad(90 - lat), th = THREE.MathUtils.degToRad(lon), r = this.bodies[m.body].radius * 1.02;
          marker.position.set(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
          marker.lookAt(marker.position.clone().multiplyScalar(2));
        }
      }
      marker.userData.body = m.body;
      // Landing-site name comes only from the data's surface.site; no name -> no label.
      if (parent && m.surface?.site) marker.userData.site = this.#siteLabel(marker, m);
      if (parent) parent.add(marker);
      this.markers.push(marker);
      marker.traverse((o) => { if (o.isMesh || o.isSprite) { o.userData.marker = marker; this.pickables.push(o); } });
    });
  }
  #siteLabel(marker, m) {
    const el = document.createElement('div'); el.className = 'site-label';
    const txt = document.createElement('span'); txt.className = 'site-txt'; txt.textContent = m.surface.site;
    if (m.surface.lat == null) { const s = document.createElement('small'); s.textContent = 'exact spot not in data'; txt.append(s); }
    const stem = document.createElement('span'); stem.className = 'site-stem';
    el.append(txt, stem);
    const obj = new CSS2DObject(el); obj.center.set(0.5, 1); // bottom-centre of the label sits on the marker
    obj.position.set(0, 0, 1.1); marker.add(obj);   // just above the lander's top
    return { obj, el, txt, lift: 0, hidden: false };
  }
  /** Fade landing-site labels with distance to their planet, hide far-side ones, and de-overlap on screen. */
  #updateSiteLabels() {
    const cam = this.camera.position, range = CONFIG.siteLabelRange;
    const w = innerWidth, h = innerHeight, STEP = 22, STEM = 14, PAD = 4;
    const vis = [];
    const n = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Vector3();
    this.markers.forEach((mk, order) => {
      const s = mk.userData.site; if (!s) return;
      const b = this.bodies[mk.userData.body];
      const d = b.group.getWorldPosition(c).distanceTo(cam) / b.radius;
      const near = THREE.MathUtils.clamp((range * 1.5 - d) / (range * 0.5), 0, 1);
      mk.getWorldPosition(p);
      const facing = n.copy(p).sub(c).normalize().dot(tmp.copy(cam).sub(p).normalize()); // >0 = this side of the planet
      const op = near * THREE.MathUtils.clamp((facing - 0.05) / 0.25, 0, 1);
      s.obj.visible = op > 0.01;
      s.el.style.opacity = op.toFixed(2);
      if (!s.obj.visible || !mk.visible) return;
      const q = p.clone().project(this.camera);
      if (q.z > 1) return;
      const rank = mk.userData.id === this.focusedMachine ? -2 : mk === this.hovered ? -1 : order;
      vis.push({ s, x: (q.x + 1) / 2 * w, y: (1 - q.y) / 2 * h, rank, bw: s.txt.offsetWidth || 120, bh: s.txt.offsetHeight || 18 });
    });
    // Higher priority first (focused > hovered > data order); others lift up a row or two, else hide.
    vis.sort((a, b) => a.rank - b.rank);
    const placed = [];
    vis.forEach((v) => {
      let ok = -1;
      for (let lift = 0; lift <= 2 && ok < 0; lift++) {
        const bottom = v.y - STEM - lift * STEP, r = { l: v.x - v.bw / 2 - PAD, r: v.x + v.bw / 2 + PAD, t: bottom - v.bh - PAD, b: bottom + PAD };
        if (!placed.some((o) => r.l < o.r && r.r > o.l && r.t < o.b && r.b > o.t)) { ok = lift; placed.push(r); }
      }
      const hide = ok < 0;
      if (!hide && ok !== v.s.lift) { v.s.lift = ok; v.s.el.style.setProperty('--lift', `${ok * STEP}px`); }
      if (hide !== v.s.hidden) { v.s.hidden = hide; v.s.el.classList.toggle('bumped', hide); }
    });
  }
  /** Put the user's lander model on every marker: detailed up close, light far away, hidden when tiny. */
  async loadMachineModels() {
    const M = CONFIG.machineModel;
    const far = await loadMachineModel(M.farUrl, M.width);
    if (!far) { // fall back to the simple built-in probe
      this.markers.forEach((mk) => { const pm = this.#probeMesh(); pm.position.y = 0.3; mk.userData.probe.add(pm); });
      bus.emit('model:missing', 'machine'); return;
    }
    const lods = this.markers.map((mk) => {
      const lod = new THREE.LOD(), s = mk.scale.x;
      lod.addLevel(far.clone(), 0); lod.addLevel(new THREE.Object3D(), s * M.hideSizes);
      mk.userData.probe.add(lod); return lod;
    });
    const near = await loadMachineModel(M.url, M.width);
    if (near) lods.forEach((lod, i) => {
      const s = this.markers[i].scale.x, farCopy = lod.levels[0].object;
      lod.clear(); lod.levels.length = 0;
      lod.addLevel(near.clone(), 0); lod.addLevel(farCopy, s * M.nearSizes); lod.addLevel(new THREE.Object3D(), s * M.hideSizes);
    });
  }
  #probeMesh() {
    const g = new THREE.Group(), gold = new THREE.MeshStandardMaterial({ color: 0xd4a537, metalness: 0.8, roughness: 0.35, emissive: 0x332200 });
    const panel = new THREE.MeshStandardMaterial({ color: 0x1d3c8f, metalness: 0.4, roughness: 0.3, emissive: 0x0a1a55 });
    g.add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.6), gold));
    const p1 = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.04, 0.45), panel); p1.position.x = 0.9; g.add(p1);
    const p2 = p1.clone(); p2.position.x = -0.9; g.add(p2);
    const dish = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.15, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0xdddddd, side: THREE.DoubleSide }));
    dish.position.y = 0.35; g.add(dish);
    return g;
  }
  setVisibleMachines(filter) {
    this.markers.forEach((mk) => (mk.visible = !filter || filter(mk.userData.id)));
  }
  markerFor(id) { return this.markers.find((m) => m.userData.id === id); }

  // ---------- camera ----------
  /** Smoothly fly to an object and keep following it while it orbits. */
  flyTo(obj, distance, { duration = 2.2, dir: forcedDir } = {}) {
    this.follow = obj; this.atHome = false;
    this.hovered = null; bus.emit('hover', null); // the old tooltip no longer points at anything
    obj.getWorldPosition(this.lastFollowPos);
    const startCam = this.camera.position.clone(), startTgt = this.controls.target.clone();
    const dir = startCam.clone().sub(this.lastFollowPos).normalize();
    if (forcedDir) dir.copy(forcedDir);
    else if (obj.userData?.surface) {
      // surface machine: approach from above the surface normal for a nice view
      dir.copy(obj.getWorldDirection(new THREE.Vector3())).add(new THREE.Vector3(0, 0.4, 0)).normalize();
    } else dir.add(new THREE.Vector3(0, 0.35, 0)).normalize();
    gsap.killTweensOf(this.flyState || {});
    const s = (this.flyState = { t: 0 });
    return new Promise((res) => gsap.to(s, {
      t: 1, duration, ease: 'power3.inOut',
      onUpdate: () => {
        const p = obj.getWorldPosition(tmp.clone());
        this.controls.target.lerpVectors(startTgt, p, s.t);
        this.camera.position.lerpVectors(startCam, p.clone().addScaledVector(dir, distance), s.t);
        this.lastFollowPos.copy(p);
      },
      onComplete: res,
    }));
  }
  focusBody(id) {
    const b = this.bodies[id]; if (!b) return;
    this.focusedMachine = null;
    let dir;
    const far = id !== 'moon' && id !== 'mars' ? 4.2 : 3.6;
    if (id !== 'moon') {
      // Approach from the sunlit side, a bit above the plane. Never derive it from the previous
      // camera spot: flying Moon -> Mars along that line can park the Moon right in front of Mars.
      const p = b.group.getWorldPosition(new THREE.Vector3()), toSun = p.clone().negate().normalize();
      const side = new THREE.Vector3(0, 1, 0).cross(toSun).normalize();
      const up = new THREE.Vector3(0, 1, 0);
      // Prefer the lit side; if another body is in the way (e.g. Earth & Moon at Mars opposition) try others.
      dir = this.#clearDir(b, (b.frame || b.radius) * far, [
        toSun.clone().multiplyScalar(0.75).add(side.clone().multiplyScalar(0.35)).add(up.clone().multiplyScalar(0.35)),
        toSun.clone().multiplyScalar(0.6).add(side.clone().multiplyScalar(-0.6)).add(up.clone().multiplyScalar(0.4)),
        side.clone().add(up.clone().multiplyScalar(0.5)),
        side.clone().negate().add(up.clone().multiplyScalar(0.5)),
        up.clone().add(toSun.clone().multiplyScalar(0.4)),
      ]);
    } else {
            const m = b.group.getWorldPosition(new THREE.Vector3());
      // Face the average landing-site direction, earthshine lights whatever the Sun does not.
      const sites = this.markers.filter((mk) => mk.parent === b.group && mk.visible);
      const avg = sites.reduce((a, mk) => a.add(mk.getWorldPosition(new THREE.Vector3()).sub(m).normalize()), new THREE.Vector3());
      const toSun = m.clone().negate().normalize();
      dir = (avg.lengthSq() ? avg.normalize() : toSun).multiplyScalar(0.9).add(toSun.multiplyScalar(0.1)).add(new THREE.Vector3(0, 0.05, 0)).normalize();
    }
    return this.flyTo(b.group, (b.frame || b.radius) * far, { dir });
  }
  /** First candidate direction whose camera spot and sight-line to the body are not blocked by another body. */
  #clearDir(target, dist, candidates) {
    const p = target.group.getWorldPosition(new THREE.Vector3());
    const others = Object.values(this.bodies).filter((o) => o !== target).map((o) => ({ c: o.group.getWorldPosition(new THREE.Vector3()), r: o.radius * 2.2 + 1 }));
    others.push({ c: new THREE.Vector3(), r: 10 }); // the Sun
    const ray = new THREE.Ray(), hitP = new THREE.Vector3();
    for (const d of candidates) {
      const dir = d.normalize(), cam = p.clone().addScaledVector(dir, dist);
      ray.set(cam, dir.clone().negate());
      const blocked = others.some(({ c, r }) => cam.distanceTo(c) < r + 2 || (ray.intersectSphere(new THREE.Sphere(c, r), hitP) && hitP.distanceTo(cam) < dist));
      if (!blocked) return dir;
    }
    return candidates[candidates.length - 1].normalize();
  }

  focusMachine(id) {
    const mk = this.markerFor(id); if (!mk) return;
    this.focusedMachine = id;
    const onBody = mk.parent !== this.scene && !this.deepPivots?.includes(mk.parent);
    return this.flyTo(mk, onBody ? this.bodies[mk.userData.body].radius * (mk.userData.body === 'moon' ? 1.6 : 1.1) : 6);
  }
  home() {
    this.follow = null; this.atHome = true; this.focusedMachine = null;
    const HOME_POS = this.homePos();
    gsap.killTweensOf(this.flyState || {});
    const s = (this.flyState = { t: 0 }), c0 = this.camera.position.clone(), t0 = this.controls.target.clone();
    gsap.to(s, { t: 1, duration: 2.2, ease: 'power3.inOut', onUpdate: () => {
      this.camera.position.lerpVectors(c0, HOME_POS, s.t); this.controls.target.lerpVectors(t0, this.homeTarget, s.t);
    } });
  }

  // ---------- picking ----------
  #bindPointer() {
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    let down = null;
    const pick = (e) => {
      ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
      ray.setFromCamera(ndc, this.camera);
      const hits = ray.intersectObjects(this.pickables.filter((o) => o.visible !== false && (!o.userData.marker || o.userData.marker.visible)), false);
      // Machines win over planets so tiny landers stay clickable.
      return hits.find((h) => h.object.userData.marker) || hits[0];
    };
    this.canvas.addEventListener('pointermove', (e) => {
      const h = pick(e);
      const mk = h?.object.userData.marker;
      if (this.hovered !== mk) {
        this.hovered = mk;
      }
      this.canvas.style.cursor = h ? 'pointer' : 'grab';
      bus.emit('hover', h ? { x: e.clientX, y: e.clientY, label: mk ? mk.userData.label : h.object.userData.label, machine: !!mk } : null);
    });
    this.canvas.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
    this.canvas.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const h = pick(e); if (!h) return;
      const mk = h.object.userData.marker;
      if (mk) bus.emit('machine:select', { id: mk.userData.id });
      else if (h.object.userData.bodyId) bus.emit('body:select', h.object.userData.bodyId);
    });
  }

  #updateLabels() {
    // Fade a label when the camera is very close to its own body (it would cover the view),
    // and hide the Moon's tag when it's too close to Earth's on screen.
    const cam = this.camera.position;
    this.labelObjs?.forEach((o) => {
      const d = o.parent.getWorldPosition(tmp).distanceTo(cam);
      const near = o.position.y * 2.2;
      o.element.style.opacity = d < near ? Math.max(0, (d - near * 0.6) / (near * 0.4)).toFixed(2) : '1';
    });
    const ml = this.labelObjs?.find((o) => o.element.classList.contains('small'));
    if (ml) { const dist = this.bodies.moon.group.getWorldPosition(tmp).distanceTo(cam); ml.visible = dist < 60; }
  }

  resize() {
    this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight); this.composer.setSize(innerWidth, innerHeight);
    this.labels.setSize(innerWidth, innerHeight);
    if (!this.atHome) { this.homePos(); return; }
    if (this.flyState && gsap.isTweening(this.flyState)) this.home(); // re-aim an in-flight "home" at the new fit
    else { this.camera.position.copy(this.homePos()); this.controls.target.copy(this.homeTarget); }
  }

  start() {
    const loop = () => {
      requestAnimationFrame(loop);
      const now = performance.now(), dt = Math.min((now - this.lastT) / 1000, 0.1); this.lastT = now;
      // Slow orbits down while focused so reading a card isn't chasing a moving target.
      const ts = this.follow ? CONFIG.focusTimeScale : 1;
      this.timeScale += (ts - this.timeScale) * 0.05;
      const k = dt * CONFIG.orbitSpeedMultiplier * this.timeScale * Math.PI * 2; // × (1/period) = radians this frame
      this.elapsed += dt;
      Object.entries(this.bodies).forEach(([id, b]) => {
        if (b.period) b.pivot.rotation.y += k / b.period;
        b.planet?.update(b.pivot.rotation.y);   // axis stays fixed in space through the orbit
        if (b.mesh.userData.mixer) { b.mesh.userData.mixer.update(dt); return; } // model's own animation (Sun)
        if (id === 'sun') { b.mesh.rotation.y += dt * 0.02; return; }
        // Moon is tidally locked (its pivot already keeps one face to Earth). Mars spins its whole
        // group so surface machines ride along with the terrain instead of sliding over it.
        if (id === 'moon') return;
        // Looking at a planet (or a lander on it)? Ease its spin to a stop so its landers stay put,
        // like the Moon's. It picks up again when you look away.
        const watched = this.follow && (this.follow === b.group || this.follow.userData?.body === id);
        b.spinK = (b.spinK ?? 1) + ((watched ? 0 : 1) - (b.spinK ?? 1)) * Math.min(1, dt * 3);
        (id === 'mars' ? b.group : b.mesh).rotation.y += dt * (CONFIG.spinSpeed[id] ?? CONFIG.spinSpeed.default) * this.timeScale * b.spinK;
      });
      if (this.bodies.moon) this.bodies.moon.pivot.rotation.y += k / CONFIG.moonPeriod;
      if (this.earthClouds) this.earthClouds.rotation.y += dt * 0.04;
      this.belt.rotation.y += k / 80;
      this.deepPivots?.forEach((p) => (p.rotation.y += k / p.userData.period));
      this.#updateLabels();
      this.#updateSiteLabels();
      this.markers.forEach((mk) => {
        const s = 2.4 + Math.sin(this.elapsed * 3 + mk.userData.phase) * 0.4 + (mk === this.hovered ? 1.4 : 0);
        mk.userData.halo.scale.setScalar(s);
        if (!mk.parent || mk.parent.parent === this.scene) mk.userData.probe.rotation.y += dt * 0.5;
      });
      // follow focused object
      if (this.follow && !(this.flyState && gsap.isTweening(this.flyState))) {
        const p = this.follow.getWorldPosition(tmp);
        const d = p.clone().sub(this.lastFollowPos);
        this.camera.position.add(d); this.controls.target.add(d); this.lastFollowPos.copy(p);
      }
      this.controls.update();
      this.composer.render();
      this.labels.render(this.scene, this.camera);
    };
    loop();
  }
}
