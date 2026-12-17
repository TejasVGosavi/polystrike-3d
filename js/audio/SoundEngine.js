/**
 * SoundEngine.js — Polystrike 3D procedural audio (Web Audio API only, zero audio files).
 *
 * Graph:   voice(layers) -> [distance lowpass -> PannerNode]? -> sfx bus -> duck lowpass
 *          -> master gain -> DynamicsCompressor -> destination
 *          flash "tinnitus" oscillators connect straight to master (not ducked by their own sweep).
 *
 * Every sound is described as a list of small "layers" (tone / filtered noise / crackle) which the
 * generic _layer() player turns into a tiny node graph. Each sound owns one "voice": a gain node
 * (+ optional panner) whose nodes are all stopped/disconnected after the sound ends, and voices are
 * hard-capped (MAX_VOICES) with priority-based dropping so 24 bots firing cannot swamp the browser.
 *
 * Every public method silently no-ops before resume() (no AudioContext yet) and never throws.
 */

const MAX_VOICES = 28;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rnd = (a, b) => a + Math.random() * (b - a);
const jit = (p) => 1 + (Math.random() - 0.5) * 2 * p; // multiplicative jitter of +-p

// ---- layer shorthands -------------------------------------------------------------------------
// Tone:   T(wave, f0, f1, start, decay, gain, attack, hold)   (exponential pitch glide f0 -> f1)
// Noise:  N(color, filterType, f0, f1, Q, start, decay, gain, attack, hold)
// Crackle (random stuttering noise ticks): C(freq, start, duration, gain, count)
const T = (w, f0, f1, t, d, g, a, h) => ({ n: 't', w, f: [f0, f1], t, d, g, a, h });
const N = (w, ft, f0, f1, q, t, d, g, a, h) => ({ n: 'n', w, ft, f: [f0, f1], q, t, d, g, a, h });
const C = (f, t, d, g, count) => ({ n: 'c', f: [f, f], t, d, g, count });
const arp = (type, freqs, step, d, g) => freqs.map((f, i) => T(type, f, f, i * step, d, g, 0.004));

// ---- gun voicing per category (sub-punch + band-passed noise transient + tail) ---------------
const GUN = {
  ar:       { sub: [115, 48, 0.08], sg: 0.7,  nf: [2600, 900], q: 0.9,  nd: 0.09, ng: 0.75, col: 'white' },
  smg:      { sub: [170, 75, 0.05], sg: 0.5,  nf: [3400, 1500], q: 1.2, nd: 0.06, ng: 0.7,  col: 'white' },
  sniper:   { sub: [95, 30, 0.4],   sg: 1.0,  nf: [1900, 260], q: 0.6,  nd: 0.55, ng: 0.95, col: 'pink', echo: 2, bolt: true },
  dmr:      { sub: [105, 38, 0.2],  sg: 0.85, nf: [2200, 500], q: 0.7,  nd: 0.24, ng: 0.85, col: 'white', echo: 1 },
  shotgun:  { sub: [88, 34, 0.22],  sg: 0.9,  nf: [1700, 380], q: 0.45, nd: 0.32, ng: 1.0,  col: 'pink', echo: 1 },
  lmg:      { sub: [80, 36, 0.13],  sg: 0.9,  nf: [1700, 520], q: 0.7,  nd: 0.14, ng: 0.85, col: 'pink' },
  pistol:   { sub: [200, 85, 0.05], sg: 0.5,  nf: [3100, 1600], q: 1.3, nd: 0.07, ng: 0.7,  col: 'white' },
  revolver: { sub: [125, 50, 0.15], sg: 0.85, nf: [2300, 650], q: 0.8,  nd: 0.22, ng: 0.9,  col: 'white', echo: 1 },
};

