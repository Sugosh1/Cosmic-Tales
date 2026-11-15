// Turns one timeline event into a spoken script for the narrator.
// STRICT DATA RULE: everything said comes from the machine/event data. This file only rephrases
// (dates, units, abbreviations, punctuation) and adds connective words; it never adds facts.
// Pure functions, no DOM: run `node scripts/print_narration.mjs` to review every script.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_ABBR = { Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', Jun: 'June', Jul: 'July', Aug: 'August', Sep: 'September', Sept: 'September', Oct: 'October', Nov: 'November', Dec: 'December' };

// Abbreviation expansions. Each expansion is taken from the source documents in data-raw/
// (NSSDCA Apollo 11 / 12 / 15 pages); "UT" is a unit, read like "km" -> "kilometres".
const ACRONYMS = {
  EASEP: 'Early Apollo Surface Experiments Package',
  ALSEP: 'Apollo Lunar Surface Experiments Package',
};

/** Split text into sentences without breaking on initials ("Neil A. Armstrong") or "Jr.". */
export function splitSentences(text) {
  const out = [];
  let start = 0;
  const re = /[.!?]["'”’)]?(?=\s+["“'‘(]?[A-Z0-9])/g;
  let m;
  while ((m = re.exec(text))) {
    const before = text.slice(start, m.index).split(/\s+/).pop() || '';
    if (/^(?:[A-Z]|Jr|Sr|Mr|Mrs|Ms|Dr|St|vs|No|approx)$/.test(before)) continue;
    out.push(text.slice(start, m.index + m[0].length).trim());
    start = m.index + m[0].length;
  }
  const rest = text.slice(start).trim();
  if (rest) out.push(rest);
  return out;
}

/** "on 16 July 1969" / "in January 2010" / "during the mission, in 1997" / "after May 2013". */
export function spokenDate(e) {
  if (e.dateLabel) {
    const l = e.dateLabel.replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept|Sep|Oct|Nov|Dec)\b\.?/g, (_, a) => MONTH_ABBR[a]);
    const during = l.match(/^during the mission \((\d{4})\)$/i);
    if (during) return `during the mission, in ${during[1]}`;
    if (/^(after|before|around|during|by|in|on)\b/i.test(l)) return l[0].toLowerCase() + l.slice(1);
    return `in ${l}`;
  }
  const [y, m, d] = (e.date || '').split('-').map(Number);
  if (!y) return '';
  if (!m) return `in ${y}`;
  if (!d) return `in ${MONTHS[m - 1]} ${y}`;
  return `on ${d} ${MONTHS[m - 1]} ${y}`;
}

/** 'Apollo 11 Lunar Module "Eagle"' -> 'the Apollo 11 Lunar Module, Eagle'. */
export function spokenName(name) {
  let n = name.replace(/\s*\([^)]*\)/g, '').replace(/&/g, 'and').trim();
  const nick = n.match(/^(.*?)\s*["“]([^"”]+)["”]\s*$/);
  if (nick) n = `${nick[1]}, ${nick[2]}`;
  if (/\b(Module|Telescope|Station|Rover|Lander|Orbiter|Probe)\b/.test(nick ? nick[1] : n)) n = 'the ' + n;
  return n;
}

const UNIT = [
  [/(\d)\s*km\/h\b/g, '$1 kilometres per hour'],
  [/(\d)\s*m\/s\b/g, '$1 metres per second'],
  [/(\d)\s*km\b/g, '$1 kilometres'],
  [/(\d)\s*kg\b/g, '$1 kilograms'],
  [/(\d)\s*cm\b/g, '$1 centimetres'],
  [/(\d)\s*mm\b/g, '$1 millimetres'],
  [/(\d)\s*m\b(?![\/\w])/g, '$1 metres'],
];
const DIR = { N: 'north', S: 'south', E: 'east', W: 'west' };

