import * as THREE from 'three';

// Procedural Mercury, Venus, Jupiter, Saturn, Uranus and Neptune - no model or image files.
// Each surface is painted once on the GPU (a fragment shader renders an equirectangular map into an
// offscreen target, which is read back into a normal mipmapped texture), so the per-frame cost is just
// a textured sphere. A small custom shader lights the day side from the Sun, keeps the night side dark,
// adds limb darkening and the shadow of the rings; a thin additive shell gives the atmosphere glow.
// Rings are a flat disc with a 1-D radial texture (bands, gaps) that receives the planet's shadow.

// ---------- noise (simplex 3D by Ashima Arts / Stefan Gustavson, MIT) ----------
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;}vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);}vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-.85373472095314*r;}
float snoise(vec3 v){const vec2 C=vec2(1./6.,1./3.);const vec4 D=vec4(0.,.5,1.,2.);vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;
i=mod289(i);vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
float n_=.142857142857;vec3 ns=n_*D.wyz-D.xzx;vec4 j=p-49.*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.*x_);
vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.-abs(x)-abs(y);vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
vec4 s0=floor(b0)*2.+1.;vec4 s1=floor(b1)*2.+1.;vec4 sh=-step(h,vec4(0.));vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m=m*m;
return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));}
float fbm(vec3 p){float v=0.,a=.5;for(int i=0;i<6;i++){v+=a*snoise(p);p=p*2.03+vec3(1.7,9.2,3.1);a*=.5;}return v;}
float fbm3(vec3 p){float v=0.,a=.5;for(int i=0;i<3;i++){v+=a*snoise(p);p=p*2.07+vec3(5.1,1.3,7.7);a*=.5;}return v;}
vec3 hash33(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
const float PI=3.14159265359;
`;

// ---------- surface painters (output: rgb = sRGB colour, a = height for bump) ----------
// Every painter gets: vec3 d (unit direction on the sphere), float lat, float lon (radians).
const PAINTERS = {
  mercury: /* glsl */ `
    // Crater field: several sizes of bowl-shaped craters with raised rims, dark floors and faint rays.
    float crater(vec3 p, float scale, float density, out float rim){
      vec3 q=p*scale, c=floor(q); float h=0.; rim=0.;
      for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++)for(int z=-1;z<=1;z++){
        vec3 cell=c+vec3(x,y,z), r=hash33(cell);
        if(r.z>density) continue;
        vec3 ctr=cell+.5+(r-.5)*.8; float rad=.18+.3*fract(r.x*7.31);
        float dd=length(q-ctr)/rad;
        if(dd<1.4){ float bowl=dd<1.?(dd*dd-1.)*.9:0.; float lip=exp(-pow((dd-1.)*5.,2.))*.55; h+=bowl+lip; rim=max(rim,lip); }
      }
      return h;
    }
    vec4 paint(vec3 d, float lat, float lon){
      float r1, r2, r3, r4;
      float h = crater(d,3.5,.35,r1)*1.0 + crater(d,8.,.45,r2)*.55 + crater(d,18.,.55,r3)*.3 + crater(d,40.,.6,r4)*.16;
      h += fbm(d*6.)*.25 + fbm(d*30.)*.08;
      float tone = .5 + fbm(d*2.5)*.18 + fbm(d*12.)*.06;        // broad albedo patches
      vec3 col = mix(vec3(.30,.27,.24), vec3(.56,.52,.47), tone);  // grey-brown, darker than the Moon
      col *= 1. + clamp(h,-.6,.6)*.28;                             // dark crater floors, bright rims
      col += vec3(.06)*max(r1,r2);                                 // fresh rims a touch brighter
      return vec4(col, clamp(.5+h*.35,0.,1.));
    }`,
  venus: /* glsl */ `
    vec4 paint(vec3 d, float lat, float lon){
      // thick cloud deck: soft swirls stretched along the latitude lines, very low contrast
      vec3 q = vec3(d.x*1.2, d.y*3.2, d.z*1.2);
      vec3 w = vec3(fbm3(q*1.3+3.), fbm3(q*1.3+7.), fbm3(q*1.3+11.));
      float s = fbm(q*2.2 + w*1.6);
      float streak = fbm(vec3(d.x*2., d.y*14., d.z*2.) + w);
      vec3 col = mix(vec3(.89,.82,.62), vec3(.98,.94,.80), .5 + s*.45);
      col = mix(col, vec3(.83,.74,.52), clamp(streak*.35,0.,.35));
      col *= .97 + .05*cos(lat*2.);
      return vec4(col, .5);
    }`,
  jupiter: /* glsl */ `
    // Belts (orange/brown) and zones (cream/white) by latitude, with wavy turbulent edges, festoons,
    // white ovals and the Great Red Spot in the southern hemisphere.
    vec3 bandCol(float l){ // l in degrees
      float a=abs(l);
      vec3 cream=vec3(.93,.88,.76), white=vec3(.97,.95,.90), orange=vec3(.80,.55,.33), brown=vec3(.58,.38,.24), tan=vec3(.82,.70,.55), polar=vec3(.62,.58,.55);
      vec3 c = white;                                              // Equatorial Zone
      c = mix(c, l>0.?brown:orange, smoothstep(6.,8.,a)*(1.-smoothstep(17.,19.5,a)));     // NEB / SEB
      c = mix(c, cream, smoothstep(17.,19.5,a)*(1.-smoothstep(24.,26.,a)));                // tropical zones
      c = mix(c, l>0.?orange:brown, smoothstep(24.,26.,a)*(1.-smoothstep(30.,32.,a)));     // temperate belts
      c = mix(c, tan, smoothstep(30.,32.,a)*(1.-smoothstep(36.,38.,a)));
      c = mix(c, orange*.9, smoothstep(36.,38.,a)*(1.-smoothstep(42.,44.,a)));
      c = mix(c, tan*.95, smoothstep(42.,46.,a));
      c = mix(c, polar, smoothstep(50.,70.,a));
      return c;
    }
    vec4 paint(vec3 d, float lat, float lon){
      float L = degrees(lat);
      vec3 q = vec3(d.x*2., d.y*9., d.z*2.);                        // zonal: features stretched east-west
      float turb = fbm(q*1.6 + vec3(fbm3(q*2.), 0., fbm3(q*2.+4.))*1.2);
      float edge = turb*2.4 + fbm3(vec3(d.x*9., d.y*30., d.z*9.))*.8; // wavy band edges (degrees)
      vec3 col = bandCol(L + edge);
      col *= .93 + fbm(vec3(d.x*6., d.y*40., d.z*6.))*.12;         // fine streaks inside the bands
      // festoons: dark blue-grey wisps on the north edge of the equatorial zone
      float fest = smoothstep(.35,.8, snoise(vec3(d.x*7., d.z*7., L*.3))) * exp(-pow((L-6.5)/2.2,2.));
      col = mix(col, vec3(.42,.40,.42), fest*.55);
      // white ovals in the southern temperate region
      for(int k=0;k<5;k++){ float lo=float(k)*1.25+.4; vec2 o=vec2((mod(lon-lo+PI,2.*PI)-PI)*cos(lat)/.045, (L+33.)/2.2);
        col = mix(col, vec3(.97,.95,.92), smoothstep(1.,.6,length(o))*.85); }
      // Great Red Spot at 22 deg S
      float dl = (mod(lon-3.6+PI,2.*PI)-PI)*cos(lat);           // east-west distance (radians on the sphere)
      vec2 g = vec2(dl/.155, (L+22.)/6.2);                         // oval, wider than tall
      float r = length(g);
      float ang = atan(g.y,g.x) + r*2.5;                           // swirl inside the storm
      vec3 red = mix(vec3(.75,.30,.18), vec3(.86,.48,.30), .5+.5*sin(ang*3.)*smoothstep(0.,1.,r));
      col = mix(col, vec3(.95,.86,.72), smoothstep(1.55,1.15,r)*(1.-smoothstep(1.15,1.,r))*.8); // pale collar ("hollow")
      col = mix(col, red, smoothstep(1.02,.85,r));
      return vec4(col, .5);
    }`,
  saturn: /* glsl */ `
    vec4 paint(vec3 d, float lat, float lon){
      float L = degrees(lat);
      vec3 q = vec3(d.x*2., d.y*10., d.z*2.);
      float wob = fbm(q*1.4)*2.0;
      float b = sin(radians(L+wob)*14.)*.5 + sin(radians(L+wob)*31.)*.25;  // soft, low-contrast bands
      vec3 gold = vec3(.88,.78,.55), pale = vec3(.95,.89,.72), deep = vec3(.78,.65,.42);
      vec3 col = mix(gold, b>0.?pale:deep, abs(b)*.6);
      col *= .96 + fbm(vec3(d.x*5., d.y*45., d.z*5.))*.06;
      col = mix(col, vec3(.70,.70,.62), smoothstep(62.,82.,L)*.55);      // greyer north pole
      col = mix(col, vec3(.86,.76,.55), smoothstep(-60.,-80.,L)*.3);
      return vec4(col, .5);
    }`,
  uranus: /* glsl */ `
    vec4 paint(vec3 d, float lat, float lon){
      float L = degrees(lat);
      vec3 col = vec3(.60,.86,.89);                                         // pale cyan / blue-green
      col = mix(col, vec3(.74,.92,.93), smoothstep(20.,75.,abs(L))*.6);    // brighter polar haze
      col *= 1. + sin(radians(L)*9. + fbm3(d*3.)*.6)*.012;                  // barely-there banding
      col *= 1. + fbm(vec3(d.x*2., d.y*8., d.z*2.))*.02;
      return vec4(col, .5);
    }`,
  neptune: /* glsl */ `
    vec4 paint(vec3 d, float lat, float lon){
      float L = degrees(lat);
      vec3 q = vec3(d.x*2., d.y*8., d.z*2.);
      float b = sin(radians(L + fbm(q)*4.)*10.);
      vec3 col = mix(vec3(.13,.29,.78), vec3(.18,.38,.88), .5+.5*b);      // deep azure
      col = mix(col, vec3(.10,.22,.62), smoothstep(55.,85.,abs(L))*.5);
      col *= .95 + fbm(vec3(d.x*4., d.y*30., d.z*4.))*.08;
      // white streaky clouds (stretched along latitude)
      float st = fbm(vec3(d.x*3., d.y*55., d.z*3.)+7.);
      float belt = exp(-pow((L+28.)/4.,2.)) + exp(-pow((L-24.)/3.,2.))*.7 + exp(-pow((L+70.)/3.,2.))*.5;
      float clouds = smoothstep(.15,.55,st) * belt * smoothstep(-.2,.5,snoise(vec3(d.x*1.6, d.z*1.6, L*.05+4.)));
      col = mix(col, vec3(.92,.96,1.), clamp(clouds,0.,1.)*.85);
      // Great Dark Spot at ~20 deg S, with a white companion cloud
      float dl = (mod(lon-1.2+PI,2.*PI)-PI)*cos(lat);
      float r = length(vec2(dl/.19, (L+20.)/6.));
      col = mix(col, vec3(.06,.12,.40), smoothstep(1.,.55,r)*.75);
      float rc = length(vec2((dl+.02)/.11, (L+27.)/1.6));
      col = mix(col, vec3(.95,.97,1.), smoothstep(1.,.3,rc)*.8);
      return vec4(col, .5);
    }`,
};

/** Paint one planet's equirectangular map on the GPU and return it as a normal mipmapped texture. */
function bakeSurface(renderer, id, w, h) {
  const rt = new THREE.WebGLRenderTarget(w, h, { depthBuffer: false });
  const mat = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `${NOISE}\n${PAINTERS[id]}\nvarying vec2 vUv;
      void main(){ float lon = vUv.x * 2. * PI, lat = (vUv.y - .5) * PI;
        // matches THREE.SphereGeometry's vertex placement for this uv
        vec3 d = vec3(-cos(lon) * cos(lat), sin(lat), sin(lon) * cos(lat));
        gl_FragColor = clamp(paint(d, lat, lon), 0., 1.); }`,
    depthTest: false, depthWrite: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat), scene = new THREE.Scene(), cam = new THREE.Camera();
  scene.add(quad);
  const prev = renderer.getRenderTarget(), prevTM = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt); renderer.render(scene, cam);
  const px = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, px);
  renderer.setRenderTarget(prev); renderer.toneMapping = prevTM;
  rt.dispose(); mat.dispose(); quad.geometry.dispose();
  const tex = new THREE.DataTexture(px, w, h, THREE.RGBAFormat);
  Object.assign(tex, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: renderer.capabilities.getMaxAnisotropy() });
  tex.needsUpdate = true;
  return tex;
}

// ---------- rings: radial profiles (radius in planet radii -> colour + opacity) ----------
const RINGS = {
  // D, C, B, Cassini Division, A (with the Encke gap), F
  saturn: { inner: 1.11, outer: 2.34, profile(r, n) {
    let a = 0, c = [0.86, 0.79, 0.64];
    if (r < 1.236) a = 0.04;
    else if (r < 1.527) { a = 0.12 + 0.08 * n + 0.05 * Math.sin(r * 160); c = [0.62, 0.56, 0.48]; }          // C ring: dim, greyish
    else if (r < 1.951) {                                                                                     // B ring: brightest, banded
      const t = (r - 1.527) / 0.424;
      a = 0.45 + 0.35 * Math.min(1, t * 2.4) + 0.1 * Math.sin(t * 40) + 0.07 * Math.sin(t * 117) + 0.08 * n;
      const k = 0.92 + 0.1 * Math.sin(t * 23); c = [0.93 * k, 0.86 * k, 0.70 * k];
    }
    else if (r < 2.025) { a = 0.03 + 0.03 * n; c = [0.40, 0.36, 0.32]; }                                    // Cassini Division
    else if (r < 2.27) {                                                                                      // A ring + Encke gap
      a = Math.abs(r - 2.214) < 0.004 ? 0.04 : 0.42 + 0.08 * Math.sin(r * 90) + 0.08 * n - Math.max(0, r - 2.2) * 2;
      c = [0.82, 0.76, 0.63];
    }
    else if (Math.abs(r - 2.326) < 0.004) a = 0.35;                                              // F ring
    return [c, a];
  } },
  // nine narrow, dark rings; epsilon (outermost) is the widest
  uranus: { inner: 1.6, outer: 2.04, profile(r) {
    const rings = [[1.637, 0.003], [1.652, 0.003], [1.666, 0.003], [1.75, 0.004], [1.786, 0.004], [1.834, 0.003], [1.863, 0.004], [1.9, 0.004], [2.0, 0.01]];
    let a = 0; for (const [rr, w] of rings) a = Math.max(a, Math.exp(-(((r - rr) / w) ** 2)) * (rr === 2 ? 0.7 : 0.42));
    return [[0.36, 0.37, 0.39], a];
  } },
  // Galle (broad, faint), Le Verrier, Lassell (sheet), Arago, Adams
  neptune: { inner: 1.6, outer: 2.6, profile(r) {
    let a = 0;
    a = Math.max(a, Math.exp(-(((r - 1.69) / 0.03) ** 2)) * 0.03);
    a = Math.max(a, Math.exp(-(((r - 2.15) / 0.004) ** 2)) * 0.13);
    if (r > 2.15 && r < 2.4) a = Math.max(a, 0.012);
    a = Math.max(a, Math.exp(-(((r - 2.4) / 0.003) ** 2)) * 0.06);
    a = Math.max(a, Math.exp(-(((r - 2.54) / 0.005) ** 2)) * 0.16);
    return [[0.55, 0.56, 0.60], a];
  } },
};
function ringTexture(id) {
  const R = RINGS[id], W = 2048, data = new Uint8Array(W * 4);
  let s = 7; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const fine = Array.from({ length: W }, rnd);
  for (let i = 0; i < W; i++) {
    const r = R.inner + (i / (W - 1)) * (R.outer - R.inner);
    // ringlets: a little smoothed random variation so the bright rings are not flat
    const n = (fine[i] + fine[Math.max(0, i - 1)] + fine[Math.min(W - 1, i + 1)]) / 3 - 0.5 + Math.sin(i * 0.37) * 0.15;
    const [c, a] = R.profile(r, n);
    const k = 1 + n * 0.12;
    data.set([c[0] * k * 255, c[1] * k * 255, c[2] * k * 255, Math.max(0, Math.min(1, a)) * 255].map((v) => Math.max(0, Math.min(255, v))), i * 4);
  }
  const tex = new THREE.DataTexture(data, W, 1, THREE.RGBAFormat);
  Object.assign(tex, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter });
  tex.needsUpdate = true;
  return tex;
}

// ---------- materials ----------
const SURFACE_VS = /* glsl */ `
  varying vec3 vPosW; varying vec3 vNormW; varying vec2 vUv;
  void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vPosW = w.xyz;
    vNormW = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const SURFACE_FS = /* glsl */ `
  uniform sampler2D map; uniform float uBump; uniform float uNight; uniform float uSun; uniform float uLimb;
  uniform float uRingShadow; uniform sampler2D uRingTex; uniform vec3 uCenter; uniform vec3 uRingNormal; uniform float uRingIn; uniform float uRingOut;
  varying vec3 vPosW; varying vec3 vNormW; varying vec2 vUv;
  void main(){
    vec4 tex = texture2D(map, vUv);
    vec3 Ng = normalize(vNormW), N = Ng;
    if (uBump > 0.) {             // bump from the height stored in the map's alpha
      vec3 sx = dFdx(vPosW), sy = dFdy(vPosW); vec3 R1 = cross(sy, N), R2 = cross(N, sx); float det = dot(sx, R1);
      vec2 dH = vec2(dFdx(tex.a), dFdy(tex.a)) * uBump;
      N = normalize(abs(det) * N - sign(det) * (dH.x * R1 + dH.y * R2));
    }
    vec3 L = normalize(-vPosW);   // the Sun sits at the origin
    vec3 V = normalize(cameraPosition - vPosW);
    float day = max(dot(N, L), 0.) * smoothstep(-.04, .12, dot(Ng, L));     // night side stays dark even with bumps
    day *= mix(1. - uLimb, 1., pow(max(dot(Ng, V), 0.), .45));              // limb darkening (gas giants)
    if (uRingShadow > 0.) {       // shadow of the rings on the planet
      float den = dot(L, uRingNormal);
      if (abs(den) > 1e-4) { float t = dot(uCenter - vPosW, uRingNormal) / den;
        if (t > 0.) { float r = length(vPosW + L * t - uCenter), s = (r - uRingIn) / (uRingOut - uRingIn);
          if (s > 0. && s < 1.) day *= 1. - texture2D(uRingTex, vec2(s, .5)).a * uRingShadow; } }
    }
    gl_FragColor = vec4(tex.rgb * (day * uSun + uNight), 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
const ATMO_FS = /* glsl */ `
  uniform vec3 uColor; uniform float uStrength; uniform float uScale;
  varying vec3 vPosW; varying vec3 vNormW; varying vec2 vUv;
  void main(){
    vec3 N = normalize(vNormW), V = normalize(cameraPosition - vPosW), L = normalize(-vPosW);
    float rim = abs(dot(N, V));
    // back-facing shell: rho = how far from the planet's centre this pixel looks (in planet radii);
    // the glow is strongest at the planet's edge (rho = 1) and fades smoothly to nothing at the shell's edge
    float rho = sqrt(max(0., 1. - rim * rim)) * uScale;
    float x = clamp((rho - 1.) / (uScale - 1.), 0., 1.);
    float a = pow(1. - x, 2.6) * (rho < 1. ? .5 : 1.);
    a *= .18 + .82 * smoothstep(-.35, .6, dot(N, L));    // brighter on the sunlit side
    gl_FragColor = vec4(uColor * a * uStrength, 1.);
  }`;
const RING_VS = /* glsl */ `
  varying vec3 vPosW; varying vec2 vUv;
  void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vPosW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const RING_FS = /* glsl */ `
  uniform sampler2D map; uniform vec3 uCenter; uniform vec3 uNormal; uniform float uPlanetR; uniform float uBright;
  varying vec3 vPosW; varying vec2 vUv;
  void main(){
    vec4 t = texture2D(map, vec2(vUv.x, .5));
    if (t.a < .003) discard;
    vec3 L = normalize(-vPosW), V = normalize(cameraPosition - vPosW);
    float sl = dot(uNormal, L), sv = dot(uNormal, V);
    float lit = (sl * sv > 0. ? 1. : .5) * (.55 + .45 * min(1., abs(sl) * 4.));   // lit face vs light shining through
    vec3 oc = vPosW - uCenter; float b = dot(oc, L);                                 // the planet's shadow on the rings
    float sh = b < 0. ? mix(.06, 1., smoothstep(uPlanetR * .96, uPlanetR * 1.04, length(oc - L * b))) : 1.;
    gl_FragColor = vec4(t.rgb * lit * sh * uBright, t.a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

// Per-planet look. tilt/azimuth: the axis leans `tilt` degrees from the orbit's "up", towards
// `azimuth` (0 = towards the home camera, 90 = to the right); the axis stays fixed in space as the planet orbits.
export const LOOKS = {
  mercury: { tex: [1024, 512], bump: 0.9, limb: 0.0, sun: 1.25, night: 0.012, tilt: 0.03, azimuth: 0 },
  venus:   { tex: [1024, 512], limb: 0.25, sun: 0.9, night: 0.02, tilt: 177, azimuth: 0, atmo: ['#fff0c2', 0.55, 1.09] },
  jupiter: { tex: [2048, 1024], limb: 0.35, sun: 0.92, night: 0.015, tilt: 3.1, azimuth: 90, flatten: 0.935, atmo: ['#f6dfb8', 0.28, 1.05] },
  saturn:  { tex: [2048, 1024], limb: 0.35, sun: 0.95, night: 0.015, tilt: 26.7, azimuth: 72, flatten: 0.902, atmo: ['#f4e1ae', 0.26, 1.05], rings: 'saturn', ringBright: 1.05, ringShadow: 0.85 },
  uranus:  { tex: [1024, 512], limb: 0.3, sun: 0.95, night: 0.02, tilt: 97.8, azimuth: 55, atmo: ['#aef3ff', 0.42, 1.06], rings: 'uranus', ringBright: 0.85, ringShadow: 0.4 },
  neptune: { tex: [1024, 512], limb: 0.35, sun: 1.35, night: 0.02, tilt: 28.3, azimuth: -60, atmo: ['#6d97ff', 0.45, 1.06], rings: 'neptune', ringBright: 0.8, ringShadow: 0.2 },
};

/**
 * Build one planet. Returns { mesh (spins), tilt (holds rings/glow, axis fixed in space), worldTilt, ringOuter, update() }.
 * `homeDir`: horizontal direction of the home camera (so `azimuth` 0 leans the pole towards it).
 */
export function buildPlanet(renderer, id, radius, homeDir = new THREE.Vector3(0, 0, 1)) {
  const look = LOOKS[id];
  const tilt = new THREE.Group();
  const map = bakeSurface(renderer, id, ...look.tex);
  const ringDef = look.rings && RINGS[look.rings];
  const ringTex = ringDef && ringTexture(look.rings);
  const uniforms = {
    map: { value: map }, uBump: { value: look.bump ? look.bump * radius * 0.02 : 0 }, uNight: { value: look.night }, uSun: { value: look.sun }, uLimb: { value: look.limb },
    uRingShadow: { value: ringDef ? look.ringShadow : 0 }, uRingTex: { value: ringTex || map }, uCenter: { value: new THREE.Vector3() },
    uRingNormal: { value: new THREE.Vector3(0, 1, 0) }, uRingIn: { value: ringDef ? ringDef.inner * radius : 0 }, uRingOut: { value: ringDef ? ringDef.outer * radius : 1 },
  };
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 96, 48), new THREE.ShaderMaterial({ uniforms, vertexShader: SURFACE_VS, fragmentShader: SURFACE_FS }));
  if (look.flatten) mesh.scale.y = look.flatten;   // gas giants bulge at the equator
  tilt.add(mesh);

  if (look.atmo) {
    const [color, strength, scale] = look.atmo;
    const shell = new THREE.Mesh(new THREE.SphereGeometry(radius * scale, 64, 32), new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength }, uScale: { value: scale } },
      vertexShader: SURFACE_VS, fragmentShader: ATMO_FS, side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    if (look.flatten) shell.scale.y = look.flatten;
    shell.raycast = () => {};
    tilt.add(shell);
  }
  let ring = null;
  if (ringDef) {
    const rin = ringDef.inner * radius, rout = ringDef.outer * radius;
    const g = new THREE.RingGeometry(rin, rout, 256, 1);
    const pos = g.attributes.position, uv = g.attributes.uv, v = new THREE.Vector3();
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (v.fromBufferAttribute(pos, k).length() - rin) / (rout - rin), 0.5);
    ring = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { map: { value: ringTex }, uCenter: uniforms.uCenter, uNormal: uniforms.uRingNormal, uPlanetR: { value: radius }, uBright: { value: look.ringBright } },
      vertexShader: RING_VS, fragmentShader: RING_FS, side: THREE.DoubleSide, transparent: true, depthWrite: false,
    }));
    ring.rotation.x = -Math.PI / 2;   // into the equatorial plane
    ring.raycast = () => {};
    tilt.add(ring);
  }

  // axis: start from "up", lean `tilt` degrees towards `azimuth` around the home camera direction
  const fwd = homeDir.clone().setY(0).normalize(), right = new THREE.Vector3(0, 1, 0).cross(fwd);
  const az = THREE.MathUtils.degToRad(look.azimuth), lean = fwd.clone().multiplyScalar(Math.cos(az)).add(right.multiplyScalar(Math.sin(az))).normalize();
  const axis = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), lean).normalize(), THREE.MathUtils.degToRad(look.tilt));
  const worldTilt = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), axis);

  const up = new THREE.Vector3();
  return {
    mesh, tilt, worldTilt, ring, ringOuter: ringDef ? ringDef.outer * radius : 0,
    /** keep the axis fixed in space while the orbit pivot turns, and feed the ring-shadow uniforms */
    update(pivotAngle) {
      tilt.quaternion.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -pivotAngle).multiply(worldTilt);
      if (ringDef) { tilt.updateWorldMatrix(true, false); tilt.getWorldPosition(uniforms.uCenter.value); uniforms.uRingNormal.value.copy(up.set(0, 1, 0).applyQuaternion(tilt.getWorldQuaternion(new THREE.Quaternion()))); }
    },
  };
}
