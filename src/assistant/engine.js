// Cosmic Tales assistant: a retrieval-only question answerer over the user's mission documents.
// It never writes new facts: every answer is passages copied from the index (built from Data.zip by
// scripts/build_assistant.py), with the document named. Questions the documents don't cover get a
// polite "I only know about…" reply. Pure functions - no DOM - so it can be tested in Node.

const STOP = new Set(('a an the and or but of to in on at by for from with about into over under as is are was were be been being am do does did done ' +
  'have has had having it its it\'s this that these those there here then than so such very can could would should will shall may might must ' +
  'i me my we our you your he him his she her they them their what which who whom whose when where why how much many tell know please ' +
  'explain describe say said give show let us any some all also just like get got make made one ever really kind sort thing things lot ' +
  'happened happen happens mean means sometimes something someone did doing go goes went use used').split(/\s+/));
// words that alone don't make a question about the missions ("what is the biggest thing in the world?")
const GENERIC = new Set('first last biggest largest smallest best most long big small new old time year years day days world people way part'.split(' '));

// Query expansion: a kid's word -> words the documents use (weight 0.6 of an exact match).
const SYN = {
  weigh: ['mass', 'kilogram', 'pound'], weight: ['mass', 'kilogram', 'pound'], heavy: ['mass', 'kilogram', 'pound'], mass: ['kilogram', 'pound'],
  launch: ['launch', 'launched', 'liftoff'], liftoff: ['launch'], takeoff: ['launch'], blast: ['launch'], start: ['launch', 'began'],
  land: ['landed', 'landing', 'touchdown', 'touched', 'settled'], landing: ['landed', 'touchdown', 'touched'], touchdown: ['landed', 'touched'],
  crew: ['astronaut', 'commander', 'pilot'], astronaut: ['crew', 'commander', 'pilot'], fly: ['flew', 'pilot', 'commander'], flew: ['pilot', 'commander'],
  rocket: ['vehicle', 'saturn', 'delta', 'titan', 'atlas', 'centaur'], where: [], site: ['region', 'latitude', 'longitude'],
  end: ['ended', 'stopped', 'shut', 'retired', 'last', 'terminated'], die: ['ended', 'stopped', 'last', 'shut', 'retired'], stop: ['stopped', 'shut', 'ended'],
  finish: ['ended', 'stopped', 'retired'], retire: ['retired'], broke: ['damaged', 'lost', 'malfunction'], break: ['damaged', 'lost', 'malfunction'],
  picture: ['image', 'photo', 'photograph', 'television'], photo: ['image', 'photograph', 'picture'], image: ['photo', 'picture', 'photograph'], camera: ['television', 'imaging', 'image'],
  planet: ['exoplanet'], exoplanet: ['planet'], size: ['diameter', 'meter', 'feet'], big: ['diameter', 'size'], wide: ['diameter'],
  fast: ['speed', 'mph'], speed: ['mph', 'per'], cold: ['temperature'], hot: ['temperature'], temperature: ['cold'],
  rover: ['sojourner', 'roving'], buggy: ['roving', 'rover'], car: ['roving', 'rover'], robot: ['rover', 'lander', 'spacecraft'],
  dig: ['sampler', 'trench', 'scoop'], scoop: ['sampler', 'trench', 'arm'], soil: ['sample', 'rock', 'sand'], rock: ['sample', 'soil'],
  life: ['biological', 'organic'], water: ['ice', 'flood', 'wet'], power: ['battery', 'solar', 'generator', 'rtg'], electricity: ['power', 'battery', 'solar'],
  bounce: ['bounced'], quake: ['seismic', 'seismometer', 'moonquake'], moonquake: ['seismic', 'seismometer'], earthquake: ['seismic', 'seismometer'],
  asteroid: ['eros', 'mathilde'], star: ['stellar', 'stars'], telescope: ['kepler', 'mirror'], mirror: ['telescope'], instrument: ['experiment', 'spectrometer', 'camera'],
  experiment: ['instrument', 'alsep', 'easep'], walk: ['moonwalk', 'eva', 'traverse', 'stepped'], moonwalk: ['eva', 'walk', 'stepped'],
  moon: ['lunar'], lunar: ['moon'], mars: ['martian'], martian: ['mars'], earth: ['earth'],
  find: ['discover', 'detect', 'found', 'finding', 'evidence', 'suggest'], discover: ['found', 'detect', 'finding'], found: ['discover', 'detect'],
  bring: ['collect', 'return', 'brought'], back: ['return'], collect: ['brought', 'return'], send: ['sent', 'transmit', 'return'], sent: ['transmit', 'return'],
  stay: ['spend', 'spent', 'remain'], long: ['hour', 'minute', 'day', 'duration'], drive: ['drove', 'driven', 'traverse', 'cover', 'roving'], far: ['distance', 'traverse', 'cover', 'km'],
  watch: ['monitor', 'stare', 'observ', 'survey'], look: ['observ', 'imag', 'monitor'], quiet: ['last', 'contact', 'succumb', 'stopped', 'silence'], silent: ['last', 'contact', 'stopped'],
  work: ['operat', 'function'], working: ['operat'], name: ['named', 'renam', 'honor'], called: ['named'], after: ['honor'],
  heat: ['temperature'], money: ['cost'], price: ['cost'], wheel: ['wheel'], fuel: ['propellant'], gas: ['propellant'],
  renamed: ['named', 'name', 'honor'], called: ['named', 'name', 'alternate'], nickname: ['named', 'name', 'alternate'],
  command: ['csm'], module: ['lm', 'csm'], pilot: ['piloted', 'pilot'], piloted: ['pilot'], save: ['rescue', 'clever', 'scheme', 'lease'],
  carry: ['carried', 'instrument', 'consisted'], instrument: ['experiment', 'spectrometer', 'camera', 'imaging', 'seismometer'],
};
// look synonyms up by stem, whatever form the table above was written in
const SYNS = new Map();
for (const [k, vs] of Object.entries(SYN)) { const key = stem(k); SYNS.set(key, [...new Set([...(SYNS.get(key) || []), ...vs.map(stem)])].filter((v) => v !== key)); }
const syn = (t) => SYNS.get(t) || [];
// verbs that carry little meaning on their own: they count half when ranking
const LIGHT = new Set('look see take carry keep put show give come leave help do make get have need'.split(' ').map((w) => stem(w)));
// extra words implied by the kind of question (count only for ranking, not for "is this in my documents")
const TYPE_TERMS = { where: ['site', 'region', 'locat', 'area', 'planitia', 'vallis', 'mare'], who: ['astronaut', 'commander', 'pilot', 'named'], how: ['using'] };
const NUMWORD = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', fifteen: '15' };

