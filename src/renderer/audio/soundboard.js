/**
 * Fish Gemini - Soundpad
 * Web Audio soundboard: load short audio clips, trigger them from pads or
 * hotkeys, mix them through a master gain, and expose an analyser-derived
 * audio state so the koi dance along to the pad audio itself.
 */

export const PAD_KEYS = [
  'KeyQ',
  'KeyW',
  'KeyE',
  'KeyR',
  'KeyA',
  'KeyS',
  'KeyD',
  'KeyF',
  'KeyZ',
  'KeyX',
  'KeyC',
  'KeyV',
];

export const MAX_PADS = PAD_KEYS.length;

// Normalized spectrum split points for the bass / mid / treble bands.
const BAND_EDGES = [0.08, 0.35, 1.0];
const BAND_KEYS = ['bass', 'mid', 'treble'];

/**
 * Average a byte frequency spectrum into bass / mid / treble levels in [0, 1].
 * Pure helper (unit-testable without Web Audio).
 */
export function splitBands(freqData) {
  const out = { bass: 0, mid: 0, treble: 0 };
  if (!freqData || !freqData.length) return out;

  const n = freqData.length;
  const edges = [0, Math.floor(n * BAND_EDGES[0]), Math.floor(n * BAND_EDGES[1]), n];

  for (let b = 0; b < 3; b++) {
    const start = edges[b];
    const end = edges[b + 1];
    if (end <= start) continue;
    let sum = 0;
    for (let i = start; i < end; i++) sum += freqData[i];
    out[BAND_KEYS[b]] = sum / (end - start) / 255;
  }
  return out;
}

export class Soundboard {
  constructor({ maxPads = MAX_PADS } = {}) {
    this.maxPads = maxPads;
    this.pads = []; // { id, name, buffer }

    this._ctx = null;
    this._master = null;
    this._analyser = null;
    this._freq = null;
    this._time = null;
    this._sources = new Set();
    this._nextId = 1;
    this._volume = 0.8;
    this._energyAvg = 0;
    this._beatCooldown = 0;
  }

  _ensureContext() {
    if (this._ctx) return this._ctx;
    const Ctx = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : null;
    if (!Ctx) return null;

    this._ctx = new Ctx();
    this._master = this._ctx.createGain();
    this._master.gain.value = this._volume;

    this._analyser = this._ctx.createAnalyser();
    this._analyser.fftSize = 512;
    this._analyser.smoothingTimeConstant = 0.72;
    this._freq = new Uint8Array(this._analyser.frequencyBinCount);
    this._time = new Uint8Array(this._analyser.fftSize);

    this._master.connect(this._analyser);
    this._analyser.connect(this._ctx.destination);
    return this._ctx;
  }

  async unlock() {
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore: playback will resume on the next user gesture.
      }
    }
    return ctx.state === 'running';
  }

  /**
   * Decode an audio file (ArrayBuffer) and register it as a pad.
   * Returns the created pad, or null when decoding is not possible.
   */
  async loadSound(name, arrayBuffer) {
    const ctx = this._ensureContext();
    if (!ctx || !arrayBuffer) return null;

    const buffer = arrayBuffer.slice(0);
    const decoded = await new Promise((resolve, reject) => {
      const maybePromise = ctx.decodeAudioData(buffer, resolve, reject);
      if (maybePromise && typeof maybePromise.catch === 'function') maybePromise.catch(reject);
    });

    const pad = { id: this._nextId++, name, buffer: decoded };
    this.pads.push(pad);
    while (this.pads.length > this.maxPads) this.pads.shift();
    return pad;
  }

  play(index) {
    const pad = this.pads[index];
    if (!pad) return false;
    const ctx = this._ensureContext();
    if (!ctx) return false;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const source = ctx.createBufferSource();
    source.buffer = pad.buffer;
    source.connect(this._master);
    source.onended = () => this._sources.delete(source);
    this._sources.add(source);
    source.start();
    return true;
  }

  stopAll() {
    for (const source of [...this._sources]) {
      try {
        source.stop();
      } catch {
        // Already stopped.
      }
    }
    this._sources.clear();
  }

  isPlaying() {
    return this._sources.size > 0;
  }

  removePad(index) {
    if (index < 0 || index >= this.pads.length) return false;
    this.pads.splice(index, 1);
    return true;
  }

  getVolume() {
    return this._volume;
  }

  setVolume(volume) {
    const v = Math.max(0, Math.min(1, Number(volume) || 0));
    this._volume = v;
    if (this._master && this._ctx) {
      this._master.gain.setTargetAtTime(v, this._ctx.currentTime, 0.02);
    }
    return this._volume;
  }

  /**
   * Analyser state shaped like the AudioAnalyzer output, so the dance
   * choreographer can react to soundpad audio when no other source is active.
   */
  getAudioState(dt = 1 / 60) {
    const inactive = {
      active: false,
      energy: 0,
      bass: 0,
      mid: 0,
      treble: 0,
      beat: false,
      beatDrop: false,
      buildup: 0,
      bpmPhase: 0,
      source: 'soundpad',
    };
    if (!this._analyser || !this.isPlaying()) return inactive;

    this._analyser.getByteFrequencyData(this._freq);
    this._analyser.getByteTimeDomainData(this._time);

    let sumSq = 0;
    for (let i = 0; i < this._time.length; i++) {
      const v = (this._time[i] - 128) / 128;
      sumSq += v * v;
    }
    const rms = Math.sqrt(sumSq / this._time.length);
    const bands = splitBands(this._freq);

    this._energyAvg = this._energyAvg * 0.92 + rms * 0.08;
    this._beatCooldown = Math.max(0, this._beatCooldown - dt);
    const beat = rms > this._energyAvg * 1.35 && rms > 0.03 && this._beatCooldown <= 0;
    if (beat) this._beatCooldown = 0.16;

    return {
      active: rms > 0.004,
      energy: Math.min(1, rms * 6 + bands.bass * 0.3),
      bass: bands.bass,
      mid: bands.mid,
      treble: bands.treble,
      beat,
      beatDrop: false,
      buildup: 0,
      bpmPhase: 0,
      source: 'soundpad',
    };
  }
}
