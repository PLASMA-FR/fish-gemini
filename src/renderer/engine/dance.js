// Music-reactive synchronized dance choreography for the pixel-art koi pond.
// Implements all 5 reel formations:
//   1. carousel        - Grand Carousel Ring (nose-to-tail rotating circle)
//   2. twinCircles     - Twin Circles / Double Ring (two side-by-side spinning loops)
//   3. radialStar      - Radial Star / 3-5 spoke Pinwheel converging/expanding on beats
//   4. huddleBurst     - Center Huddle on buildup -> Beat-Drop Radial Burst outward into rings
//   5. concentricOrbit - Concentric Orbit Rings around center pufferfish + solid/dotted ripples

export const FORMATIONS = [
  'carousel',
  'twinCircles',
  'radialStar',
  'huddleBurst',
  'concentricOrbit',
];

export class DanceChoreographer {
  constructor() {
    this.mode = 'auto'; // 'auto' or one of FORMATIONS
    this.formationIndex = 0;
    this.blend = 0; // 0 = pure ambient, 1 = full synchronized dance
    this.time = 0;
    this.formationTimer = 0;

    // Beat-reactive pulse & burst envelopes
    this._beatPulse = 0;
    this._burstEnvelope = 0;
    this._huddleAmount = 0;
    this._spinDir = 1;
    this._rippleCooldown = 0;
    this._beatCount = 0;
  }

  setFormation(mode) {
    if (mode === 'auto' || !mode) {
      this.mode = 'auto';
      return;
    }
    const idx = FORMATIONS.indexOf(mode);
    if (idx !== -1) {
      this.mode = mode;
      this.formationIndex = idx;
      this.formationTimer = 0;
      // Trigger a slight visual pulse on manual formation switch
      this._beatPulse = Math.max(this._beatPulse, 0.7);
      if (mode === 'huddleBurst') {
        this._burstEnvelope = 0.85;
      }
    }
  }

  isDancing() {
    return this.blend > 0.04;
  }

  getBlend() {
    return this.blend;
  }

  getCurrentFormation() {
    return this.mode === 'auto' ? FORMATIONS[this.formationIndex] : this.mode;
  }

