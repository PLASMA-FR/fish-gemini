/**
 * ChiptuneAudio
 * Procedural 8-bit NES/arcade Web Audio API soundtrack & retro SFX engine.
 * Zero external audio files required; handles AudioContext autoplay resume safely.
 */

const NOTE_FREQ = {
  C2: 65.41, D2: 73.42, E2: 82.41, F2: 87.31, G2: 98.0, A2: 110.0, B2: 123.47,
  C3: 130.81, D3: 146.83, Eb3: 155.56, E3: 164.81, F3: 174.61, G3: 196.0, A3: 220.0, B3: 246.94,
  C4: 261.63, D4: 293.66, Eb4: 311.13, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880.0, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98,
};

// 8-bar (128 16th-note step) upbeat aquatic arcade lead melody (null = rest)
const LEAD_PATTERN = [
  // Bar 1 (C major)
  'E5', null, 'G5', null, 'C6', null, 'G5', null, 'A5', null, 'G5', 'E5', 'D5', null, 'E5', null,
  // Bar 2 (A minor)
  'C5', null, 'E5', null, 'A5', null, 'G5', null, 'E5', null, 'D5', 'C5', 'E5', null, null, null,
  // Bar 3 (F major)
  'F5', null, 'A5', null, 'C6', null, 'A5', null, 'G5', null, 'F5', 'E5', 'D5', null, 'F5', null,
  // Bar 4 (G major turnaround)
  'G5', null, 'B5', null, 'D6', null, 'B5', 'A5', 'G5', null, 'E5', null, 'D5', null, null, null,
  // Bar 5 (C major variation — brighter jump!)
  'G5', null, 'C6', null, 'E6', null, 'D6', 'C6', 'A5', null, 'C6', null, 'G5', null, 'E5', null,
  // Bar 6 (A minor bouncy)
  'A5', null, 'G5', 'E5', 'C5', null, 'E5', 'G5', 'A5', null, 'E5', null, 'D5', null, 'C5', null,
  // Bar 7 (F -> G build)
  'F5', 'G5', 'A5', null, 'C6', null, 'A5', 'G5', 'B5', null, 'A5', 'G5', 'D6', null, 'B5', null,
  // Bar 8 (C major resolve)
  'C6', null, 'G5', null, 'E5', 'G5', 'C6', null, 'D6', null, 'C6', null, 'G5', null, null, null,
];

// 8-bar bouncing triangle bassline (16th steps)
const BASS_PATTERN = [
  // Bar 1 (C)
  'C3', null, null, 'C3', 'G2', null, 'C3', null, 'C3', null, 'G2', null, 'A2', null, 'B2', null,
  // Bar 2 (Am)
  'A2', null, null, 'A2', 'E2', null, 'A2', null, 'A2', null, 'E2', null, 'G2', null, 'A2', null,
  // Bar 3 (F)
  'F2', null, null, 'F2', 'C3', null, 'F2', null, 'F2', null, 'C3', null, 'F2', null, 'A2', null,
  // Bar 4 (G)
  'G2', null, null, 'G2', 'D3', null, 'G2', null, 'G2', null, 'D3', null, 'B2', null, 'G2', null,
  // Bar 5 (C)
  'C3', null, 'G2', null, 'C3', null, 'E3', null, 'C3', null, 'G2', null, 'E2', null, 'G2', null,
  // Bar 6 (Am)
  'A2', null, 'E2', null, 'A2', null, 'C3', null, 'A2', null, 'E2', null, 'G2', null, 'E2', null,
  // Bar 7 (F -> G)
  'F2', null, 'C3', null, 'F2', null, 'A2', null, 'G2', null, 'D3', null, 'G2', null, 'B2', null,
  // Bar 8 (C)
  'C3', null, 'G2', null, 'C3', null, 'E3', null, 'G2', null, 'B2', null, 'C3', null, null, null,
];

// Chord arpeggios per bar (3-note cycle across 16th steps)
const BAR_ARPS = [
  ['C4', 'E4', 'G4', 'C5'], // Bar 1: C
  ['A3', 'C4', 'E4', 'A4'], // Bar 2: Am
  ['F3', 'A3', 'C4', 'F4'], // Bar 3: F
  ['G3', 'B3', 'D4', 'G4'], // Bar 4: G
  ['C4', 'E4', 'G4', 'E4'], // Bar 5: C
  ['A3', 'C4', 'E4', 'C4'], // Bar 6: Am
  ['F3', 'A3', 'G3', 'B3'], // Bar 7: F -> G
  ['C4', 'E4', 'G4', 'C5'], // Bar 8: C
];

