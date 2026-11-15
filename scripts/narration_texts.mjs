// Prints every narration line the timeline will speak (deduplicated) as JSON, for scripts/make_narration.py.
// Uses the exact same script builder as the site, so recorded audio always matches what's on screen.
import { readFileSync } from 'node:fs';
import { buildScript } from '../src/narration/script.js';
const { machines } = JSON.parse(readFileSync(new URL('../public/data/machines.json', import.meta.url)));
const texts = new Set();
for (const m of machines) m.events.forEach((e, i) => buildScript(m, e, { isLast: i === m.events.length - 1 }).forEach((c) => texts.add(c.text)));
process.stdout.write(JSON.stringify([...texts], null, 1));
