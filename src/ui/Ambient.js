import { prefs, bus } from '../core/bus.js';
import { CONFIG } from '../config.js';

// Generated ambient space drone (Web Audio) - no audio files needed.
// Starts muted; audio graph is only created on the first user click (browser autoplay rules).
export class Ambient {
  constructor(btn) {
    this.btn = btn;
    this.on = prefs.get('sound', false);
    this.ctx = null;
    this.ducked = false;
    btn.onclick = () => this.toggle();
    // Duck (lower) the drone while the timeline narrator is speaking, restore it afterwards.
    bus.on('narration', (speaking) => { this.ducked = !!speaking; this.#apply(1.2); });
    // honour a saved "on" preference at the first interaction anywhere
    if (this.on) addEventListener('pointerdown', () => this.on && this.#start(), { once: true });
    this.#render();
  }
  #build() {
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain(); this.master.gain.value = 0; this.master.connect(ctx.destination);
    const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 900; filter.Q.value = 4; filter.connect(this.master);
    // slowly sweeping filter
    const lfo = ctx.createOscillator(), lfoG = ctx.createGain(); lfo.frequency.value = 0.05; lfoG.gain.value = 500; lfo.connect(lfoG).connect(filter.frequency); lfo.start();
    // detuned pad chord
    [55, 82.4, 110, 164.8, 220.5].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = i % 2 ? 'sine' : 'triangle'; o.frequency.value = f; o.detune.value = (i - 2) * 6;
      g.gain.value = 0.07 / (i + 1);
      const trem = ctx.createOscillator(), tg = ctx.createGain(); trem.frequency.value = 0.07 + i * 0.03; tg.gain.value = 0.03 / (i + 1);
      trem.connect(tg).connect(g.gain); trem.start();
      o.connect(g).connect(filter); o.start();
    });
    // soft noise "solar wind"
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
    const n = ctx.createBufferSource(); n.buffer = buf; n.loop = true;
    const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 400; nf.Q.value = 0.7;
    const ng = ctx.createGain(); ng.gain.value = 0.025; n.connect(nf).connect(ng).connect(this.master); n.start();
  }
  #start() {
    if (!this.ctx) this.#build();
    this.ctx.resume();
    this.#apply(1.2);
  }
  #apply(ease) {
    if (!this.ctx) return;
    const level = !this.on ? 0 : this.ducked ? 0.5 * CONFIG.narration.ambientDuck : 0.5;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(level, this.ctx.currentTime, this.ducked ? 0.25 : ease);
  }
  toggle() {
    this.on = !this.on; prefs.set('sound', this.on);
    if (this.on) this.#start(); else this.#apply(0.3);
    this.#render();
  }
  #render() { this.btn.textContent = this.on ? '🔊' : '🔇'; this.btn.setAttribute('aria-pressed', this.on); this.btn.title = this.on ? 'Mute ambient sound' : 'Play ambient sound'; }
}
