/**
 * AudioAnalyzer
 * Real-time audio energy, FFT band extraction, beat onset & beat-drop detection.
 * Supports four sources:
 *   - 'system': System playback loopback via getDisplayMedia({ video: true, audio: true })
 *               (Electron's setDisplayMediaRequestHandler grants loopback automatically;
 *               video tracks are stopped immediately so only audio runs).
 *               Gracefully falls back to 'mic', then 'demo' if unavailable.
 *   - 'mic':    Microphone input via getUserMedia({ audio: true }), falling back to 'demo'.
 *   - 'demo':   Built-in deterministic 124 BPM electronic beat clock with 8-bar cycle
 *               (4-bar groove -> 2-bar rising buildup -> massive beat drop -> 2-bar peak).
 *   - 'off':    Inactive; fish relax smoothly back to ambient swimming.
 */

const VALID_SOURCES = new Set(['system', 'mic', 'demo', 'off']);
const SILENCE_THRESHOLD = 0.026;
const SILENCE_TIMEOUT_SEC = 2.0;

export class AudioAnalyzer {
  constructor() {
    this.source = 'off';
    this.requestedSource = 'off';
    this.fallbackReason = null;

    this.ctx = null;
    this.analyser = null;
    this.freqData = null;
    this.stream = null;
    this.sourceNode = null;

    this._opId = 0;

    // Rolling histories for beat & drop detection (~0.75s bass, ~1.5s energy at 60fps)
    this._bassHistory = new Float32Array(45);
    this._bassIdx = 0;
    this._bassCount = 0;

    this._energyHistory = new Float32Array(90);
    this._energyIdx = 0;
    this._energyCount = 0;

    // Smoothed outputs
    this._energy = 0;
    this._bass = 0;
    this._mid = 0;
    this._treble = 0;
    this._buildup = 0;
    this._bpmPhase = 0;

    // Timing & detection state
    this._elapsed = 0;
    this._silenceTimer = SILENCE_TIMEOUT_SEC;
    this._active = false;
    this._lastBeatTime = -10;
    this._lastDropTime = -10;
    this._estimatedBeatPeriod = 60 / 124;

    // Demo beat synthesizer clock (124 BPM, 8-bar = 32-beat cycle)
    this._demoBpm = 124;
    this._demoTime = 0;
    this._lastDemoBeatIndex = -1;
  }

  getSource() {
    return this.source;
  }

  getRequestedSource() {
    return this.requestedSource;
  }