  update(dt, fishList, audioState, width, height, water) {
    const clampedDt = Math.min(0.05, Math.max(0, dt || 0));
    if (clampedDt <= 0 || !fishList || !fishList.length) return;

    const audio = audioState || {};
    const active = Boolean(audio.active);
    const energy = Math.max(0, Math.min(1.5, Number(audio.energy) || 0));
    const bass = Math.max(0, Math.min(1.5, Number(audio.bass) || 0));
    const mid = Math.max(0, Math.min(1.5, Number(audio.mid) || 0));
    const treble = Math.max(0, Math.min(1.5, Number(audio.treble) || 0));
    const beat = Boolean(audio.beat);
    const beatDrop = Boolean(audio.beatDrop);
    const buildup = Math.max(0, Math.min(1, Number(audio.buildup) || 0));

    // Smoothly blend into dance when audio is active, relax smoothly back to ambient when silent
    const blendTarget = active ? 1 : 0;
    const blendRate = active ? 1.4 : 0.75;
    this.blend += (blendTarget - this.blend) * Math.min(1, clampedDt * blendRate);
    if (this.blend < 0.002 && !active) {
      this.blend = 0;
      return;
    }

    // Advance choreography clock scaled gently by audio energy
    this.time += clampedDt * (0.9 + energy * 0.75 + bass * 0.25);
    this.formationTimer += clampedDt;
    this._rippleCooldown = Math.max(0, this._rippleCooldown - clampedDt);

    // Decay transient beat/burst envelopes
    this._beatPulse = Math.max(0, this._beatPulse - clampedDt * 2.8);
    this._burstEnvelope = Math.max(0, this._burstEnvelope - clampedDt * 0.85);

    const cx = width * 0.5;
    const cy = height * 0.5;
    const minDim = Math.min(width, height);

    // Respond to beats & beat drops
    if (beat) {
      this._beatCount++;
      this._beatPulse = Math.min(1.2, 0.7 + bass * 0.5);
      if (water && this._rippleCooldown <= 0 && this.blend > 0.2) {
        this._spawnBeatRipples(water, cx, cy, minDim, bass, treble, false);
        this._rippleCooldown = 0.26;
      }
    }

    if (beatDrop) {
      this._burstEnvelope = 1.0;
      this._beatPulse = 1.25;
      this._spinDir = -this._spinDir;

      if (water && this.blend > 0.2) {
        this._spawnBeatRipples(water, cx, cy, minDim, Math.max(0.85, bass), treble, true);
        this._rippleCooldown = 0.22;
      }
    }

    // In 'auto' mode the formation follows the music itself instead of a
    // fixed timer: bass-heavy passages orbit, bright highs go radial, buildups
    // and drops huddle & burst, calm sections settle into twin circles and a
    // balanced mix carousels. Every formation stays on screen briefly.
    if (this.mode === 'auto' && active) {
      const current = FORMATIONS[this.formationIndex];
      const scores = {
        carousel: 0.35 + energy * 1.2,
        twinCircles: 0.35 + Math.max(0, 1 - energy * 1.4) * 1.1,
        radialStar: 0.35 + treble * 1.5 + (beat ? 0.15 : 0),
        huddleBurst: 0.35 + buildup * 1.2 + this._burstEnvelope * 0.9 + bass * 0.35,
        concentricOrbit: 0.35 + bass * 1.55,
      };

      let best = current;
      let bestScore = (scores[current] ?? 0) + 0.18; // slight stickiness to the current one
      for (const name of FORMATIONS) {
        if (name === current) continue;
        if (scores[name] > bestScore) {
          best = name;
          bestScore = scores[name];
        }
      }

      // Louder music reacts faster, but never flicker between formations.
      const minAir = Math.max(2.8, 6.2 - energy * 2.4);
      if (best !== current && this.formationTimer >= minAir) {
        this.formationIndex = FORMATIONS.indexOf(best);
        this.formationTimer = 0;
        this._beatPulse = Math.max(this._beatPulse, 0.5);
        if (best === 'huddleBurst') {
          this._burstEnvelope = Math.max(this._burstEnvelope, 0.35);
        }
      }
    }

    // Track buildup compression for huddleBurst (works both with explicit audio.buildup and periodic rhythm)
    const formation = this.getCurrentFormation();
    const targetHuddle =
      formation === 'huddleBurst'
        ? buildup > 0.08
          ? buildup
          : Math.max(0, Math.sin(this.formationTimer * 0.95) * 0.85) * (1 - this._burstEnvelope)
        : 0;
    this._huddleAmount += (targetHuddle - this._huddleAmount) * Math.min(1, clampedDt * 4.0);

    // Separate koi and pufferfish so puffer can anchor center in concentricOrbit / huddleBurst
    const koiList = [];
    const puffers = [];
    for (let i = 0; i < fishList.length; i++) {
      const f = fishList[i];
      if (!f || !f.alive) continue;
      if (f.isPuffer) puffers.push(f);
      else koiList.push(f);
    }

    // Compute per-fish formation targets and smoothly steer every fish
    const b = this.blend;
    const baseSpeed = 34 + energy * 42 + this._beatPulse * 14;
    const turnRate = 3.2 + b * 4.4 + energy * 1.6;

    // Steer koi
    const totalKoi = Math.max(1, koiList.length);
    for (let i = 0; i < koiList.length; i++) {
      const fish = koiList[i];
      const target = this._getKoiTarget(formation, i, totalKoi, cx, cy, width, height, minDim, energy, bass, mid);

      // Blend smoothly between forward ambient drift and exact formation target during fade-in/out
      const ambientX = fish.x + Math.cos(fish.angle) * 28;
      const ambientY = fish.y + Math.sin(fish.angle) * 28;
      const tx = ambientX + (target.x - ambientX) * b;
      const ty = ambientY + (target.y - ambientY) * b;

      fish.steerToward(tx, ty, clampedDt, baseSpeed * (target.speedMult || 1), turnRate, energy * b);
    }

    // Steer pufferfish (plays a charming centerpiece or companion role)
    for (let i = 0; i < puffers.length; i++) {
      const puffer = puffers[i];
      const pTarget = this._getPufferTarget(formation, i, cx, cy, minDim, energy);
      const ambientX = puffer.x + Math.cos(puffer.angle) * 18;
      const ambientY = puffer.y + Math.sin(puffer.angle) * 18;
      const tx = ambientX + (pTarget.x - ambientX) * b;
      const ty = ambientY + (pTarget.y - ambientY) * b;

      puffer.steerToward(tx, ty, clampedDt, (24 + energy * 22), 3.2 + b * 2.5, energy * b);
    }
  }

