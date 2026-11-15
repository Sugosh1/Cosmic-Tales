import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';

const gltfLoader = new GLTFLoader();
const draco = new DRACOLoader(); draco.setDecoderPath('/draco/');
gltfLoader.setDRACOLoader(draco);
const fbxLoader = new FBXLoader();
const texLoader = new THREE.TextureLoader();

const loadTex = (url) => texLoader.loadAsync(url).then((t) => { t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; });

/**
 * Candidates are strings (GLTF/GLB with embedded textures) or objects:
 *   url        model file (.fbx / .glb / .gltf)
 *   texture    colour map applied to every mesh - overrides baked paths (several supplied models
 *              were exported with absolute Windows paths that can't resolve on the web)
 *   textureHi  higher-res map streamed in after first render
 *   unlit      self-lit (the Sun): MeshBasicMaterial, extra meshes become additive glowing shells
 *   selfGlow   0..1 emissive from the colour map so the night side isn't pitch black
 * Resolves to a group scaled to `radius` (with userData.mixer if the file has animation),
 * or null if no candidate loads (caller keeps its placeholder).
 */
export async function loadBodyModel(candidates, radius, onProgress) {
  for (const c of candidates) {
    const spec = typeof c === 'string' ? { url: c } : c;
    try {
      const head = await fetch(spec.url, { method: 'HEAD' });
      if (!head.ok || (head.headers.get('content-type') || '').includes('text/html')) continue;
      const prog = (e) => e.total && onProgress?.(e.loaded / e.total);
      const isFbx = /\.fbx$/i.test(spec.url);
      // FBX: stop the loader from requesting the broken baked texture path.
      if (isFbx && spec.texture) fbxLoader.manager.setURLModifier((u) => (/\.(jpe?g|png|tga)$/i.test(u) ? spec.texture : u));
      const [loaded, tex] = await Promise.all([
        (isFbx ? fbxLoader : gltfLoader).loadAsync(spec.url, prog),
        spec.texture ? loadTex(spec.texture) : null,
      ]);
      fbxLoader.manager.setURLModifier(undefined);
      const obj = isFbx ? loaded : loaded.scene;
      const animations = isFbx ? loaded.animations : loaded.animations;

      const mats = [];
      let meshIndex = 0;
      obj.traverse((o) => {
        if (!o.isMesh) return;
        o.geometry.computeBoundingSphere();
        if (!tex) {
          // GLB with its own embedded (e.g. WebP) texture: keep it, optionally add self-glow from it.
          [].concat(o.material).forEach((m) => {
            m.envMapIntensity = 0.6;
            if (spec.selfGlow && m.map) Object.assign(m, { emissive: new THREE.Color(0xffffff), emissiveMap: m.map, emissiveIntensity: spec.selfGlow });
          });
          return;
        }
        [].concat(o.material).forEach((m) => m.dispose?.());
        // A single (non-array) material draws the whole geometry, ignoring the FBX's multi-slot groups.
        if (spec.unlit) {
          const shell = meshIndex++ > 0;
          o.material = new THREE.MeshBasicMaterial(shell
            ? { map: tex, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }
            : { map: tex });
        } else {
          // Rough surface: relief reads from the sun's terminator, not from shine.
          o.material = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
          if (spec.selfGlow) Object.assign(o.material, { emissive: new THREE.Color(0xffffff), emissiveMap: tex, emissiveIntensity: spec.selfGlow });
        }
        mats.push(o.material);
      });

      // Drop baked cameras/lights (several supplied files ship their own camera).
      const extras = []; obj.traverse((o) => (o.isCamera || o.isLight) && extras.push(o)); extras.forEach((o) => o.removeFromParent());
      // Fit by bounding *sphere*, not box: a rotated sphere's AABB overstates its size, which made the
      // planet render smaller than `radius` and left surface markers floating above it.
      // Use the largest single mesh (the planet), so thin shells/atmospheres don't shrink the core.
      obj.updateMatrixWorld(true);
      let bs = null;
      obj.traverse((o) => { if (!o.isMesh) return; const s = o.geometry.boundingSphere.clone().applyMatrix4(o.matrixWorld); if (!bs || (spec.unlit ? s.radius < bs.radius : s.radius > bs.radius)) bs = s; });
      obj.position.sub(bs.center);
      const g = new THREE.Group(); const spin = new THREE.Group(); spin.add(obj); g.add(spin);
      if (spec.rotationY) spin.rotation.y = THREE.MathUtils.degToRad(spec.rotationY);
      g.scale.setScalar(radius / bs.radius);

      if (animations?.length && !spec.noAnimation) {
        const mixer = new THREE.AnimationMixer(obj);
        animations.forEach((clip) => mixer.clipAction(clip).play());
        g.userData.mixer = mixer;
      }
      // Progressive texture: swap in the high-res map once it arrives, then free the low-res one.
      if (spec.textureHi && mats.length) loadTex(spec.textureHi).then((hi) => { mats.forEach((m) => { m.map = hi; if (m.emissiveMap) m.emissiveMap = hi; m.needsUpdate = true; }); tex.dispose(); }).catch(() => {});
      return g;
    } catch (e) { console.warn('Model load failed', spec.url, e); fbxLoader.manager.setURLModifier(undefined); }
  }
  return null;
}

export function placeholderBody(radius, hex) {
  // Intentionally plain: signals "model not yet supplied" instead of faking realism.
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 64, 32),
    new THREE.MeshStandardMaterial({ color: hex, roughness: 1, metalness: 0 })
  );
}

export function disposeTree(obj) {
  obj.traverse((o) => {
    o.geometry?.dispose();
    [].concat(o.material || []).forEach((m) => { Object.values(m).forEach((v) => v?.isTexture && v.dispose()); m.dispose(); });
  });
}

/**
 * The machine model (the user's Apollo Lunar Module). Returns a group whose footpads sit on y = 0,
 * centred on its footprint and scaled to `width` across, or null if the file can't be loaded.
 * There is no environment map in the scene, so very metallic parts are toned down (they would render
 * black) and get a faint self-glow so the lander still reads on a planet's night side.
 */
export async function loadMachineModel(url, width) {
  try {
    const obj = (await gltfLoader.loadAsync(url)).scene;
    const box = new THREE.Box3().setFromObject(obj), size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const k = width / Math.max(size.x, size.z);
    obj.position.set(-c.x * k, -box.min.y * k, -c.z * k); obj.scale.setScalar(k);
    obj.traverse((o) => {
      if (!o.isMesh) return;
      [].concat(o.material).forEach((m) => {
        m.metalness = Math.min(m.metalness, 0.35); m.roughness = Math.max(m.roughness, 0.4);
        m.color.multiplyScalar(0.8);                       // white panels would bloom in full sunlight
        m.emissive = m.color.clone().multiplyScalar(0.1);
      });
      o.raycast = () => {};   // clicks use the marker's light pick box, not 300k triangles
    });
    const g = new THREE.Group(); g.add(obj);
    return g;
  } catch (e) {
    console.warn('[Cosmic Tales] machine model failed to load:', url, e);
    return null;
  }
}
