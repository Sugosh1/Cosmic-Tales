// Storyteller narration.
// 1. Kokoro voice (https://github.com/hexgrad/kokoro): every line is pre-recorded by
//    scripts/make_narration.py into public/audio/narration/ and played as small MP3s through ONE audio
//    element. Pause = audio.pause(), resume = audio.play(): the position is never reset or reloaded.
//    Only stop() / a new play() (restart, new event) move the position.
// 2. Fallback: the browser's built-in speech engine (Web Speech API) for any event whose lines
//    aren't recorded yet (e.g. data changed and `npm run narration` wasn't re-run).
// Browser speech details:
// - Picks the most natural English voice on the device (neural / "Natural" / Enhanced / Premium first).
// - Speaks a script one sentence at a time (browsers cut off long utterances after ~15 s).
// - Pause is real: it remembers the word it reached and resumes from there. The native
//   speechSynthesis.pause() is unreliable in Chrome/Android, so pausing cancels the current
//   sentence and resuming re-speaks it from the last word boundary (or the sentence start if the
//   voice reports no word positions).
import { CONFIG } from '../config.js';
import { bus } from '../core/bus.js';
import { loadManifest, manifestLoaded, recordingFor, clipUrl, clipReady } from './clips.js';

const synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined;
export const speechSupported = !!(synth && window.SpeechSynthesisUtterance);
export const audioSupported = typeof window !== 'undefined' && typeof window.Audio === 'function';
export const narrationSupported = speechSupported || audioSupported;
// 44-byte silent WAV used by unlock()
const SILENT_WAV = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

// Kokoro recordings live in clips.js (manifest + in-memory clip cache).
export { loadManifest as loadRecordings } from './clips.js';

// Novelty / robotic voices that ship with some systems - never pick these for a storyteller.
const NOVELTY = /\b(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Wobble|Zarvox|Deranged|Hysterical|Pipe Organ|Fred|Junior|Ralph|Kathy|Princess|Grandma|Grandpa|Eddy|Flo|Reed|Rocko|Sandy|Shelley)\b/i;

export function scoreVoice(v) {
  if (!/^en([-_]|$)/i.test(v.lang || '')) return -Infinity;
  const n = v.name || '';
  let s = 0;
  if (/\bNatural\b/i.test(n)) s += 100;           // Microsoft Edge "... Online (Natural)"
  if (/neural/i.test(n)) s += 90;
  if (/\bPremium\b/i.test(n)) s += 85;            // Apple premium
  if (/\bEnhanced\b/i.test(n)) s += 75;           // Apple enhanced
  if (/\bSiri\b/i.test(n)) s += 70;
  if (/^Google\b/i.test(n)) s += 60;              // Chrome's Google voices
  if (/\b(Samantha|Daniel|Karen|Moira|Serena|Tessa|Ava|Allison|Susan|Zoe|Evan|Nathan|Tom|Kate|Oliver)\b/.test(n)) s += 25; // good Apple / system voices
  if (/\b(Aria|Jenny|Guy|Sonia|Ryan|Libby|Natasha|William|Clara|Emma|Brian|Andrew|Ava)\b/.test(n)) s += 20; // Microsoft neural names
  if (/espeak|mbrola|festival|pico|robot|compact/i.test(n)) s -= 80;
  if (NOVELTY.test(n)) s -= 200;
  if (/^en[-_](GB|US)$/i.test(v.lang)) s += 10; else if (/^en[-_](AU|IE|NZ|CA|ZA|IN)$/i.test(v.lang)) s += 6;
  if (v.localService === false) s += 4;          // cloud voices are usually the natural-sounding ones
  if (v.default) s += 2;
  return s;
}

let voicePromise;
/** Best English voice on this device, or null (speech still works with the browser default). */
export function bestVoice() {
  if (!speechSupported) return Promise.resolve(null);
  if (voicePromise) return voicePromise;
  voicePromise = new Promise((resolve) => {
    const pick = () => {
      const list = synth.getVoices().map((v) => [scoreVoice(v), v]).filter(([s]) => s > -Infinity).sort((a, b) => b[0] - a[0]);
      return list.length ? list[0][1] : null;
    };
    const now = synth.getVoices();
    if (now.length) return resolve(pick());
    const done = () => { clearTimeout(t); synth.removeEventListener?.('voiceschanged', done); resolve(pick()); };
    const t = setTimeout(done, 1500); // some browsers never fire voiceschanged
    synth.addEventListener?.('voiceschanged', done);
  });
  return voicePromise;
}