// ---- footsteps / impacts / reloads -------------------------------------------------------------
const STEP = {
  concrete: [T('sine', 95, 55, 0, 0.09, 0.5), N('white', 'lowpass', 1400, 700, 0.7, 0, 0.07, 0.28), N('white', 'bandpass', 2800, 2800, 0.6, 0, 0.03, 0.1)],
  metal:    [T('sine', 110, 70, 0, 0.07, 0.3), N('white', 'bandpass', 430, 430, 7, 0, 0.2, 0.34), T('sine', 860, 850, 0, 0.16, 0.1), N('white', 'bandpass', 2300, 2300, 9, 0, 0.1, 0.1)],
  wood:     [T('triangle', 190, 120, 0, 0.1, 0.45), N('white', 'bandpass', 650, 500, 2, 0, 0.07, 0.25)],
  sand:     [N('pink', 'lowpass', 1600, 700, 0.5, 0, 0.13, 0.3, 0.02)],
  grass:    [N('pink', 'lowpass', 1000, 500, 0.5, 0, 0.16, 0.24, 0.03)],
};
const IMPACT = {
  concrete: [N('white', 'bandpass', 1800, 900, 1, 0, 0.05, 0.3), T('sine', 600, 300, 0, 0.03, 0.15)],
  metal:    [N('white', 'bandpass', 3500, 3500, 4, 0, 0.06, 0.3), T('sine', 2200, 1800, 0, 0.09, 0.1)],
  wood:     [N('white', 'bandpass', 900, 600, 1.5, 0, 0.05, 0.3), T('triangle', 250, 150, 0, 0.05, 0.25)],
  glass:    [N('white', 'highpass', 4000, 4000, 0.7, 0, 0.12, 0.28), T('sine', 3500, 3300, 0, 0.1, 0.08), T('sine', 5600, 5400, 0.01, 0.08, 0.05), C(6000, 0.02, 0.15, 0.12, 6)],
  sand:     [N('pink', 'lowpass', 1200, 500, 0.6, 0, 0.08, 0.3)],
  flesh:    [T('sine', 140, 80, 0, 0.08, 0.45), N('white', 'lowpass', 700, 400, 0.6, 0, 0.06, 0.3)],
};
const RELOAD = {
  out:   [N('white', 'bandpass', 2500, 2500, 2, 0, 0.02, 0.2), T('square', 700, 500, 0, 0.02, 0.1), T('sine', 200, 120, 0.08, 0.06, 0.3), N('white', 'bandpass', 1500, 1500, 1.5, 0.08, 0.03, 0.15)],
  in:    [T('sine', 180, 90, 0, 0.06, 0.4), N('white', 'bandpass', 1800, 1200, 1.2, 0, 0.03, 0.22), T('square', 1400, 1000, 0.06, 0.015, 0.1)],
  bolt:  [N('white', 'bandpass', 3000, 3000, 2, 0, 0.025, 0.25), T('square', 1100, 700, 0, 0.02, 0.1), T('sine', 240, 150, 0, 0.05, 0.25), N('white', 'bandpass', 2200, 2200, 2, 0.09, 0.025, 0.22), T('sine', 200, 130, 0.09, 0.05, 0.22)],
  pump:  [N('white', 'bandpass', 1200, 900, 1.5, 0, 0.05, 0.3), T('triangle', 160, 110, 0, 0.05, 0.3), N('white', 'bandpass', 2200, 2000, 1.8, 0.12, 0.04, 0.3), T('triangle', 190, 120, 0.12, 0.05, 0.3)],
  shell: [T('sine', 1200, 800, 0, 0.03, 0.18), N('white', 'bandpass', 3500, 3500, 2, 0, 0.02, 0.12)],
};

