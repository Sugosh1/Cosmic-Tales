# Cosmic Tales

**Live site: https://poetic-gaufre-d6eb2a.netlify.app**

An interactive 3D tour of the solar system for students aged 10 to 17. You fly around and find real NASA machines left on the Moon, on Mars and in deep space. Each machine has a **Cosmic Card** and a **mission timeline** you can scrub through.

## Run it
```bash
npm install
npm run dev        # http://localhost:8000
npm run build      # production build in dist/
```
You need Node 18 or newer. Moon/Mars models, images and audio are all served locally, so it works offline after `npm install`.

## Tech
- **Three.js + Vite**: plain ES modules with no framework, so the bundle stays small.
- **GSAP**: camera fly-to animations and UI transitions.
- **Web Audio API**: the ambient soundtrack is generated live, so there are no audio files.
- **UnrealBloom**: the glow effect, rendered at half resolution so laptops can keep up.

## Structure
```
public/data/machines.json   <- the ONLY content source (normalised from data-raw/)
public/models/{moon,mars}/  <- GLB/GLTF or FBX (+ texture override in CONFIG.models)
public/images/              <- machine / event photos
data-raw/                   <- original files you supplied (NSSDCA pages, PDFs)
scripts/check_data.py       <- cross-checks JSON vs raw files, writes DATA_GAP_REPORT.md
src/config.js               <- app name, UI strings, stylised scale, model paths
src/core/                   <- store (data + search + image picking), event bus, prefs
src/scene/                  <- SolarScene (world, camera, picking), textures, model loader
src/ui/                     <- Header (filters/search/panels), CosmicCard, Timeline, Ambient
```
The modules talk to each other through `bus` events (`machine:select`, `body:select`, `timeline:open`, `home`, …). Future features such as a quiz, badges or narration can subscribe to these events without changing the existing modules.

## Data format (`machines.json`)
```jsonc
{
  "bodies":   [{ "id": "moon", "label": "Moon", "place": "the Moon", "icon": "🌙" }],
  "machines": [{
    "id": "apollo11-lm", "name": "…", "aliases": ["Eagle"],
    "body": "moon | mars | deepspace", "type": "Lunar lander",
    "surface": { "lat": 0.67, "lon": 23.47, "site": "…" },     // optional, places the marker
    "launch": { "date": "YYYY-MM-DD", "vehicle": "…", "site": "…" },
    "purpose": "short", "abandoned": "1969", "status": "…", "destination": "Moon", "mass": "…",
    "images": [{ "src": "/images/apollo11/eagle.jpg", "caption": "…" }],
    "source": "file it came from",
    "events": [{ "type": "launch|arrival|discovery|anomaly|milestone|end",
                 "date": "YYYY[-MM[-DD]]", "dateLabel": "optional display text",
                 "title": "…", "text": "…", "facts": { "Rocket": "…" },
                 "image": "/images/…", "caption": "…" }]
  }]
}
```
If a field is `null`, the app shows **Data not available**. Images are chosen in this order: the event's own `image`, then a *different* image from the machine's `images` for each event, then a generated placeholder.

## Add a new machine
1. Put its source file in `data-raw/` and any images in `public/images/<id>/`.
2. Add an entry to `machines.json`. Only use facts from the source file.
3. Run `python scripts/check_data.py` to refresh the gap report. The machine shows up automatically in the scene, the search, the side panels and the timeline.

## 3D models
All four hero bodies use the user's models (`CONFIG.models` in `src/config.js`):

