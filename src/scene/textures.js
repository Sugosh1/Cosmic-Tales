import * as THREE from 'three';

// Procedural canvas textures for non-hero planets (allowed exception in the brief).
// Moon & Mars are NOT generated here: they come from the user's models (see ModelLoader).
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

function noise2(w, h, seed, scale) {
  // value noise, few octaves; cheap and good enough at 512px
  const r = rng(seed), G = 64, grid = Array.from({ length: G * G }, r);
  const sm = (t) => t * t * (3 - 2 * t);
  const at = (x, y) => grid[((y % G) + G) % G * G + (((x % G) + G) % G)];
  return (x, y) => {
    let v = 0, amp = 1, tot = 0, f = scale;
    for (let o = 0; o < 4; o++) {
      const fx = (x / w) * f, fy = (y / h) * f, ix = Math.floor(fx), iy = Math.floor(fy), tx = sm(fx - ix), ty = sm(fy - iy);
      const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx, b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
      v += (a + (b - a) * ty) * amp; tot += amp; amp *= 0.5; f *= 2;
    }
    return v / tot;
  };
}

export function planetTexture(id, baseHex, seed = 1) {
  const w = 512, h = 256, c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h), base = new THREE.Color(baseHex);
  const banded = ['jupiter', 'saturn', 'uranus', 'neptune'].includes(id);
  const n = noise2(w, h, seed, banded ? 3 : 6), n2 = noise2(w, h, seed + 7, 10);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let k;
    if (banded) {
      const band = Math.sin((y / h) * Math.PI * (id === 'jupiter' ? 18 : 10) + n(x, y) * 4);
      k = 0.78 + band * (id === 'jupiter' ? 0.18 : 0.07) + (n2(x, y) - 0.5) * 0.1;
    } else k = 0.7 + (n(x, y) - 0.5) * 0.7 + (n2(x, y) - 0.5) * 0.25;
    let col = base.clone().multiplyScalar(k);
    if (id === 'earth') {
      const land = n(x, y) > 0.53, lat = Math.abs(y / h - 0.5) * 2;
      col = lat > 0.86 ? new THREE.Color('#eef4ff') : land ? new THREE.Color(0.18 + n2(x, y) * 0.2, 0.42 + n2(x, y) * 0.15, 0.17) : new THREE.Color(0.05, 0.2 + n(x, y) * 0.2, 0.55);
    }
    if (id === 'jupiter' && Math.hypot((x - w * 0.62) / 2.2, y - h * 0.64) < 13) col = new THREE.Color('#b5532c');
    const i = (y * w + x) * 4;
    img.data[i] = Math.min(255, col.r * 255); img.data[i + 1] = Math.min(255, col.g * 255); img.data[i + 2] = Math.min(255, col.b * 255); img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export function cloudTexture() {
  const w = 512, h = 256, c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h), n = noise2(w, h, 99, 8);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = Math.max(0, n(x, y) - 0.52) * 4, i = (y * w + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = Math.min(255, v * 255);
  }
  ctx.putImageData(img, 0, 0);
  return new THREE.CanvasTexture(c);
}

export function sunTexture() {
  const w = 512, h = 256, c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'), img = ctx.createImageData(w, h), n = noise2(w, h, 5, 12);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = n(x, y), i = (y * w + x) * 4;
    img.data[i] = 255; img.data[i + 1] = 150 + v * 100; img.data[i + 2] = 40 + v * 60; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function glowSprite(color = '#ffffff') {
  const s = 128, c = document.createElement('canvas'); c.width = c.height = s;
  const ctx = c.getContext('2d'), g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
  g.addColorStop(0, color); g.addColorStop(0.25, color + 'aa'); g.addColorStop(1, color + '00');
  ctx.fillStyle = g; ctx.fillRect(0, 0, s, s);
  return new THREE.CanvasTexture(c);
}