  _spawnBeatRipples(water, cx, cy, minDim, bass, treble, isDrop) {
    const formation = this.getCurrentFormation();
    const maxR = Math.round(minDim * (isDrop ? 0.52 : 0.34 + bass * 0.14));

    if (formation === 'twinCircles') {
      const offset = minDim * 0.36;
      water.addRipple(cx - offset, cy, {
        maxRadius: Math.round(minDim * 0.34),
        color: '#E8FFFF',
        dotted: !isDrop && (this._beatCount % 2 === 1),
        speed: isDrop ? 54 : 38,
        thickness: isDrop ? 2 : 1,
      });
      water.addRipple(cx + offset, cy, {
        maxRadius: Math.round(minDim * 0.34),
        color: '#E8FFFF',
        dotted: !isDrop && (this._beatCount % 2 === 0),
        speed: isDrop ? 54 : 38,
        thickness: isDrop ? 2 : 1,
      });
      return;
    }

    // Primary solid expanding shockwave ring from center (iconic reel beat ring!)
    water.addRipple(cx, cy, {
      maxRadius: maxR,
      color: isDrop ? '#FFFFFF' : '#E6FFFF',
      dotted: false,
      speed: isDrop ? 62 : 40 + bass * 16,
      thickness: isDrop ? 2 : 1,
    });

    // Secondary dotted pixel-art shockwave ring on drops, concentricOrbit, or treble hits
    if (isDrop || formation === 'concentricOrbit' || treble > 0.45 || this._beatCount % 2 === 0) {
      water.addRipple(cx, cy, {
        maxRadius: Math.round(maxR * 1.18),
        color: '#C8FBFF',
        dotted: true,
        speed: isDrop ? 48 : 32 + treble * 14,
        thickness: 1,
      });
    }
  }

