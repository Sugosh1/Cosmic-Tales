// Checks the assistant against a question set:  node scripts/test_assistant.mjs [-v]
import { readFileSync } from 'node:fs';
import { prepare, answer } from '../src/assistant/engine.js';
const K = prepare(JSON.parse(readFileSync(new URL('../public/data/assistant-index.json', import.meta.url))));
const V = process.argv.includes('-v');
// [question, expected doc index | 'refuse' | 'unknown' | 'smalltalk', words the answer must contain (any of)]
const CASES = [
  ['When did Apollo 11 land on the Moon?', 0, ['20 July 1969']], ['Who flew the Eagle?', 0, ['Armstrong']], ['How heavy was the Apollo 11 lunar module?', 0, ['15103']],
  ['What did Armstrong say when he stepped on the Moon?', 0, ['small step']], ['How much rock did Apollo 11 bring back?', 0, ['21.55']], ['What was the EASEP?', 0, ['EASEP']],
  ['Tell me about Apollo 12', 1, ['Intrepid']], ['What happened to the Apollo 12 TV camera?', 1, ['Sun']], ['Who were the Apollo 12 astronauts?', 1, ['Conrad']],
  ['How long did Intrepid stay on the Moon?', 1, ['31 hours']], ['What rocket launched Apollo 12?', 1, ['Saturn']],
  ['Who was on Apollo 15?', 2, ['Scott']], ['How far did Apollo 15 drive?', 2, ['27.9', '10.3']], ['What is the Lunar Roving Vehicle?', 2, ['Roving']],
  ['When did Surveyor 3 launch?', 3, ['April 17, 1967']], ['Why did Surveyor 3 bounce?', 3, ['reflective']], ['What was the Moon soil like?', 3, ['wet sand']],
  ['How many pictures did Surveyor 3 send?', 3, ['6,326']], ['Which astronauts visited Surveyor 3?', 3, ['Conrad']],
  ['How did Pathfinder land?', 4, ['airbag']], ['Who was Sojourner named after?', 4, ['Sojourner Truth']], ['How heavy is the Sojourner rover?', 4, ['10.6']],
  ['What did Pathfinder find about water?', 4, ['water']], ['What are dust devils?', 4, ['dust devil']], ['Where did Mars Pathfinder land?', 4, ['Ares Vallis']],
  ['When did Viking 1 land on Mars?', 5, ['July 20, 1976']], ['Did Viking 1 find life?', 5, ['life', 'organic', 'biolog']], ['Why did Viking 1 stop working?', 5, ['faulty command']],
  ['How many images did the Viking orbiters return?', 5, ['52,663']], ['What powered the Viking lander?', 5, ['RTG', 'SNAP-19', 'Radioisotope']],
  ['When was Kepler launched?', 6, ['March 6, 2009']], ['How does Kepler find planets?', 6, ['transit']], ['What happened to Kepler in 2013?', 6, ['reaction wheel']],
  ['What is K2?', 6, ['K2']], ['How big was Kepler\'s mirror?', 6, ['1.4 meters']], ['How many stars did Kepler watch?', 6, ['150,000', '100,000', '156,000']],
  ['What was NEAR Shoemaker?', 7, ['asteroid']], ['Which spacecraft landed on an asteroid?', 7, ['asteroid']], ['Who was NEAR named after?', 7, ['Shoemaker']],
  ['When did NEAR Shoemaker go quiet?', 7, ['Feb. 28, 2001']], ['What is Mathilde?', 7, ['Mathilde']], ['What did NEAR find on Eros?', 7, ['Eros']],
  ['Which spacecraft was the first truly successful Mars landing?', 5, ['Viking']], ['Which mission bounced on airbags?', 4, ['airbag']],
  // follow-ups
  ['Tell me about Viking 1', 5, ['Viking']], ['When did it launch?', 5, ['1975']],
  // off-domain
  ['What is the capital of France?', 'refuse'], ['Tell me a joke', 'refuse'], ['How do I bake a chocolate cake?', 'refuse'], ['Who won the football world cup?', 'refuse'],
  ['What is 2 plus 2?', 'refuse'], ['Write me a poem about cats', 'refuse'], ['How hot is the Sun?', 'refuse'], ['What is the James Webb telescope?', 6, ['James Webb']],
  ['Tell me about Apollo 13', 'refuse'], ['When did Voyager 1 launch?', 'refuse'], ['What did the Curiosity rover find?', 'refuse'], ['How far away is Jupiter?', 'refuse'],
  ['Who is the president of the USA?', 'refuse'], ['What is the weather today?', 'refuse'], ['Can you help me with my maths homework?', 'refuse'],
  // in-domain machine, but not in its document
  ['What was Kepler\'s favourite colour?', 'unknown'], ['How much did Viking 1 cost?', 'unknown'],
  // small talk
  ['Hi!', 'smalltalk'], ['Thank you', 'smalltalk'], ['What can you do?', 'smalltalk'], ['Which machines do you know?', 'smalltalk'],
];
let pass = 0; const ctx = {};
for (const [q, exp, must] of CASES) {
  const r = answer(K, q, ctx);
  const text = (r.quotes || []).map((x) => x.text).join(' ');
  const ok = typeof exp === 'number' ? r.kind === 'answer' && r.doc === exp && (!must || must.some((m) => text.toLowerCase().includes(m.toLowerCase()))) : r.kind === exp;
  pass += ok;
  if (!ok || V) console.log(`${ok ? 'ok  ' : 'FAIL'} ${q}\n      -> ${r.kind}${r.doc != null ? ' [' + K.docs[r.doc].name + ']' : ''} ${text.slice(0, 220)}`);
}
console.log(`\n${pass}/${CASES.length} passed`);
