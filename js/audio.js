/**
 * Fully synthesized sound: no external audio files, everything is generated
 * with the Web Audio API so the game loads instantly from any static host.
 */
export class AudioManager {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.volume = 0.68;
    this.muted = false;
    this.noiseBuffer = null;
    this.ambient = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : this.volume;
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 5;
      comp.attack.value = 0.002;
      comp.release.value = 0.14;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      this._makeNoiseBuffer();
      this._startAmbient();
    } catch (err) {
      console.warn('Audio unavailable', err);
      this.ctx = null;
    }
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
  }

  setVolume(v) {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.025);
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.025);
    }
  }

  _makeNoiseBuffer() {
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      // Slightly smoothed noise feels less harsh than raw static.
      last = last * 0.22 + white * 0.78;
      data[i] = last;
    }
    this.noiseBuffer = buf;
  }

  _startAmbient() {
    if (!this.ctx || this.ambient) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 460;
    filter.Q.value = 0.4;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.026;
    // Slow LFO creates a gentle sea-breeze swell.
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.085;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 170;
    lfo.connect(lfoGain).connect(filter.frequency);
    const gainLfo = this.ctx.createOscillator();
    gainLfo.frequency.value = 0.12;
    const gainLfoAmp = this.ctx.createGain();
    gainLfoAmp.gain.value = 0.011;
    gainLfo.connect(gainLfoAmp).connect(gain.gain);
    src.connect(filter).connect(gain).connect(this.master);
    src.start();
    lfo.start();
    gainLfo.start();
    this.ambient = { src, filter, gain, lfo, gainLfo };
  }

  _ready() {
    return this.ctx && this.ctx.state !== 'closed';
  }

  _panNode(pan = 0) {
    if (this.ctx.createStereoPanner) {
      const p = this.ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      p.connect(this.master);
      return p;
    }
    return this.master;
  }

  _tone({ freq = 440, to = null, type = 'sine', dur = 0.1, gain = 0.2, delay = 0, pan = 0, attack = 0.004 }) {
    if (!this._ready()) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), t0);
    if (to !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this._panNode(pan));
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  _noise({ dur = 0.1, gain = 0.2, filter = 'bandpass', freq = 1200, q = 0.7, delay = 0, pan = 0, attack = 0.002, freqTo = null, rate = 1 }) {
    if (!this._ready()) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    src.playbackRate.value = rate;
    const f = this.ctx.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(freq, t0);
    if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t0 + dur);
    f.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f).connect(g).connect(this._panNode(pan));
    src.start(t0, Math.random() * 1.3, dur + 0.05);
  }

  uiClick() {
    this._tone({ freq: 760, to: 560, type: 'triangle', dur: 0.055, gain: 0.07 });
    this._noise({ dur: 0.025, gain: 0.035, filter: 'highpass', freq: 2400 });
  }

  uiHover() {
    this._tone({ freq: 980, type: 'sine', dur: 0.03, gain: 0.018 });
  }

  shot(kind = 'rifle', pan = 0, strength = 1) {
    if (!this._ready()) return;
    if (kind === 'sniper') {
      this._noise({ dur: 0.34, gain: 0.68 * strength, filter: 'bandpass', freq: 640, q: 0.55, pan });
      this._noise({ dur: 0.075, gain: 0.3 * strength, filter: 'highpass', freq: 2400, q: 0.5, pan });
      this._tone({ freq: 145, to: 34, type: 'triangle', dur: 0.32, gain: 0.58 * strength, pan });
      this._tone({ freq: 76, to: 31, type: 'sine', dur: 0.44, gain: 0.38 * strength, pan });
      this._noise({ dur: 0.62, gain: 0.12 * strength, filter: 'lowpass', freq: 420, q: 0.3, delay: 0.045, pan });
    } else {
      this._noise({ dur: 0.135, gain: 0.42 * strength, filter: 'bandpass', freq: kind === 'enemy' ? 860 : 1100, q: 0.65, pan });
      this._noise({ dur: 0.038, gain: 0.22 * strength, filter: 'highpass', freq: 3000, q: 0.5, pan });
      this._tone({ freq: 176, to: 48, type: 'triangle', dur: 0.115, gain: 0.38 * strength, pan });
      if (kind !== 'enemy') {
        this._tone({ freq: 96, to: 43, type: 'sine', dur: 0.16, gain: 0.24 * strength, pan });
        this._noise({ dur: 0.24, gain: 0.06 * strength, filter: 'lowpass', freq: 520, q: 0.35, delay: 0.03, pan });
      }
    }
  }

  enemyShot(distance = 20, pan = 0, sniper = false) {
    if (!this._ready()) return;
    const strength = Math.max(0.12, Math.min(0.62, 9.5 / (distance + 14)));
    const delay = Math.min(0.13, distance / 850);
    const k = sniper ? 'sniper' : 'enemy';
    const t0 = this.ctx.currentTime + delay;
    // Inline the same synthesis with a distance-based gain and stereo placement.
    this._enemyDelayed(k, distance, pan, strength, delay, t0);
  }

  _enemyDelayed(kind, distance, pan, strength, delay, t0) {
    if (kind === 'sniper') {
      this._noise({ dur: 0.3, gain: 0.6 * strength, filter: 'lowpass', freq: 1500, q: 0.5, pan, delay });
      this._tone({ freq: 120, to: 36, type: 'triangle', dur: 0.3, gain: 0.42 * strength, pan, delay });
    } else {
      this._noise({ dur: 0.125, gain: 0.52 * strength, filter: 'lowpass', freq: Math.max(500, 2600 - distance * 22), q: 0.6, pan, delay });
      this._tone({ freq: 140, to: 48, type: 'triangle', dur: 0.11, gain: 0.28 * strength, pan, delay });
    }
  }

  empty() {
    this._tone({ freq: 1450, to: 900, type: 'square', dur: 0.024, gain: 0.045 });
    this._noise({ dur: 0.035, gain: 0.09, filter: 'highpass', freq: 1900, q: 0.6 });
  }

  reloadStart(duration, empty = false) {
    this._noise({ dur: 0.075, gain: 0.1, filter: 'lowpass', freq: 820, q: 0.6, delay: 0.06 });
    this._tone({ freq: 430, to: 280, type: 'triangle', dur: 0.045, gain: 0.07, delay: 0.08 });
    this._noise({ dur: 0.07, gain: 0.13, filter: 'bandpass', freq: 1550, q: 1.2, delay: duration * 0.46 });
    this._tone({ freq: 260, to: 170, type: 'square', dur: 0.035, gain: 0.045, delay: duration * 0.5 });
    this._noise({ dur: 0.065, gain: 0.16, filter: 'bandpass', freq: 2050, q: 1.4, delay: duration * 0.78 });
    this._tone({ freq: 520, to: 300, type: 'triangle', dur: 0.055, gain: 0.075, delay: duration * 0.88 });
    if (empty) {
      this._tone({ freq: 380, to: 610, type: 'square', dur: 0.045, gain: 0.05, delay: duration * 0.26 });
      this._noise({ dur: 0.04, gain: 0.1, filter: 'bandpass', freq: 2800, q: 1.2, delay: duration * 0.31 });
    }
  }

  weaponSwitch() {
    this._noise({ dur: 0.13, gain: 0.085, filter: 'bandpass', freq: 1100, q: 0.6 });
    this._tone({ freq: 410, to: 250, type: 'triangle', dur: 0.06, gain: 0.065, delay: 0.09 });
    this._noise({ dur: 0.04, gain: 0.11, filter: 'highpass', freq: 2200, q: 0.8, delay: 0.22 });
  }

  hit(kind = 'body') {
    if (kind === 'kill') {
      this._tone({ freq: 1120, to: 820, type: 'triangle', dur: 0.06, gain: 0.19 });
      this._tone({ freq: 620, to: 390, type: 'sine', dur: 0.13, gain: 0.22, delay: 0.045 });
      this._noise({ dur: 0.045, gain: 0.1, filter: 'bandpass', freq: 2600, q: 1.2 });
    } else if (kind === 'head') {
      this._tone({ freq: 1560, to: 1040, type: 'triangle', dur: 0.06, gain: 0.19 });
      this._noise({ dur: 0.03, gain: 0.09, filter: 'bandpass', freq: 3400, q: 1 });
    } else {
      this._tone({ freq: 1040, to: 720, type: 'triangle', dur: 0.055, gain: 0.15 });
      this._noise({ dur: 0.025, gain: 0.06, filter: 'bandpass', freq: 2400, q: 1 });
    }
  }

  hurt() {
    this._tone({ freq: 92, to: 48, type: 'sine', dur: 0.16, gain: 0.3 });
    this._noise({ dur: 0.085, gain: 0.15, filter: 'lowpass', freq: 700, q: 0.6 });
    this._tone({ freq: 220, to: 110, type: 'sawtooth', dur: 0.1, gain: 0.055 });
  }

  stormTick() {
    this._tone({ freq: 190, to: 150, type: 'sine', dur: 0.15, gain: 0.085 });
    this._noise({ dur: 0.16, gain: 0.055, filter: 'bandpass', freq: 920, q: 1.6 });
  }

  step(surface = 'ground', alt = 0) {
    const concrete = surface === 'concrete' || surface === 'metal' || surface === 'wood';
    this._noise({ dur: 0.075, gain: concrete ? 0.07 : 0.06, filter: 'lowpass', freq: concrete ? 620 : 390, q: 0.5, pan: alt * 0.12 });
    if (concrete) this._noise({ dur: 0.035, gain: 0.03, filter: 'bandpass', freq: 1850, q: 1.0, pan: alt * 0.12 });
  }

  jump() {
    this._noise({ dur: 0.085, gain: 0.07, filter: 'bandpass', freq: 820, q: 0.5 });
  }

  land() {
    this._noise({ dur: 0.13, gain: 0.15, filter: 'lowpass', freq: 240, q: 0.5 });
    this._tone({ freq: 78, to: 46, type: 'sine', dur: 0.12, gain: 0.15 });
  }

  pickup() {
    this._tone({ freq: 620, type: 'triangle', dur: 0.085, gain: 0.1 });
    this._tone({ freq: 930, type: 'triangle', dur: 0.09, gain: 0.095, delay: 0.06 });
    this._tone({ freq: 1240, type: 'sine', dur: 0.11, gain: 0.075, delay: 0.12 });
    this._noise({ dur: 0.08, gain: 0.055, filter: 'bandpass', freq: 1900, q: 0.8 });
  }

  heal() {
    this._tone({ freq: 390, to: 680, type: 'sine', dur: 0.55, gain: 0.085 });
    this._tone({ freq: 585, to: 1020, type: 'sine', dur: 0.7, gain: 0.06, delay: 0.14 });
    this._noise({ dur: 0.35, gain: 0.04, filter: 'bandpass', freq: 2100, q: 0.7, delay: 0.08 });
  }

  zoneAlert() {
    this._tone({ freq: 590, type: 'triangle', dur: 0.16, gain: 0.09 });
    this._tone({ freq: 760, type: 'triangle', dur: 0.2, gain: 0.09, delay: 0.19 });
  }

  drop(duration = 3.2) {
    if (!this._ready()) return;
    this._noise({ dur: duration, gain: 0.2, filter: 'bandpass', freq: 480, freqTo: 180, q: 0.45, attack: 0.22 });
    this._noise({ dur: duration * 0.85, gain: 0.085, filter: 'highpass', freq: 1600, q: 0.4, attack: 0.5 });
    this._tone({ freq: 72, to: 44, type: 'sine', dur: duration, gain: 0.11, attack: 0.3 });
  }

  victory() {
    const notes = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99];
    notes.forEach((f, i) => {
      this._tone({ freq: f, type: 'triangle', dur: 1.2 - i * 0.08, gain: 0.12, delay: i * 0.11, attack: 0.025 });
      this._tone({ freq: f * 2, type: 'sine', dur: 0.8, gain: 0.035, delay: i * 0.11, attack: 0.01 });
    });
    this._noise({ dur: 1.7, gain: 0.06, filter: 'bandpass', freq: 3200, q: 0.6, delay: 0.25, attack: 0.3 });
  }

  defeat() {
    const notes = [220, 196, 164.81, 130.81];
    notes.forEach((f, i) => {
      this._tone({ freq: f, to: f * 0.94, type: 'triangle', dur: 1.1, gain: 0.12, delay: i * 0.22, attack: 0.025 });
      this._tone({ freq: f / 2, type: 'sine', dur: 1.4, gain: 0.09, delay: i * 0.22, attack: 0.03 });
    });
    this._noise({ dur: 0.9, gain: 0.06, filter: 'lowpass', freq: 260, q: 0.4, delay: 0.1 });
  }
}