const BPM = 142;
const STEP_SEC = 60 / BPM / 4; // 16th note (~0.1056s)
const LOOKAHEAD_SEC = 0.14;
const SCHEDULER_INTERVAL_MS = 35;

export class ChiptuneAudio {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.musicGain = null;
    this.sfxGain = null;
    this._noiseBuffer = null;

    this._muted = false;
    this._musicPlaying = false;
    this._schedulerId = null;
    this._nextStepTime = 0;
    this._step = 0;
  }

  _ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.65;
      this.masterGain.connect(this.ctx.destination);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = this._muted ? 0 : 0.24;
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.34;
      this.sfxGain.connect(this.masterGain);

      this._createNoiseBuffer();
    }
    return this.ctx;
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const length = Math.floor(this.ctx.sampleRate * 0.5);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // Crisp LFSR-like quantized noise for authentic 8-bit percussion
    let lfsr = 0x7fff;
    for (let i = 0; i < length; i++) {
      const bit = ((lfsr >> 0) ^ (lfsr >> 1)) & 1;
      lfsr = (lfsr >> 1) | (bit << 14);
      data[i] = (lfsr & 1) ? 0.8 : -0.8;
    }
    this._noiseBuffer = buffer;
  }

  /**
   * Call on any user click/keydown to safely unlock Web Audio autoplay policy.
   */
  unlock() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  isMuted() {
    return this._muted;
  }

  setMuted(muted) {
    this._muted = !!muted;
    if (this.ctx && this.musicGain) {
      const now = this.ctx.currentTime;
      this.musicGain.gain.cancelScheduledValues(now);
      this.musicGain.gain.setTargetAtTime(this._muted ? 0 : 0.24, now, 0.02);
    }
    return this._muted;
  }

  toggleMute() {
    return this.setMuted(!this._muted);
  }

  startMusic() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    if (this._musicPlaying) return;

    this._musicPlaying = true;
    this._step = 0;
    this._nextStepTime = ctx.currentTime + 0.05;
    this._schedulerId = window.setInterval(() => this._schedule(), SCHEDULER_INTERVAL_MS);
  }

  stopMusic() {
    this._musicPlaying = false;
    if (this._schedulerId !== null) {
      clearInterval(this._schedulerId);
      this._schedulerId = null;
    }
  }

  _schedule() {
    if (!this._musicPlaying || !this.ctx) return;
    if (this.ctx.state === 'suspended') {
      // Advance clock reference cleanly while waiting for gesture unlock
      this._nextStepTime = this.ctx.currentTime + 0.05;
      return;
    }

    const horizon = this.ctx.currentTime + LOOKAHEAD_SEC;
    // Guard against huge catch-up bursts after tab throttling
    if (this._nextStepTime < this.ctx.currentTime - 0.3) {
      this._nextStepTime = this.ctx.currentTime + 0.03;
    }

    while (this._nextStepTime < horizon) {
      this._scheduleStep(this._step, this._nextStepTime);
      this._nextStepTime += STEP_SEC;
      this._step = (this._step + 1) % LEAD_PATTERN.length;
    }
  }

  _scheduleStep(step, time) {
    if (this._muted) return;

    // 1. Lead Square Melody
    const leadNote = LEAD_PATTERN[step];
    if (leadNote && NOTE_FREQ[leadNote]) {
      this._playTone(NOTE_FREQ[leadNote], time, STEP_SEC * 1.45, 'square', 0.22, this.musicGain);
    }

    // 2. Triangle Bassline
    const bassNote = BASS_PATTERN[step];
    if (bassNote && NOTE_FREQ[bassNote]) {
      this._playTone(NOTE_FREQ[bassNote], time, STEP_SEC * 1.6, 'triangle', 0.36, this.musicGain);
    }

    // 3. Fast 16th Pulse Arpeggio
    const barIndex = Math.floor(step / 16) % BAR_ARPS.length;
    const arpNotes = BAR_ARPS[barIndex];
    const arpNote = arpNotes[step % arpNotes.length];
    if (arpNote && NOTE_FREQ[arpNote]) {
      this._playTone(NOTE_FREQ[arpNote], time, STEP_SEC * 0.65, 'square', 0.065, this.musicGain);
    }

    // 4. Retro Percussion (kick on 0, 8; snare on 4, 12; hi-hat on odd 8ths)
    const beatStep = step % 16;
    if (beatStep === 0 || beatStep === 8 || beatStep === 10) {
      this._playKick(time, beatStep === 10 ? 0.16 : 0.26);
    }
    if (beatStep === 4 || beatStep === 12) {
      this._playNoiseHit(time, 0.075, 1900, 0.14, this.musicGain);
    } else if (beatStep % 2 === 1) {
      this._playNoiseHit(time, 0.025, 6500, 0.055, this.musicGain);
    }
  }

  _playTone(freq, startTime, duration, type, volume, dest) {
    if (!this.ctx || !dest) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0008, startTime + duration);

    osc.connect(gain);
    gain.connect(dest);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.015);
  }

  _playKick(startTime, volume) {
    if (!this.ctx || !this.musicGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, startTime);
    osc.frequency.exponentialRampToValueAtTime(42, startTime + 0.085);

    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.095);

    osc.connect(gain);
    gain.connect(this.musicGain);
    osc.start(startTime);
    osc.stop(startTime + 0.11);
  }

  _playNoiseHit(startTime, duration, filterFreq, volume, dest) {
    if (!this.ctx || !this._noiseBuffer || !dest) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(filterFreq, startTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(volume, startTime);
    gain.gain.exponentialRampToValueAtTime(0.001, startTime + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(dest);

    src.start(startTime);
    src.stop(startTime + duration + 0.015);
  }

  // ==================== Retro 8-Bit Sound Effects ====================

  playStart() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = ctx.currentTime + 0.01;
    const notes = ['C5', 'E5', 'G5', 'C6'];
    notes.forEach((n, i) => {
      this._playTone(NOTE_FREQ[n], now + i * 0.065, 0.12, 'square', 0.28, this.sfxGain);
    });
  }

  playChomp(combo = 0) {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = ctx.currentTime;
    const semitoneBoost = Math.min(Math.max(0, combo), 12);
    const pitchMult = Math.pow(2, semitoneBoost / 12);

    // Classic upbeat 2-step retro gulp/coin chirp
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(320 * pitchMult, now);
    osc.frequency.setValueAtTime(520 * pitchMult, now + 0.035);
    osc.frequency.exponentialRampToValueAtTime(780 * pitchMult, now + 0.095);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.12);

    // Subtle crisp bubble/splash pop
    this._playNoiseHit(now, 0.035, 3200, 0.1, this.sfxGain);
  }

  playLevelUp() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = ctx.currentTime + 0.01;
    const fanfare = ['C5', 'E5', 'G5', 'C6', 'E6', 'G6'];
    fanfare.forEach((n, i) => {
      const dur = i === fanfare.length - 1 ? 0.32 : 0.095;
      this._playTone(NOTE_FREQ[n], now + i * 0.068, dur, 'square', 0.3, this.sfxGain);
      // Warm octave-lower triangle harmony on final chord
      if (i >= 3) {
        this._playTone(NOTE_FREQ[n] * 0.5, now + i * 0.068, dur, 'triangle', 0.22, this.sfxGain);
      }
    });
  }

  playHurt() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.linearRampToValueAtTime(140, now + 0.09);
    osc.frequency.linearRampToValueAtTime(72, now + 0.22);

    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);

    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.26);

    this._playNoiseHit(now, 0.12, 600, 0.24, this.sfxGain);
  }

  playGameOver() {
    const ctx = this._ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});

    const now = ctx.currentTime + 0.02;
    const descent = [
      { note: 'E4', delay: 0.0, dur: 0.22 },
      { note: 'Eb4', delay: 0.21, dur: 0.22 },
      { note: 'D4', delay: 0.42, dur: 0.22 },
      { note: 'C4', delay: 0.63, dur: 0.55 },
    ];
    for (const step of descent) {
      this._playTone(NOTE_FREQ[step.note], now + step.delay, step.dur, 'square', 0.26, this.sfxGain);
      this._playTone(NOTE_FREQ[step.note] * 0.5, now + step.delay, step.dur, 'triangle', 0.22, this.sfxGain);
    }
  }

  dispose() {
    this.stopMusic();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