// ---- UI + ability cues ------------------------------------------------------------------------
const UI = {
  click:     [T('square', 900, 600, 0, 0.04, 0.14)],
  hover:     [T('sine', 1500, 1500, 0, 0.025, 0.06)],
  start:     arp('triangle', [440, 554, 659], 0.08, 0.1, 0.2).concat([T('triangle', 880, 880, 0.24, 0.3, 0.25)]),
  victory:   arp('triangle', [523, 659, 784, 1046], 0.12, 0.14, 0.22).concat([T('sine', 523, 523, 0.5, 0.7, 0.14), T('sine', 784, 784, 0.5, 0.7, 0.12), T('sine', 1046, 1046, 0.5, 0.7, 0.12)]),
  defeat:    [392, 330, 262, 196].map((f, i) => T('sawtooth', f, f * 0.97, i * 0.18, 0.28, 0.1, 0.01)),
  zone:      [T('square', 660, 660, 0, 0.08, 0.1), T('square', 880, 880, 0.09, 0.14, 0.1)],
  ping:      [T('sine', 1200, 1800, 0, 0.12, 0.2), T('sine', 1200, 1800, 0.13, 0.12, 0.09)],
  ability:   [T('sine', 300, 900, 0, 0.2, 0.2)],
  ultReady:  arp('sine', [523, 659, 784, 1046, 1318], 0.07, 0.25, 0.18).concat([N('white', 'highpass', 6000, 6000, 0.7, 0.3, 0.3, 0.05, 0.05)]),
  countdown: [T('sine', 880, 880, 0, 0.12, 0.22)],
};
const AB = {
  flash:     [T('square', 1600, 500, 0, 0.14, 0.16), N('white', 'highpass', 3000, 3000, 0.7, 0, 0.06, 0.1)],
  smoke:     [N('pink', 'bandpass', 3000, 1200, 0.4, 0, 0.35, 0.25, 0.03), T('sine', 220, 120, 0, 0.15, 0.2)],
  sonar:     [T('sine', 700, 1900, 0, 0.25, 0.2), T('sine', 700, 1900, 0.28, 0.25, 0.15)],
  barricade: [T('triangle', 140, 80, 0, 0.18, 0.4), N('white', 'bandpass', 900, 500, 3, 0, 0.15, 0.3), N('white', 'bandpass', 2400, 2400, 6, 0.05, 0.12, 0.12)],
  beacon:    arp('sine', [520, 780, 1040], 0.1, 0.18, 0.2),
  turret:    [T('sawtooth', 160, 320, 0, 0.2, 0.12), T('square', 420, 420, 0.18, 0.04, 0.1), T('square', 420, 420, 0.26, 0.04, 0.1)],
  molotov:   [T('sine', 100, 45, 0, 0.3, 0.5), N('pink', 'lowpass', 1800, 400, 0.6, 0, 0.45, 0.4)],
  grapple:   [T('sawtooth', 250, 1400, 0, 0.15, 0.12), N('white', 'bandpass', 2500, 2500, 2, 0.12, 0.03, 0.2), T('square', 180, 120, 0.14, 0.06, 0.2)],
  tripwire:  [T('sine', 2100, 2100, 0, 0.05, 0.18), T('sine', 2100, 2100, 0.12, 0.05, 0.18)],
  c4:        [T('square', 1000, 1000, 0, 0.04, 0.14), T('square', 1000, 1000, 0.1, 0.04, 0.14), T('square', 1400, 1400, 0.2, 0.08, 0.16)],
  cryo:      [T('sine', 1500, 350, 0, 0.4, 0.2), N('white', 'highpass', 4500, 4500, 0.7, 0, 0.3, 0.14, 0.02), T('sine', 2300, 2300, 0.05, 0.3, 0.08)],
  jammer:    [T('sawtooth', 300, 900, 0, 0.08, 0.13), T('sawtooth', 900, 300, 0.08, 0.08, 0.13), T('sawtooth', 300, 900, 0.16, 0.08, 0.13), T('sawtooth', 900, 200, 0.24, 0.14, 0.13)],
  ultimate:  [T('sawtooth', 80, 520, 0, 0.55, 0.2, 0.1), N('pink', 'bandpass', 400, 3000, 0.8, 0, 0.6, 0.22, 0.15), T('sine', 523, 523, 0.5, 0.5, 0.2), T('sine', 659, 659, 0.5, 0.5, 0.16), T('sine', 784, 784, 0.5, 0.5, 0.14)],
  phase:     [T('sine', 200, 2000, 0, 0.12, 0.22), N('white', 'bandpass', 3000, 6000, 1.5, 0, 0.1, 0.18), T('sine', 1500, 200, 0.1, 0.12, 0.15)],
  dome:      [T('sine', 150, 320, 0, 0.4, 0.3, 0.05), T('sine', 480, 640, 0.1, 0.4, 0.1, 0.05), N('pink', 'bandpass', 1200, 2400, 2, 0, 0.4, 0.1, 0.05)],
  emp:       [N('white', 'lowpass', 5000, 200, 0.7, 0, 0.6, 0.5), T('sine', 90, 28, 0, 0.6, 0.7), C(4000, 0.05, 0.7, 0.2, 12)],
};
const DEFAULT_BLIP = [T('sine', 880, 880, 0, 0.08, 0.2)];