  _getKoiTarget(formation, idx, total, cx, cy, width, height, minDim, energy, bass, mid) {
    const t = this.time;
    const dir = this._spinDir;
    const pulse = this._beatPulse;

    // 1. Grand Carousel Ring: all fish swim nose-to-tail in a large rotating circle
    if (formation === 'carousel') {
      const rX = Math.min(width * 0.36, minDim * 0.40) * (1 + pulse * 0.08);
      const rY = Math.min(height * 0.34, minDim * 0.34) * (1 + pulse * 0.08);
      const ang = (idx / total) * Math.PI * 2 + t * 0.72 * dir;
      // Aim slightly ahead along the circle so koi follow smoothly nose-to-tail
      const leadAng = ang + 0.32 * dir;
      return {
        x: cx + Math.cos(leadAng) * rX,
        y: cy + Math.sin(leadAng) * rY,
        speedMult: 1.05,
      };
    }

    // 2. Twin Circles / Double Ring: split into two side-by-side counter-spinning loops
    if (formation === 'twinCircles') {
      const isLeft = idx % 2 === 0;
      const groupIdx = Math.floor(idx / 2);
      const groupTotal = Math.max(1, isLeft ? Math.ceil(total / 2) : Math.floor(total / 2));
      const loopCx = cx + (isLeft ? -width * 0.22 : width * 0.22);
      const loopCy = cy + Math.sin(t * 0.6 + (isLeft ? 0 : Math.PI)) * (height * 0.04);
      const loopR = minDim * (0.24 + pulse * 0.035);
      const spin = isLeft ? dir : -dir;
      const ang = (groupIdx / groupTotal) * Math.PI * 2 + t * 1.05 * spin;
      const leadAng = ang + 0.36 * spin;
      return {
        x: loopCx + Math.cos(leadAng) * loopR,
        y: loopCy + Math.sin(leadAng) * loopR * 0.92,
        speedMult: 1.12,
      };
    }

    // 3. Radial Star / Pinwheel: 3–5 spoke radial arms converging & expanding rhythmically
    if (formation === 'radialStar') {
      const arms = total >= 12 ? 5 : 3;
      const armIdx = idx % arms;
      const slotInArm = Math.floor(idx / arms);
      const maxSlots = Math.ceil(total / arms);
      const baseArmAng = (armIdx / arms) * Math.PI * 2 + t * 0.55 * dir;
      // Breathe outward and inward with music beat/mid energy
      const breathe = 0.55 + 0.45 * Math.sin(t * 1.65 - slotInArm * 0.5) + pulse * 0.14;
      const slotFrac = (slotInArm + 0.75) / (maxSlots + 0.35);
      const dist = minDim * (0.10 + slotFrac * 0.32 * Math.max(0.55, breathe));
      // Slight spiral twist along each arm for a dynamic pinwheel silhouette
      const spiralAng = baseArmAng + slotInArm * 0.24 * dir + mid * 0.2;
      return {
        x: cx + Math.cos(spiralAng) * dist,
        y: cy + Math.sin(spiralAng) * dist * 0.88,
        speedMult: 1.08,
      };
    }

    // 4. Center Huddle -> Beat-Drop Radial Burst outward into rings
    if (formation === 'huddleBurst') {
      const huddle = this._huddleAmount;
      const burst = this._burstEnvelope;
      const ring = idx % 2;
      // Tight swirling pack during buildup, explosive wide dual ring on drop
      let rad;
      if (burst > 0.15) {
        const ringBase = ring === 0 ? 0.30 : 0.44;
        rad = minDim * (ringBase + burst * 0.08);
      } else {
        const minR = minDim * (0.09 + ring * 0.05);
        const midR = minDim * (0.24 + ring * 0.10);
        rad = midR - (midR - minR) * huddle;
      }
      const spinSpeed = 1.45 + huddle * 1.2 - burst * 0.4;
      const ang = (idx / total) * Math.PI * 2 + t * spinSpeed * (ring === 0 ? dir : -dir);
      const leadAng = ang + 0.30 * (ring === 0 ? dir : -dir);
      return {
        x: cx + Math.cos(leadAng) * rad * 1.1,
        y: cy + Math.sin(leadAng) * rad * 0.92,
        speedMult: burst > 0.2 ? 1.45 : 1.0 + huddle * 0.25,
      };
    }

    // 5. Concentric Orbit Rings around center pufferfish (inner + outer counter-rotating rings)
    const isInner = idx < Math.floor(total * 0.42);
    const ringCount = isInner ? Math.max(1, Math.floor(total * 0.42)) : Math.max(1, total - Math.floor(total * 0.42));
    const ringPos = isInner ? idx : idx - Math.floor(total * 0.42);
    const ringRadius = minDim * (isInner ? 0.19 : 0.37) * (1 + pulse * 0.07 + bass * 0.05);
    const ringDir = isInner ? -dir : dir;
    const ringRate = isInner ? 1.05 : 0.68;
    const ang = (ringPos / ringCount) * Math.PI * 2 + t * ringRate * ringDir;
    const leadAng = ang + 0.34 * ringDir;
    return {
      x: cx + Math.cos(leadAng) * ringRadius * 1.12,
      y: cy + Math.sin(leadAng) * ringRadius * 0.90,
      speedMult: isInner ? 1.0 : 1.14,
    };
  }

  _getPufferTarget(formation, idx, cx, cy, minDim, energy) {
    const t = this.time;
    const bob = Math.sin(t * 2.2 + idx) * (4 + energy * 4);

    if (formation === 'concentricOrbit' || formation === 'huddleBurst') {
      // Centerpiece pufferfish bobbing right inside the concentric beat ripples!
      return {
        x: cx + Math.cos(t * 0.9 + idx) * (6 + energy * 3),
        y: cy + bob * 0.65,
      };
    }

    if (formation === 'twinCircles') {
      return {
        x: cx,
        y: cy + Math.sin(t * 1.4) * (minDim * 0.16),
      };
    }

    // Carousel & radialStar: pufferfish orbits playfully near the inner ring
    const r = minDim * 0.14;
    const ang = -t * 0.85 * this._spinDir + idx * Math.PI;
    return {
      x: cx + Math.cos(ang) * r,
      y: cy + Math.sin(ang) * r,
    };
  }
}