export class Narrator {
  /**
   * @param {object} hooks onState(state) - 'idle' | 'playing' | 'paused' | 'error';
   *   onChunk(chunk|null) - the sentence now being spoken (for highlighting); onDone() - finished the script;
   *   onLoading(bool) - a clip is still downloading (show a spinner).
   */
  constructor({ onState = () => {}, onChunk = () => {}, onDone = () => {}, onLoading = () => {} } = {}) {
    Object.assign(this, { onState, onChunk, onDone, onLoading });
    this.state = 'idle'; this.chunks = []; this.i = 0; this.offset = 0; this.word = 0; this.run = 0; this.timer = null;
    this.mode = 'audio';
    this.phase = 'none';   // audio mode: 'loading' (fetching clip) | 'ready' (src set) | 'gap' (between lines)
    if (audioSupported) { this.audio = new Audio(); this.audio.preload = 'auto'; }
  }
  #set(state) {
    if (this.state === state) return;
    this.state = state; this.onState(state);
    bus.emit('narration', state === 'playing');   // ambient sound ducks while this is true
  }
  #loading(on) { if (this.isLoading !== on) { this.isLoading = on; this.onLoading(on); } }
  /** reason: 'blocked' = the browser wants a tap before sound may play; 'failed' = no usable voice. */
  #fail(reason = 'failed') { this.lastError = reason; this.run++; clearTimeout(this.timer); this.#loading(false); this.onChunk(null); this.#set('error'); }
  /**
   * Call synchronously inside a click: plays a silent blip so the audio element (and the browser
   * voice) are allowed to start later without another tap - Safari/iOS only allow sound that was
   * begun by a gesture.
   */
  unlock() {
    if (this.audio && !this.audio.getAttribute('src')) {
      const a = this.audio; a.muted = true; a.src = SILENT_WAV;
      a.play().then(() => { if (a.getAttribute('src') === SILENT_WAV) { a.pause(); a.removeAttribute('src'); a.load(); } }).catch(() => {}).finally(() => { a.muted = false; });
    }
    if (speechSupported && !synth.speaking) { const u = new SpeechSynthesisUtterance(''); u.volume = 0; synth.speak(u); }
  }
  /** Start speaking a new script from the beginning. Kokoro recordings are used when every line has one. */
  async play(chunks) {
    this.stop(true);
    const run = this.run;
    if (!manifestLoaded()) { this.#loading(true); await loadManifest(); if (run !== this.run) return; this.#loading(false); }
    this.chunks = chunks.map((c) => ({ ...c, rec: recordingFor(c.text) }));
    this.i = 0; this.offset = 0;
    this.mode = audioSupported && this.chunks.length && this.chunks.every((c) => c.rec) ? 'audio' : 'speech';
    if (this.mode === 'speech') {
      if (!speechSupported) return this.#fail();
      this.voice = await bestVoice();
      if (run !== this.run) return;
    }
    this.#set('playing');
    this.#next(run);
  }
  pause() {
    if (this.state !== 'playing') return;
    clearTimeout(this.timer);                       // a pause in the gap waits before the next line
    if (this.mode === 'audio') this.audio.pause();  // keeps currentTime exactly where it is
    else { this.offset = this.word; this.run++; synth.cancel(); }   // browser voice: resume from the last word
    this.#set('paused');
  }
  resume() {
    if (this.state !== 'paused') return;
    this.#set('playing');
    if (this.mode === 'speech') return this.#next(++this.run);
    if (this.phase === 'gap') this.#next(this.run);        // paused between two lines: carry on with the next
    else if (this.phase === 'ready') this.#kick(this.run); // same clip, same spot
    // 'loading': the clip starts by itself as soon as it arrives, because state is 'playing' again
  }
  toggle(chunksIfIdle) {
    if (this.state === 'playing') this.pause();
    else if (this.state === 'paused') this.resume();
    else this.play(chunksIfIdle());
  }
  /** Stop and forget the position. `quiet` skips the idle callback (used when restarting). */
  stop(quiet = false) {
    this.run++; clearTimeout(this.timer); clearTimeout(this.watch);
    if (speechSupported && (synth.speaking || synth.pending)) synth.cancel();
    if (this.audio) { this.audio.pause(); if (this.audio.getAttribute('src')) { this.audio.removeAttribute('src'); this.audio.load(); } }
    this.i = 0; this.offset = 0; this.word = 0; this.phase = 'none';
    this.#loading(false);
    this.onChunk(null);
    if (!quiet) this.#set('idle'); else if (this.state !== 'idle') { this.state = 'idle'; bus.emit('narration', false); }
  }
  /** Release the audio element (timeline closed). */
  destroy() { this.stop(true); if (this.audio) { this.audio.onplaying = this.audio.onended = this.audio.onerror = null; this.audio = null; } }

  /** Speak chunk i, then wait its pause and move on. */
  #next(run) {
    if (run !== this.run || this.state !== 'playing') return;
    const c = this.chunks[this.i];
    if (!c) { this.phase = 'none'; this.onChunk(null); this.#set('idle'); this.onDone(); return; }
    const after = () => {
      if (run !== this.run) return;
      this.i++; this.offset = 0; this.word = 0; this.phase = 'gap';
      if (this.state === 'playing') this.timer = setTimeout(() => this.#next(run), c.pause ?? CONFIG.narration.sentencePauseMs);
    };
    if (this.mode === 'audio') this.#playRecording(c, run, after);
    else this.#speakLine(c, run, after);
  }
  async #playRecording(c, run, after) {
    const a = this.audio;
    this.phase = 'loading';
    // Fetch this line's clip (instant when preloaded) and the next one, so lines follow without gaps.
    const n = this.chunks[this.i + 1]; if (n?.rec) clipUrl(n.rec.src).catch(() => {});
    if (!clipReady(c.rec.src)) this.#loading(true);
    let url;
    try { url = await clipUrl(c.rec.src); } catch { url = null; }
    if (run !== this.run) return;
    this.#loading(false);
    if (!url) return this.#fallback(run);
    a.onplaying = () => { if (run === this.run) this.onChunk(c); };
    a.onended = () => { if (run === this.run) after(); };
    a.onerror = () => { if (run === this.run && a.getAttribute('src')) this.#fallback(run); };
    a.src = url;
    this.phase = 'ready';
    if (this.state === 'playing') this.#kick(run);   // if paused while loading, wait for resume()
  }
  #kick(run) {
    this.audio.play().catch((e) => {
      if (run !== this.run || e?.name === 'AbortError') return;   // interrupted by pause(): harmless
      if (e?.name === 'NotAllowedError') this.#fail('blocked'); else this.#fallback(run);
    });
  }
  /** A recording could not be loaded or played: finish this event with the browser voice. */
  #fallback(run) {
    if (!speechSupported) return this.#fail();
    this.mode = 'speech'; this.phase = 'none';
    if (this.audio.getAttribute('src')) { this.audio.removeAttribute('src'); this.audio.load(); }
    bestVoice().then((v) => { this.voice = v; if (run === this.run) this.#next(run); });
  }
  #speakLine(c, run, after) {
    const text = c.text.slice(this.offset);
    const base = this.offset;
    this.word = base;
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) { u.voice = this.voice; u.lang = this.voice.lang; } else u.lang = 'en-GB';
    u.rate = CONFIG.narration.rate; u.pitch = CONFIG.narration.pitch; u.volume = 1;
    let started = false;
    u.onstart = () => { started = true; if (run === this.run) this.onChunk(c); };
    u.onboundary = (e) => { if (run === this.run && e.name !== 'sentence') this.word = base + e.charIndex; };
    u.onend = () => { if (run === this.run) after(); };
    u.onerror = (e) => {
      if (run !== this.run || e.error === 'interrupted' || e.error === 'canceled') return;
      // 'not-allowed' = no user gesture yet; anything else = engine trouble. Either way, stop cleanly.
      this.#fail(e.error === 'not-allowed' ? 'blocked' : 'failed');
    };
    // Some engines (or a machine with no voices) silently never start: report it instead of hanging.
    clearTimeout(this.watch);
    this.watch = setTimeout(() => { if (!started && run === this.run && !synth.speaking) this.#fail(); }, 5000);
    synth.resume(); // clears Chrome's occasional stuck-paused state
    synth.speak(u);
  }
}