  _ensureAudioContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (!this.analyser && this.ctx) {
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.72;
      this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
    }
    return this.ctx;
  }

  _cleanupStream() {
    if (this.sourceNode) {
      try {
        this.sourceNode.disconnect();
      } catch (_) {
        // Ignore already disconnected node
      }
      this.sourceNode = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        try {
          track.stop();
        } catch (_) {
          // Ignore track stop errors
        }
      }
      this.stream = null;
    }
  }

  _resetDetectors() {
    this._bassHistory.fill(0);
    this._bassIdx = 0;
    this._bassCount = 0;
    this._energyHistory.fill(0);
    this._energyIdx = 0;
    this._energyCount = 0;
    this._buildup = 0;
    this._lastBeatTime = -10;
    this._lastDropTime = -10;
  }

  async setSource(source) {
    const target = VALID_SOURCES.has(source) ? source : 'off';
    const opId = ++this._opId;
    this.requestedSource = target;
    this.fallbackReason = null;
    this._cleanupStream();
    this._resetDetectors();

    if (target === 'off') {
      this.source = 'off';
      this._active = false;
      this._silenceTimer = SILENCE_TIMEOUT_SEC;
      return this.source;
    }

    if (target === 'demo') {
      this._activateDemo();
      return this.source;
    }

    if (target === 'system') {
      const ok = await this._trySystemAudio(opId);
      if (opId !== this._opId) return this.source;
      if (ok) return this.source;

      // Graceful fallback: try mic first, then built-in demo beat
      const micOk = await this._tryMicAudio(opId);
      if (opId !== this._opId) return this.source;
      if (micOk) {
        this.fallbackReason = 'system-unavailable-using-mic';
        return this.source;
      }

      this.fallbackReason = 'system-unavailable-using-demo';
      this._activateDemo();
      return this.source;
    }

    if (target === 'mic') {
      const micOk = await this._tryMicAudio(opId);
      if (opId !== this._opId) return this.source;
      if (micOk) return this.source;

      this.fallbackReason = 'mic-unavailable-using-demo';
      this._activateDemo();
      return this.source;
    }

    return this.source;
  }

  _activateDemo() {
    this.source = 'demo';
    this._demoTime = 0;
    this._lastDemoBeatIndex = -1;
    this._silenceTimer = 0;
    this._active = true;
    this._bpmPhase = 0;
  }

  async _trySystemAudio(opId) {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });

      // Immediately stop video tracks so only audio loopback runs
      for (const vTrack of stream.getVideoTracks()) {
        try {
          vTrack.stop();
        } catch (_) {
          // Ignore
        }
      }

      if (opId !== this._opId) {
        for (const t of stream.getTracks()) t.stop();
        return false;
      }

      const audioTracks = stream.getAudioTracks();
      if (!audioTracks || audioTracks.length === 0) {
        for (const t of stream.getTracks()) t.stop();
        return false;
      }

      const ctx = this._ensureAudioContext();
      if (!ctx) {
        for (const t of stream.getTracks()) t.stop();
        return false;
      }
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      this.stream = stream;
      this.sourceNode = ctx.createMediaStreamSource(stream);
      // Connect ONLY to analyser (never destination) to avoid feedback loops
      this.sourceNode.connect(this.analyser);
      this.source = 'system';
      this._silenceTimer = 0;
      this._active = false;

      // Handle unexpected track end gracefully
      audioTracks[0].addEventListener('ended', () => {
        if (this.source === 'system' && this.stream === stream) {
          this._active = false;
          this._silenceTimer = SILENCE_TIMEOUT_SEC;
        }
      });

      return true;
    } catch (_) {
      return false;
    }
  }

  async _tryMicAudio(opId) {
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      return false;
    }
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (_) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (_err) {
        return false;
      }
    }

    if (opId !== this._opId) {
      for (const t of stream.getTracks()) t.stop();
      return false;
    }

    const ctx = this._ensureAudioContext();
    if (!ctx) {
      for (const t of stream.getTracks()) t.stop();
      return false;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    this.stream = stream;
    this.sourceNode = ctx.createMediaStreamSource(stream);
    this.sourceNode.connect(this.analyser);
    this.source = 'mic';
    this._silenceTimer = 0;
    this._active = false;
    return true;
  }

  /**
   * Advance analyzer by dt seconds and return current musical features.
   */
  update(dt) {
    const step = Math.min(Math.max(Number.isFinite(dt) ? dt : 0.016, 0.001), 0.1);
    this._elapsed += step;

    if (this.source === 'off') {
      const decay = Math.exp(-step * 6.0);
      this._energy *= decay;
      this._bass *= decay;
      this._mid *= decay;
      this._treble *= decay;
      this._buildup *= decay;
      this._active = false;
      return {
        active: false,
        energy: this._energy < 0.001 ? 0 : this._energy,
        bass: this._bass < 0.001 ? 0 : this._bass,
        mid: this._mid < 0.001 ? 0 : this._mid,
        treble: this._treble < 0.001 ? 0 : this._treble,
        beat: false,
        beatDrop: false,
        buildup: 0,
        bpmPhase: 0,
        source: 'off',
      };
    }

    if (this.source === 'demo') {
      return this._updateDemo(step);
    }

    return this._updateLiveFFT(step);
  }

  /**
   * Deterministic 124 BPM synthetic beat envelope:
   * 8-bar (32-beat, ~15.5s) repeating electronic dance cycle:
   *   Beats  0..15 (Bars 1-4): Upbeat four-on-the-floor groove
   *   Beats 16..23 (Bars 5-6): Rising tension buildup (huddle cue) with accelerating snare roll
   *   Beat  24     (Bar  7):   MASSIVE BEAT DROP (radial burst cue!)
   *   Beats 24..31 (Bars 7-8): High-energy drop peak section
   */
  _updateDemo(dt) {
    this._demoTime += dt;
    const beatSec = 60 / this._demoBpm;
    const beatFloat = this._demoTime / beatSec;
    const beatIndex = Math.floor(beatFloat);
    const phase = beatFloat - beatIndex;
    const beatInCycle = beatIndex % 32;
    const isNewBeat = beatIndex !== this._lastDemoBeatIndex;
    this._lastDemoBeatIndex = beatIndex;

    const inBuildup = beatInCycle >= 16 && beatInCycle < 24;
    const inDropPeak = beatInCycle >= 24;

    // Buildup envelope ramps cleanly 0 -> 1 across beats 16..23, drops cleanly at beat 24
    let buildup = 0;
    if (inBuildup) {
      buildup = Math.min(1, ((beatInCycle - 16) + phase) / 8);
    }

    // Kick / bass envelope
    let bass;
    if (inBuildup && beatInCycle >= 22) {
      // Classic pre-drop bass pull-back with double-time snare roll
      const rollPhase = (phase * 4) % 1;
      bass = 0.22 + 0.25 * Math.exp(-rollPhase * 6.0);
    } else if (inDropPeak) {
      // Huge punchy drop kick + sub swell
      bass = Math.min(1, 0.25 + 0.78 * Math.exp(-phase * 5.2));
    } else {
      // Energetic four-on-the-floor groove
      bass = Math.min(1, 0.16 + 0.68 * Math.exp(-phase * 6.0));
    }

    // Mid synth chord / arpeggio groove
    const arpPulse = 0.5 + 0.5 * Math.sin((beatFloat * 2) * Math.PI * 2);
    let mid = (inDropPeak ? 0.55 : 0.38) + 0.28 * arpPulse;
    if (inBuildup) {
      mid = 0.35 + buildup * 0.5;
    }

    // Crisp offbeat hi-hat & riser treble
    const offbeatDist = Math.abs(phase - 0.5);
    const hihat = Math.exp(-offbeatDist * 14.0) * 0.55;
    let treble = 0.18 + hihat + (inDropPeak ? 0.22 : 0.08);
    if (inBuildup) {
      const rollRate = beatInCycle >= 20 ? 4 : 2;
      const rollHit = Math.exp(-((phase * rollRate) % 1) * 8.0);
      treble = Math.min(1, 0.25 + buildup * 0.55 + rollHit * 0.35);
    }

    const beat = isNewBeat;
    const beatDrop = isNewBeat && beatInCycle === 24;

    let energy = bass * 0.48 + mid * 0.32 + treble * 0.2;
    if (beatDrop) energy = 1.0;

    // Gentle smoothing while keeping beats crisp
    this._bass += (bass - this._bass) * Math.min(1, dt * 22);
    this._mid += (mid - this._mid) * Math.min(1, dt * 16);
    this._treble += (treble - this._treble) * Math.min(1, dt * 20);
    this._energy += (energy - this._energy) * Math.min(1, dt * 18);
    this._buildup = buildup;
    this._bpmPhase = phase;
    this._active = true;

    return {
      active: true,
      energy: Math.min(1, Math.max(0, this._energy)),
      bass: Math.min(1, Math.max(0, this._bass)),
      mid: Math.min(1, Math.max(0, this._mid)),
      treble: Math.min(1, Math.max(0, this._treble)),
      beat,
      beatDrop,
      buildup: this._buildup,
      bpmPhase: this._bpmPhase,
      source: 'demo',
    };
  }

  _updateLiveFFT(dt) {
    if (!this.analyser || !this.freqData || !this.ctx) {
      return {
        active: false,
        energy: 0,
        bass: 0,
        mid: 0,
        treble: 0,
        beat: false,
        beatDrop: false,
        buildup: 0,
        bpmPhase: 0,
        source: this.source,
      };
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }

    this.analyser.getByteFrequencyData(this.freqData);

    const sampleRate = this.ctx.sampleRate || 48000;
    const binHz = sampleRate / this.analyser.fftSize;
    const binCount = this.freqData.length;

    const bandAvg = (minHz, maxHz) => {
      const start = Math.max(1, Math.floor(minHz / binHz));
      const end = Math.min(binCount - 1, Math.ceil(maxHz / binHz));
      if (end < start) return 0;
      let sum = 0;
      for (let i = start; i <= end; i++) {
        sum += this.freqData[i];
      }
      const norm = sum / ((end - start + 1) * 255);
      return Math.pow(Math.min(1, norm * 1.15), 0.85);
    };

    const rawBass = bandAvg(20, 250);
    const rawMid = bandAvg(250, 2000);
    const rawTreble = bandAvg(2000, 10000);
    const rawEnergy = rawBass * 0.5 + rawMid * 0.32 + rawTreble * 0.18;

    // Silence detection (~2 seconds grace before fish relax back to ambient)
    if (rawEnergy > SILENCE_THRESHOLD) {
      this._silenceTimer = 0;
      this._active = true;
    } else {
      this._silenceTimer += dt;
      if (this._silenceTimer >= SILENCE_TIMEOUT_SEC) {
        this._active = false;
      }
    }

    // Rolling averages
    let bassSum = 0;
    for (let i = 0; i < this._bassCount; i++) bassSum += this._bassHistory[i];
    const avgBass = this._bassCount > 0 ? bassSum / this._bassCount : rawBass;

    let energySum = 0;
    for (let i = 0; i < this._energyCount; i++) energySum += this._energyHistory[i];
    const avgEnergy = this._energyCount > 0 ? energySum / this._energyCount : rawEnergy;

    // Push into ring buffers
    this._bassHistory[this._bassIdx] = rawBass;
    this._bassIdx = (this._bassIdx + 1) % this._bassHistory.length;
    if (this._bassCount < this._bassHistory.length) this._bassCount++;

    this._energyHistory[this._energyIdx] = rawEnergy;
    this._energyIdx = (this._energyIdx + 1) % this._energyHistory.length;
    if (this._energyCount < this._energyHistory.length) this._energyCount++;

    // Beat onset detection
    let beat = false;
    let beatDrop = false;
    const sinceBeat = this._elapsed - this._lastBeatTime;
    const bassRatio = avgBass > 0.01 ? rawBass / avgBass : 1;

    if (this._active && rawBass > 0.22 && bassRatio > 1.28 && sinceBeat > 0.24) {
      beat = true;
      if (sinceBeat < 1.2) {
        // Smooth tempo period tracker for bpmPhase
        this._estimatedBeatPeriod = this._estimatedBeatPeriod * 0.78 + sinceBeat * 0.22;
      }
      this._lastBeatTime = this._elapsed;
      this._bpmPhase = 0;
    } else {
      this._bpmPhase = (this._bpmPhase + dt / Math.max(0.28, this._estimatedBeatPeriod)) % 1;
    }

    // Buildup tension estimator: elevated mid/treble energy with moderate bass
    const tension = this._active && rawTreble + rawMid * 0.5 > 0.55 && rawBass < avgBass * 1.1;
    if (tension) {
      this._buildup = Math.min(1, this._buildup + dt * 0.28);
    } else {
      this._buildup = Math.max(0, this._buildup - dt * 0.45);
    }

    // Beat drop detection: sharp bass & overall energy surge after buildup or strong contrast
    const sinceDrop = this._elapsed - this._lastDropTime;
    if (
      beat &&
      sinceDrop > 3.2 &&
      rawBass - avgBass > 0.2 &&
      rawEnergy > avgEnergy * 1.36 &&
      (this._buildup > 0.3 || rawBass > 0.68)
    ) {
      beatDrop = true;
      this._lastDropTime = this._elapsed;
      this._buildup = 0;
    }

    // Smooth energy bands (fast attack, smooth release)
    const smooth = (cur, target) => {
      const rate = target > cur ? 24 : 9;
      return cur + (target - cur) * Math.min(1, dt * rate);
    };

    this._bass = smooth(this._bass, rawBass);
    this._mid = smooth(this._mid, rawMid);
    this._treble = smooth(this._treble, rawTreble);
    this._energy = smooth(this._energy, rawEnergy);

    return {
      active: this._active,
      energy: Math.min(1, Math.max(0, this._energy)),
      bass: Math.min(1, Math.max(0, this._bass)),
      mid: Math.min(1, Math.max(0, this._mid)),
      treble: Math.min(1, Math.max(0, this._treble)),
      beat,
      beatDrop,
      buildup: this._buildup,
      bpmPhase: this._bpmPhase,
      source: this.source,
    };
  }

  dispose() {
    this._opId++;
    this._cleanupStream();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
      this.analyser = null;
    }
  }
}