export class SoundEngine {
  constructor() {
    this.ctx = null;                 // created lazily in resume() (needs a user gesture)
    this.vol = { master: 0.8, sfx: 1 };
    this.voices = [];                // active voices (for cap + cleanup)
    this.errors = [];                // swallowed exceptions (kept for debugging/tests)
    this._lp = { x: 0, y: 0, z: 0 }; // last listener position (used for distance culling/damping)
    this._ring = null;               // active flash-ringing state
    this._ringUntil = 0;
  }

  // ===================================================================== lifecycle / setup ======
  /** Create the context + master chain on first call (user gesture); resume if suspended. Idempotent. */
  resume() {
    try {
      if (!this.ctx) this._init();
      if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    } catch (e) { this._err(e); }
  }

  _init() {
    const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return;
    const c = new AC({ latencyHint: 'interactive' });
    this.ctx = c;
    this.comp = c.createDynamicsCompressor();       // glue + protects against clipping
    this.comp.threshold.value = -14; this.comp.knee.value = 12; this.comp.ratio.value = 6;
    this.comp.attack.value = 0.003; this.comp.release.value = 0.2;
    this.master = c.createGain(); this.master.gain.value = this.vol.master;
    this.duck = c.createBiquadFilter(); this.duck.type = 'lowpass'; this.duck.frequency.value = 20000; this.duck.Q.value = 0.5;
    this.sfx = c.createGain(); this.sfx.gain.value = this.vol.sfx;
    this.sfx.connect(this.duck); this.duck.connect(this.master); this.master.connect(this.comp); this.comp.connect(c.destination);
    // shared 2-second noise buffers (random start offsets keep repeated hits from sounding identical)
    const len = c.sampleRate * 2;
    this.whiteBuf = c.createBuffer(1, len, c.sampleRate);
    this.pinkBuf = c.createBuffer(1, len, c.sampleRate);
    const w = this.whiteBuf.getChannelData(0), p = this.pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;       // Paul Kellet pink filter
    for (let i = 0; i < len; i++) {
      const x = Math.random() * 2 - 1; w[i] = x;
      b0 = 0.99886 * b0 + x * 0.0555179; b1 = 0.99332 * b1 + x * 0.0750759; b2 = 0.969 * b2 + x * 0.153852;
      b3 = 0.8665 * b3 + x * 0.3104856; b4 = 0.55 * b4 + x * 0.5329522; b5 = -0.7616 * b5 - x * 0.016898;
      p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + x * 0.5362) * 0.11; b6 = x * 0.115926;
    }
  }

  setVolume(master, sfx) {
    if (master != null) this.vol.master = clamp(master, 0, 1);
    if (sfx != null) this.vol.sfx = clamp(sfx, 0, 1);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.vol.master, t, 0.02);
    this.sfx.gain.setTargetAtTime(this.vol.sfx, t, 0.02);
  }

  /** Called every frame. forward = (-sin(yaw)cos(pitch), sin(pitch), -cos(yaw)cos(pitch)), up = +Y. */
  setListener(pos, yaw, pitch) {
    if (!this.ctx || !pos) return;
    try {
      this._lp.x = pos.x; this._lp.y = pos.y; this._lp.z = pos.z;
      const L = this.ctx.listener, t = this.ctx.currentTime, cp = Math.cos(pitch || 0);
      const fx = -Math.sin(yaw || 0) * cp, fy = Math.sin(pitch || 0), fz = -Math.cos(yaw || 0) * cp;
      if (L.positionX) {
        L.positionX.setValueAtTime(pos.x, t); L.positionY.setValueAtTime(pos.y, t); L.positionZ.setValueAtTime(pos.z, t);
        L.forwardX.setValueAtTime(fx, t); L.forwardY.setValueAtTime(fy, t); L.forwardZ.setValueAtTime(fz, t);
        L.upX.setValueAtTime(0, t); L.upY.setValueAtTime(1, t); L.upZ.setValueAtTime(0, t);
      } else { L.setPosition(pos.x, pos.y, pos.z); L.setOrientation(fx, fy, fz, 0, 1, 0); }
    } catch (e) { this._err(e); }
  }

  // ===================================================================== voice management =======
  _err(e) { if (this.errors.length < 20) this.errors.push(String(e && e.stack || e)); }

  /** Allocate a voice (gain -> [lowpass -> panner]) or return null when culled/dropped. */
  _voice(pos, pri, dur) {
    const c = this.ctx; let d = 0;
    if (pos) {
      const lp = this._lp; d = Math.hypot(pos.x - lp.x, pos.y - lp.y, pos.z - lp.z);
      if (d > 150) return null;                 // inaudible: skip entirely
      pri -= d / 80;                            // far-away sounds are first to be dropped
    }
    if (this.voices.length >= MAX_VOICES) {
      let worst = null;
      for (const v of this.voices) if (!worst || v.pri < worst.pri || (v.pri === worst.pri && v.born < worst.born)) worst = v;
      if (worst.pri >= pri) return null;        // everything playing matters more -> drop the new one
      this._free(worst);
    }
    const v = { pri, born: c.currentTime, t0: c.currentTime + 0.005, pos: !!pos, nodes: [], timer: 0 };
    v.add = (n) => { v.nodes.push(n); return n; };
    v.in = v.add(c.createGain());
    let tail = v.in;
    if (pos) {
      const lpf = v.add(c.createBiquadFilter());          // cheap "air absorption": farther = darker
      lpf.type = 'lowpass'; lpf.frequency.value = clamp(20000 / (1 + d / 18), 1500, 20000);
      const pan = v.add(c.createPanner());
      pan.panningModel = this.voices.reduce((n, x) => n + (x.pos ? 1 : 0), 0) < 12 ? 'HRTF' : 'equalpower';
      pan.distanceModel = 'inverse'; pan.refDistance = 4; pan.rolloffFactor = 1.3; pan.maxDistance = 140;
      if (pan.positionX) { pan.positionX.value = pos.x; pan.positionY.value = pos.y; pan.positionZ.value = pos.z; }
      else pan.setPosition(pos.x, pos.y, pos.z);
      tail.connect(lpf); lpf.connect(pan); tail = pan;
    }
    tail.connect(this.sfx);
    v.timer = setTimeout(() => this._free(v), (dur + 0.2) * 1000);
    this.voices.push(v);
    return v;
  }

  /** Stop + disconnect every node of a voice and forget it. */
  _free(v) {
    clearTimeout(v.timer);
    for (const n of v.nodes) { try { if (n.stop) n.stop(); } catch (e) { /* already stopped */ } try { n.disconnect(); } catch (e) { /* ignore */ } }
    const i = this.voices.indexOf(v); if (i >= 0) this.voices.splice(i, 1);
  }

  /** Run `fn(voice)` inside a fresh voice; swallows every error so audio can never crash the game. */
  _play(pos, pri, dur, fn) {
    if (!this.ctx || this.ctx.state === 'closed') return;
    try { const v = this._voice(pos, pri, dur); if (v) fn(v); } catch (e) { this._err(e); }
  }

  _playLayers(pos, pri, layers, pm = 1, gm = 1) {
    let dur = 0;
    for (const L of layers) dur = Math.max(dur, (L.t || 0) + (L.a ?? 0.002) + (L.h || 0) + (L.d ?? 0.1));
    this._play(pos, pri, dur, (v) => { for (const L of layers) this._layer(v, L, pm, gm); });
  }

  /** Build one layer (tone / noise / crackle) into voice `v`. pm = pitch multiplier, gm = gain multiplier. */
  _layer(v, L, pm, gm) {
    const c = this.ctx, a = L.a ?? 0.002, d = L.d ?? 0.1, h = L.h || 0, t = v.t0 + (L.t || 0), tEnd = t + a + h + d;
    const g = v.add(c.createGain());
    const peak = Math.max(0.0002, (L.g ?? 0.3) * gm);
    let src;
    if (L.n === 'c') {                                   // crackle: stuttering noise ticks through one band-pass
      const bp = v.add(c.createBiquadFilter()); bp.type = 'bandpass'; bp.Q.value = 1.2; bp.frequency.value = L.f[0] * pm;
      src = v.add(c.createBufferSource()); src.buffer = this.whiteBuf; src.loop = true;
      g.gain.setValueAtTime(0, t);
      for (let i = 0; i < (L.count || 8); i++) { const ti = t + rnd(0, L.d); g.gain.setValueAtTime(peak * rnd(0.3, 1), ti); g.gain.setValueAtTime(0, ti + rnd(0.004, 0.014)); }
      src.connect(bp); bp.connect(g); g.connect(v.in);
      src.start(t, rnd(0, 1.5)); src.stop(tEnd + 0.05);
      return;
    }
    g.gain.setValueAtTime(0.0001, t);                    // envelope: attack -> (hold) -> exponential decay
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (h) g.gain.setValueAtTime(peak, t + a + h);
    g.gain.exponentialRampToValueAtTime(0.0001, tEnd);
    if (L.n === 't') {
      src = v.add(c.createOscillator()); src.type = L.w || 'sine';
      src.frequency.setValueAtTime(L.f[0] * pm, t);
      if (L.f[1] !== L.f[0]) src.frequency.exponentialRampToValueAtTime(Math.max(20, L.f[1] * pm), tEnd);
      src.connect(g); g.connect(v.in); src.start(t); src.stop(tEnd + 0.03);
    } else {
      const f = v.add(c.createBiquadFilter()); f.type = L.ft || 'bandpass'; f.Q.value = L.q || 1;
      f.frequency.setValueAtTime(L.f[0] * pm, t);
      if (L.f[1] !== L.f[0]) f.frequency.exponentialRampToValueAtTime(Math.max(20, L.f[1] * pm), tEnd);
      src = v.add(c.createBufferSource()); src.buffer = L.w === 'pink' ? this.pinkBuf : this.whiteBuf; src.loop = true;
      src.connect(f); f.connect(g); g.connect(v.in); src.start(t, rnd(0, 1.5)); src.stop(tEnd + 0.03);
    }
  }

  // ===================================================================== weapons =================
  gunshot(def, opts = {}) {
    if (!this.ctx) return;
    const cat = (def && def.cat) || 'ar';
    const { pos = null, suppressed = false, local = false } = opts || {};
    const sp = def && def.rpm > 0 ? 60 / def.rpm : 0.3;
    const ds = clamp(sp * 5, 0.55, 1.4);                 // fast-firing guns get shorter tails so they don't mush
    const pm = jit(0.06), gm = 0.55 * jit(0.12) * (local ? 1.15 : 1);
    let L;
    if (cat === 'melee') {
      L = [N('white', 'bandpass', 350, 2600, 1.4, 0, 0.26, 0.5, 0.06), N('pink', 'highpass', 1500, 800, 0.5, 0.05, 0.18, 0.12, 0.05)];
    } else if (cat === 'rpg') {
      L = [N('pink', 'lowpass', 2800, 420, 0.7, 0, 0.9, 0.7, 0.03), T('sine', 130, 38, 0, 0.3, 0.9), N('white', 'bandpass', 1800, 600, 0.8, 0, 0.2, 0.35)];
    } else {
      const P = GUN[cat] || GUN.ar;
      if (suppressed) {                                  // dampened "thwip": low-passed, pitched down, much quieter
        L = [T('sine', P.sub[0] * 0.75, P.sub[1] * 0.65, 0, P.sub[2] * 0.8 * ds, P.sg * 0.45),
             N(P.col, 'lowpass', 2200, 800, 0.7, 0, P.nd * 0.75 * ds, P.ng * 0.3),
             N('white', 'bandpass', 3800, 1800, 2.2, 0, 0.035, 0.2), T('sine', 340, 120, 0.005, 0.07, 0.14)];
      } else {
        L = [T(cat === 'sniper' || cat === 'dmr' ? 'triangle' : 'sine', P.sub[0], P.sub[1], 0, P.sub[2] * ds, P.sg, 0.002),
             N(P.col, 'bandpass', P.nf[0], P.nf[1], P.q, 0, P.nd * ds, P.ng, 0.001),
             N('white', 'highpass', 3200, 3200, 0.7, 0, 0.018, 0.3, 0.0005)];
        for (let k = 1; k <= (P.echo || 0); k++) L.push(N('pink', 'lowpass', 900 / k, 300 / k, 0.7, 0.07 * k, 0.28, 0.28 / k, 0.02)); // fake room tail
      }
      L.push(T('square', 2500, 1500, 0.035, 0.012, 0.07));              // mechanical tick
      if (P.bolt) L.push(T('square', 1700, 1100, 0.5, 0.02, 0.1), T('sine', 230, 150, 0.52, 0.06, 0.15), T('square', 950, 650, 0.68, 0.02, 0.09), T('sine', 200, 130, 0.7, 0.06, 0.14)); // bolt cycle
    }
    this._playLayers(pos, local ? 4 : 3, L, pm, gm);
  }

  dryFire() { this._playLayers(null, 3, [T('square', 900, 700, 0, 0.012, 0.12), T('square', 650, 500, 0.045, 0.012, 0.1), N('white', 'bandpass', 3000, 3000, 2, 0, 0.01, 0.08)]); }
  reload(stage, pos = null) { this._playLayers(pos, 2, RELOAD[stage] || RELOAD.in, jit(0.05), 0.8); }
  casing(pos = null, surface = 'concrete') {
    const f = rnd(3200, 4800), m = surface === 'metal' ? 1.25 : 1, dd = surface === 'metal' ? 0.1 : 0.06;
    this._playLayers(pos, 0, [T('sine', f * m, f * m * 0.97, 0, dd, 0.07), T('sine', f * m * 2.3, f * m * 2.2, 0, dd * 0.7, 0.035)]);
  }

  // ===================================================================== movement ================
  footstep(surface, pos = null, vol = 0.6) {
    this._playLayers(pos, 1, STEP[surface] || STEP.concrete, jit(0.08), clamp(vol, 0, 1.2) * 0.9);
  }
  jump(pos = null) { this._playLayers(pos, 1, [N('pink', 'lowpass', 600, 1300, 0.6, 0, 0.12, 0.2, 0.03), T('sine', 140, 200, 0, 0.08, 0.15)]); }
  land(pos = null, intensity = 0.5) {
    const i = clamp(intensity, 0, 1);
    this._playLayers(pos, 1, [T('sine', 80, 40, 0, 0.15, 0.3 + 0.5 * i), N('white', 'lowpass', 900, 400, 0.6, 0, 0.1, 0.2 + 0.3 * i)]);
  }
  slide() { this._playLayers(null, 1, [N('white', 'bandpass', 1600, 900, 1.1, 0, 0.18, 0.3, 0.08, 0.3), N('pink', 'lowpass', 700, 500, 0.5, 0, 0.18, 0.18, 0.05, 0.3)]); }

  // ===================================================================== explosives / world ======
  explosion(pos = null, size = 1) {
    const s = clamp(size || 1, 0.5, 3);
    this._playLayers(pos, 5, [T('sine', 75, 26, 0, 0.7 * s, 0.95, 0.003), N('white', 'lowpass', 5000, 180, 0.7, 0, 0.9 * s, 0.8, 0.003),
      N('pink', 'lowpass', 900, 120, 0.7, 0.02, 1.2 * s, 0.6, 0.01), C(3500, 0.12, 1.0 * s, 0.18, Math.round(10 * s))], jit(0.05), 0.6);
  }
  grenadeBounce(pos = null) { this._playLayers(pos, 2, [T('triangle', 700, 400, 0, 0.05, 0.3), N('white', 'bandpass', 2500, 2500, 3, 0, 0.03, 0.2)], jit(0.12)); }
  smokePop(pos = null) { this._playLayers(pos, 3, [N('pink', 'highpass', 2000, 800, 0.5, 0, 0.9, 0.35, 0.02), T('sine', 120, 60, 0, 0.1, 0.35)]); }
  flashbang(pos = null) {
    this._playLayers(pos, 5, [N('white', 'highpass', 1500, 1500, 0.7, 0, 0.12, 1.0, 0.001), T('sine', 2000, 400, 0, 0.15, 0.5), T('sine', 90, 40, 0, 0.2, 0.6)], 1, 0.7);
  }
  molotov(pos = null) { this._playLayers(pos, 3, [T('sine', 90, 36, 0, 0.35, 0.6), N('pink', 'lowpass', 1500, 300, 0.7, 0, 0.5, 0.5), C(2500, 0.1, 1.1, 0.2, 18)]); }
  impact(surface, pos = null) { this._playLayers(pos, 1, IMPACT[surface] || IMPACT.concrete, jit(0.1), 0.8); }
  ricochet(pos = null) {
    this._playLayers(pos, 2, [T('sine', 3200, 1100, 0, 0.22, 0.18), T('sine', 4800, 2000, 0, 0.18, 0.08), N('white', 'bandpass', 5000, 5000, 4, 0, 0.03, 0.2)], jit(0.1));
  }

  // ===================================================================== feedback ================
  hitmarker(head) {
    if (head) this._playLayers(null, 6, [T('sine', 1900, 1900, 0, 0.35, 0.22), T('sine', 1900 * 2.76, 1900 * 2.76, 0, 0.22, 0.12), T('sine', 1900 * 5.4, 1900 * 5.4, 0, 0.12, 0.07), N('white', 'highpass', 5000, 5000, 0.7, 0, 0.01, 0.2)]);
    else this._playLayers(null, 6, [T('square', 2600, 2000, 0, 0.02, 0.12), N('white', 'highpass', 4000, 4000, 0.7, 0, 0.012, 0.15)]);
  }
  killConfirm(streak = 1) {
    const s = clamp(Math.round(streak || 1), 1, 8), base = 440 * Math.pow(2, (s - 1) * 2 / 12), L = [];
    for (const [f, t] of [[base, 0], [base * 1.5, 0.09]]) L.push(T('sine', f, f, t, 0.45, 0.2), T('sine', f * 2, f * 2, t, 0.35, 0.1), T('sine', f * 3, f * 3, t, 0.25, 0.05));
    this._playLayers(null, 6, L);
  }
  playerHurt() {
    this._playLayers(null, 5, [T('sine', 85, 45, 0, 0.15, 0.6), N('white', 'lowpass', 400, 250, 0.6, 0, 0.12, 0.3)]);
    if (this.ctx && this.ctx.currentTime > this._ringUntil) {      // brief muffle (skipped while flash-ringing owns the filter)
      try { const f = this.duck.frequency, t = this.ctx.currentTime; f.cancelScheduledValues(t); f.setValueAtTime(1400, t); f.exponentialRampToValueAtTime(20000, t + 0.35); } catch (e) { this._err(e); }
    }
  }

  /** Flashbang tinnitus: decaying 6-8 kHz whine + master lowpass sweeping 500 Hz -> 20 kHz. Re-entrant. */
  flashRinging(seconds = 3) {
    if (!this.ctx) return;
    try {
      this._killRing();
      const c = this.ctx, t = c.currentTime, s = clamp(seconds || 3, 0.5, 12);
      const gain = c.createGain(), oscs = [];
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.1, t + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + s);
      for (const [f, g] of [[rnd(6400, 7600), 1], [rnd(4000, 5000), 0.4]]) {   // main whine + weaker second tone
        const o = c.createOscillator(), og = c.createGain(); o.type = 'sine'; o.frequency.value = f; og.gain.value = g;
        o.connect(og); og.connect(gain); o.start(t); o.stop(t + s + 0.1); oscs.push(o, og);
      }
      gain.connect(this.master);
      this.duck.frequency.cancelScheduledValues(t);
      this.duck.frequency.setValueAtTime(500, t);
      this.duck.frequency.exponentialRampToValueAtTime(20000, t + s);
      this._ringUntil = t + s;
      const ring = this._ring = { nodes: [...oscs, gain], timer: setTimeout(() => { if (this._ring === ring) this._killRing(false); }, (s + 0.3) * 1000) };
    } catch (e) { this._err(e); }
  }
  _killRing(resetFilter = true) {
    const r = this._ring; if (!r) return;
    clearTimeout(r.timer); this._ring = null; this._ringUntil = 0;
    for (const n of r.nodes) { try { if (n.stop) n.stop(); } catch (e) { /* ignore */ } try { n.disconnect(); } catch (e) { /* ignore */ } }
    if (resetFilter && this.duck && this.ctx) { try { const t = this.ctx.currentTime; this.duck.frequency.cancelScheduledValues(t); this.duck.frequency.setValueAtTime(20000, t); } catch (e) { /* ignore */ } }
  }

  ui(kind) { this._playLayers(null, 6, UI[kind] || UI.click); }
  ability(kind) { this._playLayers(null, 4, AB[kind] || DEFAULT_BLIP, 1, 0.9); }

  // ===================================================================== cleanup =================
  /** Silence everything (voices, ringing) for match restart; the context stays alive. */
  stopAll() {
    if (!this.ctx) return;
    for (const v of [...this.voices]) this._free(v);
    this._killRing();
  }
  dispose() {
    this.stopAll();
    if (this.ctx) { try { this.ctx.close().catch(() => {}); } catch (e) { /* ignore */ } }
    this.ctx = null;
  }
}
