// Prints the narrator's spoken script for every timeline event, for review against the data.
//   node scripts/print_narration.mjs
import { readFileSync } from 'node:fs';
import { buildScript } from '../src/narration/script.js';
const { machines } = JSON.parse(readFileSync(new URL('../public/data/machines.json', import.meta.url)));
for (const m of machines) {
  console.log(`\n=== ${m.name}`);
  m.events.forEach((e, i) => {
    console.log(`\n  [${i + 1}] ${e.title}`);
    buildScript(m, e, { isLast: i === m.events.length - 1 }).forEach((c) => console.log(`     ${c.target.padEnd(5)} ${c.text}`));
  });
}