/** Make one piece of data text sound natural when spoken. `seen` tracks acronyms already expanded. */
export function speakable(s, seen = new Set()) {
  let t = String(s);
  // quotes: keep the words, drop the marks (apostrophes in words like "Moon's" stay)
  t = t.replace(/["“”]/g, '').replace(/(^|[\s(])['‘]([^'’]+)['’](?=[\s.,!?;:)]|$)/g, '$1$2');
  // year / date ranges
  t = t.replace(/\s*\((\d{4})\s*[-–]\s*(\d{4})\)/g, ', $1 to $2').replace(/(\d{4})\s*[-–]\s*(\d{4})/g, '$1 to $2');
  t = t.replace(/(\d)\s*[–—]\s*([A-Z][a-z]+ \d)/g, '$1 to $2');
  // clock times in Universal Time
  t = t.replace(/\b(\d{1,2}):(\d{2}):(\d{2})\s*UT\b/g, (_, h, m, sec) => `${+h} hours, ${+m} minutes and ${+sec} seconds, Universal Time`);
  t = t.replace(/\bUTC?\b/g, 'Universal Time');
  // temperatures, then coordinates ("22.483° N", "3.94 S")
  t = t.replace(/(^|[\s(])[-−](\d+(?:\.\d+)?)\s*°\s*C\b/g, '$1minus $2 degrees Celsius').replace(/(\d+(?:\.\d+)?)\s*°\s*C\b/g, '$1 degrees Celsius');
  t = t.replace(/(\d+(?:\.\d+)?)\s*°?\s*([NSEW])\b(?=[\s,.;)]|$)/g, (_, n, d) => `${n} degrees ${DIR[d]}`);
  t = t.replace(/(\d)\s*°/g, '$1 degrees');
  t = t.replace(/\s*×\s*/g, ' by ');
  UNIT.forEach(([re, rep]) => (t = t.replace(re, rep)));
  t = t.replace(/\b1 (kilo|centi|milli)?metres\b/g, '1 $1metre').replace(/\b1 kilograms\b/g, '1 kilogram');
  // abbreviations and names that speech engines stumble over
  Object.entries(ACRONYMS).forEach(([ab, full]) => {
    t = t.replace(new RegExp(`\\b${ab}( science package)?\\b`, 'g'), (all) => {
      if (seen.has(ab)) return all.replace(' science package', ' package');
      seen.add(ab); return full;
    });
  });
  t = t.replace(/\bJr\./g, 'Junior').replace(/\bvs\.?(?=\s)/g, 'versus').replace(/\bAC-(\d+)/g, 'A C $1')
    .replace(/\bK2\b/g, 'K 2').replace(/\bTV\b/g, 'T V').replace(/\bKepler-(\d+)/g, 'Kepler $1')
    .replace(/\bDelta II\b/g, 'Delta 2').replace(/\bTitan IIIE-/g, 'Titan 3 E ')
    // rocket model numbers are said in pairs: "Delta 7925-8" -> "Delta 79 25 dash 8"
    .replace(/\b(Delta (?:2 )?)(\d{2})(\d{2})(?:-(\d+))?\b/g, (_, d, a, b, c) => `${d}${a} ${b}${c ? ' dash ' + c : ''}`);
  // symbols
  t = t.replace(/\s*&\s*/g, ' and ').replace(/\s*\+\s*/g, ' and ').replace(/\s*=\s*/g, ' equals ').replace(/(\d)\s*%/g, '$1 percent');
  // remaining parentheses become a spoken aside; dashes become pauses
  t = t.replace(/\s*\(([^)]+)\)/g, ', $1,').replace(/\s+[-–—]\s+/g, ', ');
  t = t.replace(/:\s+/g, ', ').replace(/\s*,\s*([,.!?])/g, '$1').replace(/,\s*$/, '').replace(/\s{2,}/g, ' ').trim();
  return t;
}

const lc = (v) => v.charAt(0).toLowerCase() + v.slice(1);
const andList = (v) => v.replace(/,\s*([^,]+)$/, ' and $1');
const end = (s) => (/[.!?]$/.test(s) ? s : s + '.');

// Each fact key becomes a sentence. Templates only connect the key to its value - no new information.
const FACT = {
  'Rocket': (v) => `The rocket was the ${v}`,
  'Launch site': (v) => `It launched from ${v}`,
  'Mass': (v) => `Its mass was ${v}`,
  'Landing site': (v) => `The landing site was ${v}`,
  'Crew': (v) => `The crew were ${andList(v.replace(/,\s*Jr\./g, ' Jr.'))}`,
  'Samples': (v) => (/^\d+$/.test(v) ? `There were ${v} samples` : `The samples weighed ${v}`),
  'Distance walked': (v) => `They walked ${v}`,
  'Time on surface': (v) => `It spent ${v} on the surface`,
  'Left behind': (v) => `The ${lc(v)} was left behind`,
  'Instrument': (v) => `The instrument was the ${v}`,
  'What broke': (v) => `The part that broke was the ${v}`,
  'Surveyor parts': (v) => `They brought back ${v} of Surveyor parts`,
  'Impact point': (v) => `The impact point was ${v}`,
  'First traverse': (v) => `The first drive went ${v}`,
  'Total samples': (v) => `The samples came to ${v} in total`,
  'Total driven': (v) => `The total distance driven was ${v}`,
  'Airbag size': (v) => `The airbag size was ${v}`,
  'First': (v) => `It was the ${lc(v)}`,
  'Rover mass': (v) => `The rover's mass was ${v}`,
  'Named after': (v) => `It was named after ${v}`,
  'Rock analyses': (v) => `There were ${v} rock analyses`,
  'Big idea': (v) => `Here's the big idea. ${v}`,
  'Lander images': (v) => `There were ${v} lander images`,
  'Rover images': (v) => `There were ${v} rover images`,
  'Mirror': (v) => `The mirror measured ${v}`,
  'Target': (v) => `Its target was the ${lc(v)}`,
  'Planets': (v) => (/^\d+$/.test(v) ? `That's ${v} planets` : `The planets were ${v}`),
  'Stars surveyed': (v) => `It surveyed ${v} stars`,
  'Wheels needed': (v) => `It needed ${v} wheels`,
  'Wheels left': (v) => `It had ${v} left`,
  'Campaigns': (v) => `There were ${v} campaigns`,
  'Legacy': (v) => `As for its legacy, it ${lc(v)}`,
  'Bounce 1': (v) => `The first bounce was ${v}`,
  'Bounce 2': (v) => `The second bounce was ${v}`,
  'Pictures sent': (v) => `It sent ${v} pictures`,
  'Trenches dug': (v) => `It dug ${v} trenches`,
  'Soil strength': (v) => `The soil strength was ${v}`,
  'Mission length': (v) => `The mission ran from ${v}`,
  'Time on the Moon before visit': (v) => `It had been on the Moon for ${v} before the visit`,
  'First orbit': (v) => `Its first orbit was ${v}`,
  'New target': (v) => `The new target was ${v}`,
  'Temperature': (v) => (/\bto\b/.test(v) ? `Temperatures ranged from ${v}` : `The temperature was ${v}`),
  'Organics found': (v) => (/^no$/i.test(v) ? 'No organics were found' : `Organics found: ${v}`),
  'Orbits': (v) => `It completed ${v} orbits`,
  'Cause': (v) => `The cause was a ${lc(v)}`,
  'Closest approach': (v) => `The closest approach was ${v}`,
  'Flyby length': (v) => `The flyby lasted ${v}`,
  'Delay': (v) => `The delay was ${v}`,
  'Distance': (v) => `The distance was ${v}`,
  'Orbit': (v) => `Its orbit was ${v}`,
  'Landing speed': (v) => `The landing speed was ${v}`,
  'Photos on the way down': (v) => `It took ${v} photos on the way down`,
  'Images': (v) => `It sent back ${v} images`,
};

const NUMWORD = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10' };
const tokens = (s) => new Set(String(s).toLowerCase().replace(/[^\w\s.]/g, ' ').replace(/,(?=\d)/g, '').split(/\s+/)
  .map((w) => NUMWORD[w] || w.replace(/\.$/, '')).filter((w) => w && !['about', 'the', 'a', 'of', 'and', 'more', 'than', 'm', 'km', 'kg', 'high'].includes(w)));
/** Skip a fact that just repeats what the event text already said. */
const alreadySaid = (value, spoken) => { const v = tokens(value), s = tokens(spoken); return v.size > 0 && [...v].every((w) => s.has(w)); };

const INTRO = {
  launch: (n, d) => `Launch day for ${n}, ${d}.`,
  arrival: (n, d) => `Arrival time for ${n}, ${d}.`,
  discovery: (n, d) => `A discovery for ${n}, ${d}.`,
  anomaly: (n, d) => `Uh-oh! A tricky moment for ${n}, ${d}.`,
  milestone: (n, d) => `A milestone for ${n}, ${d}.`,
  end: (n, d, last) => (last ? `The final chapter for ${n}, ${d}.` : `A mission ending for ${n}, ${d}.`),
};

/**
 * Build the spoken script for one event.
 * Returns chunks [{ text, target, pause }]; `target` names the on-screen element to highlight
 * ('time' | 'title' | 's<i>' text sentence | 'f<i>' fact row), `pause` is the gap after it (ms).
 */
export function buildScript(machine, ev, { isLast = false, sentencePause = 280, introPause = 500 } = {}) {
  const seen = new Set(), chunks = [];
  const name = spokenName(machine.name), date = spokenDate(ev);
  const intro = (INTRO[ev.type] || INTRO.milestone)(name, date, isLast).replace(/, \./, '.');
  chunks.push({ text: intro, target: 'time', pause: introPause });
  if (ev.title) chunks.push({ text: end(speakable(ev.title, seen)), target: 'title', pause: introPause });
  splitSentences(ev.text || '').forEach((s, i) => chunks.push({ text: end(speakable(s, seen)), target: `s${i}`, pause: sentencePause }));
  const said = `${ev.title || ''} ${ev.text || ''}`;
  Object.entries(ev.facts || {}).forEach(([k, v], i) => {
    if (v == null || v === '' || alreadySaid(v, said)) return;
    const raw = (FACT[k] || ((x) => `${k}: ${x}`))(String(v));
    chunks.push({ text: end(speakable(raw, seen)), target: `f${i}`, pause: sentencePause });
  });
  // Browsers cut off long utterances: split anything long at a comma near the middle.
  return chunks.flatMap((c) => {
    if (c.text.length <= 180) return [c];
    const mid = c.text.indexOf(', ', c.text.length / 2 - 30);
    return mid > 0 ? [{ ...c, text: c.text.slice(0, mid + 1), pause: 120 }, { ...c, text: c.text.slice(mid + 2) }] : [c];
  });
}