export function stem(w) {
  for (let k = 0; k < 2; k++) w = stem1(w);   // twice: "findings" -> "finding" -> "find"
  return w;
}
function stem1(w) {
  w = w.replace(/'s$/, '');
  // after cutting -ing/-ed: "stopp" -> "stop", "nam" -> "name" (as in the Porter stemmer)
  const tidy = (x) => (/([^aeioulsz])\1$/.test(x) ? x.slice(0, -1) : x.length <= 4 && /(^|[^aeiou])[aeiou][^aeiouwxy]$/.test(x) ? x + 'e' : x);
  if (w.length > 5 && w.endsWith('ing')) w = tidy(w.slice(0, -3));
  else if (w.length > 4 && w.endsWith('ied')) w = w.slice(0, -3) + 'y';
  else if (w.length > 4 && w.endsWith('ed') && !w.endsWith('eed')) w = tidy(w.slice(0, -2));
  else if (w.length > 4 && w.endsWith('ies')) w = w.slice(0, -3) + 'y';
  else if (w.length > 3 && w.endsWith('es') && /(ss|x|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('us')) w = w.slice(0, -1);
  return w;
}
export const words = (s) => (String(s).toLowerCase().replace(/[’']/g, "'").match(/[a-z0-9]+(?:'[a-z]+)?/g) || []).map((w) => NUMWORD[w] || w);
const toks = (s) => words(s).map(stem);

// Machines the documents cover, and the names a visitor might use for each (from the documents' own
// titles and "Alternate names" lines, plus the obvious short forms).
// [doc, names of the machine itself, related words that only point at its document]
const ALIASES = [
  [0, ['apollo 11', 'eagle', 'lm-5', 'lm 5', 'apollo 11 lunar module'], ['easep', 'armstrong', 'aldrin', 'tranquility', 'tranquilitatis', 'collins']],
  [1, ['apollo 12', 'intrepid', 'lem 12', 'lm-6', 'lm 6', 'apollo 12 lunar module'], ['conrad', 'bean', 'gordon']],
  [2, ['apollo 15', 'falcon', 'lem 15', 'lm-10', 'lm 10', 'apollo 15 lunar module'], ['scott', 'irwin', 'hadley', 'lunar roving vehicle', 'lrv']],
  [3, ['surveyor 3', 'surveyor iii', 'surveyor-c', 'surveyor c', 'surveyor'], []],
  [4, ['mars pathfinder', 'pathfinder'], ['sojourner', 'carl sagan memorial station', 'ares vallis', 'airbag', 'airbags']],
  [5, ['viking 1', 'viking i', 'viking-b', 'viking lander 1', 'viking'], ['thomas mutch', 'chryse']],
  [6, ['kepler', 'kepler space telescope'], ['k2', 'k 2', 'tess']],
  [7, ['near shoemaker', 'near-shoemaker', 'near earth asteroid rendezvous'], ['shoemaker', 'eros', 'mathilde']],
];
const PROGRAMS = /\b(apollo|surveyor|viking|mariner|pioneer|voyager|luna|lunokhod|venera|gemini|mercury|ranger|lunar orbiter|chang'?e|chandrayaan|artemis|soyuz|vostok|mars)\s*[- ]?(\d{1,2}|i{1,3}|iv|v|vi)\b/gi;
const ROMAN = { i: '1', ii: '2', iii: '3', iv: '4', v: '5', vi: '6' };

/** Prepare the index once: tokens, BM25 statistics. */
export function prepare(index) {
  const P = index.passages.map((p) => ({ ...p, tk: toks(`${p.s} ${p.t}`), raw: p.t }));
  const df = new Map();
  P.forEach((p) => new Set(p.tk).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  const N = P.length, avg = P.reduce((a, p) => a + p.tk.length, 0) / N;
  const idf = (t) => Math.log(1 + (N - (df.get(t) || 0) + 0.5) / ((df.get(t) || 0) + 0.5));
  P.forEach((p) => { p.tf = new Map(); p.tk.forEach((t) => p.tf.set(t, (p.tf.get(t) || 0) + 1)); });
  const known = new Set(P.flatMap((p) => p.tk));
  return { docs: index.docs, P, idf, avg, known, df, N };
}

/** Which documents does the question name? */
function findDocs(q, related = true) {
  const low = ` ${q.toLowerCase().replace(/[^a-z0-9 -]/g, ' ').replace(/\s+/g, ' ')} `;
  const hits = new Set();
  for (const [d, names, rel] of ALIASES) for (const n of related ? [...names, ...rel] : names) if (low.includes(` ${n} `)) hits.add(d);
  if (/\bNEAR\b/.test(q) || / near[ -]shoemaker /.test(low) || / near (spacecraft|mission|probe) /.test(low)) hits.add(7);
  if (/ viking 2 /.test(low)) hits.delete(5);
  return [...hits];
}
/** "Apollo 13", "Voyager 2"…: a numbered mission we have no document for. */
function unknownMission(q) {
  const known = new Set(['apollo 11', 'apollo 12', 'apollo 15', 'surveyor 3', 'viking 1']);
  for (const m of q.matchAll(PROGRAMS)) {
    const prog = m[1].toLowerCase().replace(/'/g, ''), num = ROMAN[m[2].toLowerCase()] || m[2];
    if (prog === 'mars' && !/^\d$/.test(num)) continue;
    if (!known.has(`${prog} ${num}`)) return `${m[1]} ${m[2]}`.replace(/^\w/, (c) => c.toUpperCase());
  }
  return null;
}

function qType(q) {
  const s = q.toLowerCase();
  if (/\b(when|what (year|date|day|time)|how long ago)\b/.test(s)) return 'when';
  if (/\b(how (much|heavy)|weigh|weight|mass)\b/.test(s)) return 'mass';
  if (/\bhow many\b/.test(s)) return 'count';
  if (/\bhow long\b/.test(s) && !/\bhow long (was|is|were) (it|the) (\w+ )?(arm|leg|rover|body|antenna)/.test(s)) return 'duration';
  if (/\b(how (big|large|wide|tall|high|far|fast|deep|long))\b/.test(s)) return 'measure';
  if (/\bwho\b/.test(s)) return 'who';
  if (/\bwhere\b/.test(s)) return 'where';
  if (/\bwhy\b/.test(s)) return 'why';
  if (/^how (did|does|do|was|were|is|are|can|could)\b/.test(s)) return 'how';
  return '';
}
const TYPE_RE = {
  when: /\b(1[89]\d\d|20\d\d)\b|\b(Jan|Feb|Mar|Apr|May|June?|July?|Aug|Sept?|Oct|Nov|Dec)[a-z]*\.? \d|\d{1,2} (January|February|March|April|May|June|July|August|September|October|November|December)\b|\bUT\b/,
  mass: /\b(kg|kilograms?|pounds?)\b/i, count: /\d/, duration: /\b\d[\d,.]*\s*(hours?|minutes?|days?|weeks?|months?|years?|sols?)\b/i, measure: /\d[\d,.]*\s*(m|km|meters?|kilometers?|feet|foot|miles?|mph|inches|cm|centimeters?)\b/i,
  who: /\b(Commander|astronauts?|pilot|Mr\.|Dr\.|named|honou?r)\b|[A-Z][a-z]+ [A-Z]\. [A-Z][a-z]+/, where: /\b(region|site|latitude|longitude|Mare|Oceanus|Vallis|Planitia|Cape|located)\b/,
  why: /\b(because|so|to|designed|purpose|selected|prompting|confused)\b/,
  how: /\b(by|using|used|via|airbags?|parachute|observing|technique|cushioned)\b/i,
};

const SMALLTALK = [
  [/^(hi|hello|hey|hiya|howdy|good (morning|afternoon|evening)|yo)\b[!. ]*$/i, 'greet'],
  [/^(thanks|thank you|thx|cheers|great|awesome|cool|ok(ay)?|nice)\b[!. ]*$/i, 'thanks'],
  [/^(bye|goodbye|see you|see ya)\b/i, 'bye'],
  [/\b(who|what) are you\b|\byour name\b/i, 'who'],
  [/\b(what can you (do|answer)|help( me)?$|how do (i|you) use|what (do|can) (you|i) ask)\b/i, 'help'],
  [/^(which|what) (machines|spacecraft|missions|rovers|landers|probes)( do you know( about)?| are (there|in (here|cosmic tales|the game))| can i ask( you)? about)\??$|\blist (the |all )?(machines|missions|spacecraft)\b/i, 'list'],
];

/**
 * Answer one question. ctx = { lastDoc } is updated so follow-ups like "when did it land?" work.
 * Returns { kind: 'answer' | 'refuse' | 'unknown' | 'smalltalk', text?, quotes?: [{text}], doc?, source? }
 */
export function answer(K, question, ctx = {}) {
  const q = String(question || '').trim();
  if (!q) return { kind: 'smalltalk', topic: 'help' };
  for (const [re, topic] of SMALLTALK) if (re.test(q)) return { kind: 'smalltalk', topic, docs: K.docs };

  const missing = unknownMission(q);
  if (missing && !findDocs(q).length) return { kind: 'refuse', reason: 'mission', name: missing };

  let docs = findDocs(q); const named = findDocs(q, false);
  const pronoun = /\b(it|its|they|them|their|that|this|he|she|the (lander|rover|spacecraft|probe|telescope|mission|crew|astronauts))\b/i.test(q);
  const followUp = !docs.length && pronoun && ctx.lastDoc != null;
  if (followUp) docs = [ctx.lastDoc];

  // content words of the question (what must be found in the documents)
  const entityWords = new Set(named.flatMap((d) => ALIASES.find((a) => a[0] === d)[1]).flatMap(toks));
  const qWords = words(q).filter((w) => !STOP.has(w));
  const content = [...new Set(qWords.map(stem))].filter((t) => !entityWords.has(t));
  const type = qType(q);

  // "Tell me about Viking 1" / "What is Kepler?" -> the document's opening description
  const overview = named.length === 1 && docs.length === 1 && (content.length === 0 || /^(tell me (about|more)|what (is|was|were) (the )?\w[\w -]*\??$|who (is|was) )/i.test(q) && content.every((t) => GENERIC.has(t) || t === 'mission' || t === 'spacecraft' || t === 'about' || t === 'more'));
  if (overview) {
    const d = docs[0];
    const ps = K.P.filter((p) => p.d === d && /^(description|what was|overview|mission overview)/i.test(p.s)).slice(0, 2);
    if (ps.length) { ctx.lastDoc = d; return { kind: 'answer', doc: d, name: K.docs[d].name, source: K.docs[d].source, quotes: ps.map((p) => ({ text: p.raw })) }; }
  }
  if (!content.length) return docs.length ? { kind: 'unknown', doc: docs[0], name: K.docs[docs[0]].name } : { kind: 'refuse', reason: 'topic' };

  // one group per question word: the word itself (weight 1) or its best synonym (weight 0.7)
  const groups = content.map((t) => { const w = LIGHT.has(t) ? 0.5 : 1; return [[t, w], ...[...new Set(syn(t))].filter((x) => x !== t).map((x) => [x, 0.7 * w])]; });
  if (TYPE_TERMS[type]) groups.push(TYPE_TERMS[type].map((t) => [stem(t), 0.6]));
  const terms = new Map(groups.flat());
  const k1 = 1.2, b = 0.75;
  const bm = (p, t) => { const f = p.tf.get(t); return f ? K.idf(t) * (f * (k1 + 1)) / (f + k1 * (1 - b + (b * p.tk.length) / K.avg)) : 0; };
  const scoreOf = (p) => groups.reduce((s, g) => s + Math.max(...g.map(([t, w]) => w * bm(p, t))), 0);
  const nameRe = named.length ? new RegExp(ALIASES.filter((a) => named.includes(a[0])).flatMap((a) => a[1]).map((n) => n.replace(/[-\s]+/g, '[-\\s]*')).join('|'), 'i') : null;
  const scored = K.P.map((p) => {
    if (docs.length && !docs.includes(p.d)) return { p, s: 0 };          // a named machine: only its own document
    let s = scoreOf(p);
    if (!s) return { p, s: 0 };
    if (type && TYPE_RE[type]) s *= TYPE_RE[type].test(p.raw) ? 1.6 : (['when', 'mass', 'count', 'measure', 'duration'].includes(type) ? 0.45 : 1);
    // a sentence about some other spacecraft (e.g. the Soviet Mars 3 inside the Viking 1 page)
    if (nameRe && !nameRe.test(p.raw) && (/\bSoviet\b/.test(p.raw) || [...p.raw.matchAll(PROGRAMS)].length)) s *= 0.4;
    if (type === 'when' && /^[A-Z][a-z]+\.? \d{1,2}, \d{4}: /.test(p.raw)) s *= 1.6;   // "Key dates" lines
    if (type === 'where' && /\b(Mare|Oceanus|Vallis|Planitia|Procellarum|Imbrium|latitude)\b/.test(p.raw)) s *= 1.4;
    if (nameRe?.test(p.raw)) s *= 1.25;
    return { p, s };
  }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);

  // Coverage gate: the best passage (with its neighbours) must contain most of what was asked.
  const best = scored[0];
  const window = best ? K.P.filter((p) => p.d === best.p.d && Math.abs(p.n - best.p.n) <= 1 && p.s === best.p.s) : [];
  const have = new Set(window.flatMap((p) => p.tk));
  const weightOf = (t) => K.idf(t) * (GENERIC.has(t) ? 0.35 : 1);
  const total = content.reduce((a, t) => a + weightOf(t), 0);
  const covered = content.reduce((a, t) => a + (have.has(t) || syn(t).some((s) => have.has(s)) ? weightOf(t) : 0), 0);
  const coverage = total ? covered / total : 0;
  const unknownWords = content.filter((t) => !K.known.has(t) && !syn(t).some((s) => K.known.has(s)));
  const strongMiss = unknownWords.some((t) => !GENERIC.has(t) && t.length > 3 && !/^\d+$/.test(t));
  const matchedReal = content.filter((t) => !GENERIC.has(t) && (have.has(t) || syn(t).some((x) => have.has(x))));
  const enough = best && (docs.length ? matchedReal.length > 0 && (coverage >= 0.3 || matchedReal.length >= 2) : coverage >= 0.62 && !(strongMiss && coverage < 0.85));
  if (!enough) {
    if (docs.length) return { kind: 'unknown', doc: docs[0], name: K.docs[docs[0]].name };
    return { kind: 'refuse', reason: 'topic' };
  }

  // Build the reply from the best passage plus the strongest neighbours in the same section.
  const top = best.p;
  const picks = [top];
  const near = scored.filter((x) => x.p !== top && x.p.d === top.d && x.p.s === top.s && Math.abs(x.p.n - top.n) <= 2 && x.s >= best.s * 0.45);
  for (const x of near) { if (picks.reduce((a, p) => a + p.raw.length, 0) + x.p.raw.length > 460 || picks.length >= 3) break; picks.push(x.p); }
  const sameSection = K.P.filter((p) => p.d === top.d && p.s === top.s);
  const wantsList = /\b(instruments?|experiments?|tools|cameras|equipment|key dates|timeline)\b|\bwhat did .+ carry\b|\blist\b/i.test(q);
  if (wantsList && sameSection.length >= 3 && sameSection.every((p) => p.raw.length < 80 && !/[.!?]$/.test(p.raw))) {
    // a list (instruments, key dates…): show the whole list
    picks.splice(0, picks.length, ...sameSection.slice(0, 8));
  } else if (top.raw.length < 70 && /[.!?]$/.test(top.raw)) {
    const next = K.P.find((p) => p.d === top.d && p.n === top.n + 1 && p.s === top.s);
    if (next && !picks.includes(next)) picks.push(next);
  }
  // "why": the reason usually comes in the sentence(s) just before (only real sentences, not list lines)
  if (type === 'why' && /[.!?]$/.test(top.raw)) for (const k of [1, 2]) { const prev = K.P.find((p) => p.d === top.d && p.n === top.n - k && p.s === top.s); if (prev && /[.!?]$/.test(prev.raw) && !picks.includes(prev) && picks.length < 3) picks.push(prev); }
  picks.sort((a, b) => a.n - b.n);
  ctx.lastDoc = top.d;
  return { kind: 'answer', doc: top.d, name: K.docs[top.d].name, source: K.docs[top.d].source, quotes: picks.map((p) => ({ text: p.raw })), terms: [...terms.keys()], followUp };
}
