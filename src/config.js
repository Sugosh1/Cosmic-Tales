// Single place for branding, UI strings and scene tuning.

// Planet sizes: diameter relative to Earth (Earth = 1). Mercury and Venus use the true ratio against
// Earth's on-screen size. The four giants keep their true ratios to EACH OTHER but are shrunk together
// so Jupiter stays a little smaller than the Sun; Uranus and Neptune remain bigger than Earth.
const EARTH_R = 2.1;
const GIANT_SHRINK = 0.268;
const SIZE = { mercury: 0.38, venus: 0.95, jupiter: 11.2, saturn: 9.45, uranus: 4.0, neptune: 3.9 };
const rOf = (id) => +(EARTH_R * SIZE[id] * (SIZE[id] > 2 ? GIANT_SHRINK : 1)).toFixed(3);

export const CONFIG = {
  appName: 'Cosmic Tales',
  dataUrl: '/data/machines.json',
  photosUrl: '/data/photos.json',
  sourcesUrl: '/data/sources.json',
  nasaLinksUrl: '/data/nasa-links.json',
  sourcesTop: [{ label: '3D models of planets', url: 'https://sketchfab.com/' }],   // first lines of the Resources list   // official NASA page per machine (timeline 'Detailed info' button)
  gallerySlideMs: 3000,   // timeline photo slideshow: time per photo

  // Space Guide chat (src/ui/Assistant.js). Answers only from public/data/assistant-index.json,
  // which scripts/build_assistant.py builds from the user's Data.zip documents.
  assistant: {
    indexUrl: '/data/assistant-index.json',
    idleCollapseMs: 45000,   // shrink back into the astronaut after this long without any interaction
    suggestions: [
      'When did Apollo 11 land on the Moon?', 'How did Mars Pathfinder land?', 'How does Kepler find planets?',
      'Who flew the Apollo 12 lander?', 'What was the Moon soil like?', 'Why did Viking 1 stop working?',
      'Which spacecraft landed on an asteroid?', 'What did Pathfinder find about water?', 'How far did Apollo 15 drive?',
    ],
  },
  fallback: 'Data not available',

  // Header destination buttons: background picture per body id (Moon/Mars are crops of the
  // supplied surface maps; Deep Space is a generated starfield). Missing entry = plain glass.
  bodyImages: {
    moon: '/images/ui/moon-chip.webp',
    mars: '/images/ui/mars-chip.webp',
    deepspace: '/images/ui/deepspace-chip.webp',
  },

  // User-supplied models. Each entry is tried in order; if none loads, a plain placeholder sphere is shown.
  // 8K source textures are served as 2K (instant) + 4K (streamed) copies for laptop-friendly loading.
  // Markers are snapped to each texture's lat/lon after load (SolarScene.snapMarkersToTexture).
  models: {
    sun: [{ url: '/models/sun/UnstableStar.fbx', texture: '/models/sun/suncyl1.jpg', unlit: true }],
    // Optimised GLBs (Draco mesh + WebP texture, made with gltf-transform). Older FBX setups kept as fallbacks.
    earth: [
      { url: '/models/earth/earth_optimized.glb', selfGlow: 0.16 },
      { url: '/models/earth/Earth.fbx', texture: '/models/earth/earth_2k.jpg', textureHi: '/models/earth/earth_4k.jpg', selfGlow: 0.16 },
    ],
    moon: [
      { url: '/models/moon/moon_optimized.glb' },
      { url: '/models/moon/cinematic-moon.fbx', texture: '/models/moon/moon_2k.jpg', textureHi: '/models/moon/moon_4k.jpg' },
      '/models/moon/scene.gltf', '/models/moon/scene.glb', '/models/moon/moon.glb',
    ],
    // mars.glb was exported from the supplied .blend (data-raw/mars-source.blend) with Blender 5.3.
    mars: [
      // noAnimation: the file's own fast spin (one turn per ~10 s) is ignored; Mars spins with the scene instead,
      // so landers stay on their sites.
      { url: '/models/mars/mars.glb', texture: '/models/mars/mars_2k.jpg', textureHi: '/models/mars/mars_4k.jpg', selfGlow: 0.3, noAnimation: true },
      '/models/mars/scene.gltf', '/models/mars/scene.glb',
    ],
  },
  // Every machine marker uses the user's Apollo Lunar Module (converted from the supplied .blend by
  // scripts/convert_lem.py): a detailed copy for close-ups and a light one when it is small on screen.
  machineModel: { url: '/models/lem/apollo_lm.glb', farUrl: '/models/lem/apollo_lm_far.glb', width: 1.9, nearSizes: 13, hideSizes: 200 },   // detailed copy when over ~120 px tall; under ~8 px only the glow shows
  // Load order: small files first so the scene looks complete fast; the Moon (largest) comes last.
  modelLoadOrder: ['sun', 'earth', 'mars', 'moon'],

  strings: {
    next: 'Timeline ▶',
    close: 'Close',
    detailedInfo: 'Detailed info',
    backToCard: '◀ Card',
    play: 'Play',
    pause: 'Pause',
    tapToListen: 'Tap Play to hear the story',
    narrListen: 'Listen',
    narrPause: 'Pause',
    narrResume: 'Resume',
    noSpeech: 'Narration isn’t available in this browser.',
    speechFailed: 'Narration couldn’t start on this device.',
    noResults: 'No machines found',
    placeholderModel: 'Model coming soon',
  },

  // STYLISED SCALE: true distances would make planets invisible pixels (Neptune is ~4.5 billion km
  // away, Earth is 12,742 km wide). We compress distances roughly logarithmically and inflate radii
  // so every body is visible and clickable at once. Moon & Mars are deliberately oversized as the stars.
  planets: [
    // color also tints the label dot. Layout is compact so the home view fills a laptop screen.
    // Mercury, Venus and the giants are procedural (src/scene/planets.js); Earth and Mars are the user's models.
    // Outer distances leave room for Saturn's wide rings (2.34 x its radius).
    { id: 'mercury', name: 'Mercury', radius: rOf('mercury'), distance: 12, period: 16, color: '#9c8f86' },
    { id: 'venus', name: 'Venus', radius: rOf('venus'), distance: 17.5, period: 26, color: '#e3c27a' },
    { id: 'earth', name: 'Earth', radius: EARTH_R, distance: 24.5, period: 40, color: '#3a79d6', moon: true },
    { id: 'mars', name: 'Mars', radius: 2.4, distance: 34, period: 60, color: '#c1440e' },
    { id: 'jupiter', name: 'Jupiter', radius: rOf('jupiter'), distance: 50, period: 100, color: '#d2a46c' },
    { id: 'saturn', name: 'Saturn', radius: rOf('saturn'), distance: 72, period: 140, color: '#e6cf98' },
    { id: 'uranus', name: 'Uranus', radius: rOf('uranus'), distance: 90, period: 190, color: '#9fe3e8' },
    { id: 'neptune', name: 'Neptune', radius: rOf('neptune'), distance: 103, period: 240, color: '#4566d6' },
  ],
  sunRadius: 6.6,
  beltRange: [38, 42],     // asteroid belt between Mars and Jupiter
  moonRadius: 0.72,        // ~1/3 of Earth so it no longer looks Earth-sized (real ratio is 0.27)
  moonDistance: 4.6,
  homeElevationDeg: 30,    // camera tilt above the orbital plane in the home view
  // Screen band (normalised -1..1) the outermost orbit may fill: below the header, above the hint bar.
  homeFill: { x: 0.9, top: 0.8, bottom: -0.86 },
  // Orbit `period` above is in SECONDS (stylised). Real ratios (Neptune = 165 Earth years) would make
  // outer planets look frozen, so periods are compressed but keep the inner-fast / outer-slow order.
  orbitSpeedMultiplier: 1,
  moonPeriod: 14,          // seconds per Moon orbit around Earth
  deepProbePeriod: 150,    // seconds per lap for deep-space probes
  focusTimeScale: 0.12,
  // Planet self-rotation speed (radians per second). Mars is a little slower so its landers are easy to follow.
  // Stylised but in the right order: Jupiter & Saturn spin fastest, Mercury and Venus barely turn
  // (Venus turns backwards because its axis is flipped, 177 deg).
  spinSpeed: { default: 0.15, mars: 0.1, mercury: 0.025, venus: 0.012, jupiter: 0.36, saturn: 0.33, uranus: 0.21, neptune: 0.22 },    // orbits slow to this fraction while the camera is focused on something
  minSurfaceMarkerGapDeg: 6,
  // Landing-site labels appear when the camera is within this many planet-radii of the Moon/Mars
  // centre (fully shown inside it, faded out by 1.5x it). Moon/Mars close-ups sit at ~3.6 radii.
  siteLabelRange: 5, // landers closer than this (e.g. Surveyor 3 & Apollo 12, 180 m apart) are nudged apart for clicking
  // Timeline narration (browser text-to-speech). Slightly slow for young listeners.
  narration: {
    recordingsUrl: '/audio/narration/manifest.json', // Kokoro recordings (npm run narration)
    rate: 0.92,              // browser-voice fallback speed (1 = normal); Kokoro speed is set when recording
    pitch: 1.0,
    sentencePauseMs: 280,    // gap between sentences
    introPauseMs: 500,       // longer gap after the intro line and the title
    ambientDuck: 0.25,       // ambient volume while narrating (share of normal)
    autoNarrateDelayMs: 650, // after the user moves the slider, wait this long before reading the new event
    nextEventDelayMs: 1200,  // gap between the end of one event's narration and the next slide
    slideInDelayMs: 450,     // let the new slide animate in before its narration starts
    silentSlideMs: 4200,     // time per slide when no voice is available
  },

  eventLabels: {
    launch: 'Launch', arrival: 'Arrival', discovery: 'Discovery', anomaly: 'Anomaly',
    milestone: 'Milestone', end: 'Mission end',
  },
};