| Body | File | Notes |
|---|---|---|
| Sun | `public/models/sun/UnstableStar.fbx` + `suncyl1.jpg` | Self-lit core plus a glowing outer layer; plays the file's own spin animation |
| Earth | `public/models/earth/Earth.fbx` | `earth_2k.jpg` shown first, then `earth_4k.jpg` (from the 8K map) |
| Moon | `public/models/moon/cinematic-moon.fbx` | `moon_2k.jpg` → `moon_4k.jpg`; turned so its near side faces Earth |
| Mars | `public/models/mars/mars.glb` | Exported from `data-raw/mars-source.blend` with Blender 5.3 (browsers can't read `.blend`) |

The textures baked into these files pointed at folders on the creators' computers, so each entry names its texture explicitly. Each landing marker is placed at the model vertex whose texture coordinates match the lander's lat/lon, so markers stay correct however the model is oriented.

To swap a model, change its entry: `{ url, texture?, textureHi?, unlit?, selfGlow? }`. GLB/GLTF files with embedded textures can be given as a plain string. Models load in `CONFIG.modelLoadOrder` (small files first).

To re-export a `.blend` file to GLB:
```bash
python3.13 -m venv bpyenv && bpyenv/bin/pip install bpy
bpyenv/bin/python -c "import bpy; bpy.ops.wm.open_mainfile(filepath='in.blend'); bpy.ops.export_scene.gltf(filepath='out.glb', export_format='GLB', export_image_format='NONE')"
```

## Narration (timeline)
The timeline has a **Listen** button that reads the current event aloud in the **Kokoro** voice
([hexgrad/kokoro](https://github.com/hexgrad/kokoro), Kokoro-82M, Apache-2.0). Lines are pre-recorded into
`public/audio/narration/` so the site needs no model download and works on any device:
```bash
bash scripts/get_kokoro.sh   # once: model + voices + tools into .kokoro/ (not deployed)
npm run narration            # re-record after editing machines.json (only new/changed lines are recorded)
npm run narration -- --voice bf_emma --force   # try another Kokoro voice
```
If a line has no recording (data changed, narration not re-run), that event falls back to the browser's built-in speech.

Loading: nothing is downloaded at page load. Opening a Cosmic Card quietly fetches that machine's first event;
the timeline fetches the shown event plus the next and previous ones, and each line fetches the next while it plays.
Clips are kept in memory (instant replays), and in production `public/sw.js` keeps them on the device for repeat visits.
Clip names change whenever a line is re-recorded, so they are served with a 1-year cache (`public/_headers` for
Netlify/Cloudflare Pages, `vercel.json` for Vercel, and the `vite preview` server); `manifest.json` is always re-checked.
- Pause / Resume (continues from the same word), ⟲ restart, ■ stop, and an **Auto-narrate** toggle.
- Browser fallback picks the most natural English voice on the device (Edge "Natural", Google, Apple Enhanced/Premium...).
- The spoken script is built only from `machines.json` by `src/narration/script.js`; review every script with `node scripts/print_narration.mjs`.
- Speed, pauses and how much the ambient sound dips are in `CONFIG.narration` (`src/config.js`).

## Planets (procedural) and the machine model
- Mercury, Venus, Jupiter, Saturn, Uranus and Neptune are built in `src/scene/planets.js` with no model or
  image files: each surface is painted once by a GPU shader at start-up, then lit by a small custom shader
  (sunlit day side, dark night side, ring shadows, thin atmosphere glow). Sizes follow the true diameter
  ratios (giants shrunk together, see the top of `src/config.js`); tilts and spin directions are real.
- Every machine marker shows the user's Apollo Lunar Module. Convert it again with
  `~/bpyenv/bin/python scripts/convert_lem.py` (Blender 5.3 `bpy`), then
  `npx @gltf-transform/cli optimize <in> <out> --compress draco --texture-compress false --simplify false`.
  Two copies: `public/models/lem/apollo_lm.glb` (close-ups, 1.06 MB) and `apollo_lm_far.glb` (136 KB);
  set `LEM_MAX_POLYS=30000` / `1200` for each. The original is kept as `data-raw/lem/apollo-lm-source.blend`.

## Installable app (PWA)
- `public/manifest.webmanifest` + `public/icons/` (made by `python3 scripts/make_icons.py`).
- `npm run build` writes `dist/sw.js` from `src/pwa/sw.template.js` (plugin in `vite.config.js`): the app
  shell and `/data` JSON are saved at install; models, photos and audio only when first used, keyed by a
  content hash so a redeploy re-downloads only changed files. Pages and data always try the network first.
  Audio Range requests (seeking) are answered from the saved copy.
- `src/pwa/register.js` registers it on built sites only (checks for a new version on every open), removes
  any worker on the dev server, and shows a small notice when something isn't saved and there's no internet.
- `public/_headers` (Netlify) and `vercel.json` keep `sw.js`, the page and the manifest uncached by browsers.

## Space Guide (chat)
A floating astronaut (drag it anywhere) opens a chat that answers questions **only** from the documents in
`data-raw/assistant/` (the user's Data.zip: 5 NASA Science PDFs + 3 NSSDCA pages).
- `python3 scripts/build_assistant.py` -> `public/data/assistant-index.json` (463 passages copied from those files).
- `src/assistant/engine.js` finds the passages that answer the question (keyword search with kid-friendly
  synonyms, question-type hints like *when / how much / who*) and replies with those exact sentences and their source.
  It never writes its own facts; questions outside the documents get a polite "I can only answer about…".
- Runs entirely in the browser: no AI service, no API key, nothing sent anywhere.
- `node scripts/test_assistant.mjs` checks 67 questions (answers, follow-ups, refusals, small talk).
- The chat shrinks back into the astronaut after 45 s without interaction (`CONFIG.assistant.idleCollapseMs`).

## Photos & sources
Photos come from the user's photo folders, one folder per machine:
```bash
python3 scripts/import_photos.py "/path/to/NASA Project"   # -> public/images/<machine-id>/NN.webp + public/data/photos.json
python3 scripts/build_sources.py                            # data-raw/SOURCES.md -> public/data/sources.json
```
- Timeline: every photo in the machine's folder crossfades every 3 s (`CONFIG.gallerySlideMs`) and loops; "All Images" opens a full-screen viewer.
- Cosmic Card: the one photo per machine that shows the machine itself (`CARD` in `import_photos.py`); machines without one keep the placeholder.
- The **Sources** button lists the entries of `SOURCES.md`.

## Orbits, labels, brightness
- Orbit `period` for each planet is in seconds (`src/config.js`), compressed so that every planet visibly moves. Use `orbitSpeedMultiplier` to speed everything up or slow it down. While the camera is focused on something, orbits slow to `focusTimeScale`.
- Floating name tags (`CSS2DRenderer`) can be clicked to fly to that body.
- On load and on window resize, the home view is fitted so the outermost orbit fills the space between the header and the hint bar (`CONFIG.homeFill`, `homeElevationDeg`). Zoom limits scale with the fitted view.
- The Moon (`moonRadius` 0.72) is about a third of Earth's size (2.1). The real ratio is 0.27.

## Stylised scale
Real distances would make the planets invisible dots, so distances are compressed and the planets are drawn larger than life. This is explained in `src/config.js`.
