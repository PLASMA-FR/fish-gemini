// Articulated pixel-art koi fish (7 varieties) and spiky cartoon pufferfish.
// Uses a zero-allocation local integer pixel grid to guarantee crisp 1px dark
// pixel outlines, S-curve spine undulation, skin-locked dorsal markings, and
// flowing pectoral fins & forked tails.

import { drawPixelText } from './pixel-font.js';

export const SPECIES = {
  kohaku: {
    id: 'kohaku',
    name: 'Kohaku',
    isPuffer: false,
    outline: '#1B2834',
    base: '#F5F7FA',
    shade: '#D6E0EA',
    highlight: '#FFFFFF',
    spotA: '#E22B28',
    spotB: '#F74A44',
    fin: 'rgba(240, 248, 255, 0.72)',
    tail: '#EDF3F8',
    tailTip: '#FFFFFF',
    eye: '#141B22',
    pattern: 'kohaku',
  },
  sanke: {
    id: 'sanke',
    name: 'Sanke',
    isPuffer: false,
    outline: '#12161C',
    base: '#1F252E',
    shade: '#151920',
    highlight: '#343D4A',
    spotA: '#E63229',
    spotB: '#F2F5F9',
    fin: 'rgba(220, 232, 242, 0.68)',
    tail: '#262E38',
    tailTip: '#DCE5EE',
    eye: '#0B0E12',
    pattern: 'sanke',
  },
  blackGold: {
    id: 'blackGold',
    name: 'Black & Gold',
    isPuffer: false,
    outline: '#0F1318',
    base: '#1B2028',
    shade: '#12161C',
    highlight: '#2E3642',
    spotA: '#FFD228',
    spotB: '#FFA818',
    fin: '#F7C728',
    tail: '#252C36',
    tailTip: '#FFD936',
    eye: '#0A0D10',
    pattern: 'blackGold',
  },
  yamabuki: {
    id: 'yamabuki',
    name: 'Yamabuki Ogon',
    isPuffer: false,
    outline: '#4D3208',
    base: '#F7C825',
    shade: '#D99916',
    highlight: '#FFE566',
    spotA: '#FFE87A',
    spotB: '#E5A81A',
    fin: 'rgba(255, 224, 102, 0.78)',
    tail: '#F5C428',
    tailTip: '#FFF0A0',
    eye: '#241806',
    pattern: 'solidGold',
  },
  benigoi: {
    id: 'benigoi',
    name: 'Benigoi',
    isPuffer: false,
    outline: '#4A1B0C',
    base: '#EE5D22',
    shade: '#C43E12',
    highlight: '#FF8644',
    spotA: '#FF7C3B',
    spotB: '#D44816',
    fin: 'rgba(255, 168, 120, 0.78)',
    tail: '#EA5E26',
    tailTip: '#FFA068',
    eye: '#240E08',
    pattern: 'solidOrange',
  },
  asagi: {
    id: 'asagi',
    name: 'Asagi',
    isPuffer: false,
    outline: '#1F2C38',
    base: '#6C8499',
    shade: '#4F6578',
    highlight: '#8EA6BA',
    spotA: '#DC2D34',
    spotB: '#F2494F',
    fin: 'rgba(182, 206, 222, 0.74)',
    tail: '#7D95AA',
    tailTip: '#B8CDD9',
    eye: '#131C24',
    pattern: 'asagi',
  },
  shiro: {
    id: 'shiro',
    name: 'Shiro Bekko',
    isPuffer: false,
    outline: '#22303D',
    base: '#EFF4F8',
    shade: '#CED9E4',
    highlight: '#FFFFFF',
    spotA: '#1E242C',
    spotB: '#38424F',
    fin: 'rgba(240, 248, 255, 0.70)',
    tail: '#E6EFF5',
    tailTip: '#FFFFFF',
    eye: '#161E26',
    pattern: 'shiro',
  },
  pufferfish: {
    id: 'pufferfish',
    name: 'Pufferfish',
    isPuffer: true,
    outline: '#3B2816',
    base: '#DEB884',
    shade: '#B2844F',
    highlight: '#F4DFB8',
    spotA: '#9E703E',
    spotB: '#FFFDF8',
    fin: 'rgba(236, 206, 158, 0.80)',
    tail: '#C89E68',
    tailTip: '#E8CCA0',
    eye: '#14181E',
    pattern: 'puffer',
  },
};

const KOI_SPECIES_KEYS = [
  'kohaku',
  'sanke',
  'blackGold',
  'yamabuki',
  'benigoi',
  'asagi',
  'shiro',
];

// Reusable local pixel rasterization scratch buffer (zero per-frame GC)
const GRID = 80;
const HALF_GRID = GRID >> 1;
const scratchBuf = new Uint8Array(GRID * GRID);

// Palette indices inside scratchBuf
const PX_EMPTY = 0;
const PX_OUTLINE = 1;
const PX_BASE = 2;
const PX_SHADE = 3;
const PX_HIGHLIGHT = 4;
const PX_SPOT_A = 5;
const PX_SPOT_B = 6;
const PX_TAIL = 7;
const PX_TAIL_TIP = 8;
const PX_FIN = 9;
const PX_EYE = 10;
const PX_EYE_WHITE = 11;

function normalizeAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// Deterministic hash for per-fish natural spot placement
function hash01(seed) {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// Koi body width envelope along spine parameter u in [0 (nose), 1 (tail base)]
function koiWidthProfile(u) {
  if (u < 0.08) return 0.38 + (u / 0.08) * 0.44;
  if (u < 0.28) return 0.82 + ((u - 0.08) / 0.20) * 0.18;
  if (u < 0.55) return 1.0 - ((u - 0.28) / 0.27) * 0.18;
  if (u < 0.85) return 0.82 - ((u - 0.55) / 0.30) * 0.48;
  return Math.max(0.16, 0.34 - ((u - 0.85) / 0.15) * 0.18);
}

function buildFishMarkings(pattern, seed) {
  const r1 = hash01(seed + 1.3);
  const r2 = hash01(seed + 7.9);
  const r3 = hash01(seed + 19.4);

  if (pattern === 'kohaku') {
    return [
      { u: 0.16 + r1 * 0.06, v: (r2 - 0.5) * 0.35, ru: 0.15, rv: 0.72, px: PX_SPOT_A },
      { u: 0.48 + r2 * 0.10, v: (r3 - 0.5) * 0.40, ru: 0.18, rv: 0.78, px: PX_SPOT_A },
      { u: 0.76 + r3 * 0.06, v: (r1 - 0.5) * 0.30, ru: 0.10, rv: 0.55, px: PX_SPOT_A },
    ];
  }
  if (pattern === 'sanke') {
    // Classic dark Showa/Sanke with crisp white saddle & bright crimson spots
    return [
      { u: 0.42 + r1 * 0.08, v: 0, ru: 0.16, rv: 1.05, px: PX_SPOT_B },
      { u: 0.17 + r2 * 0.05, v: (r3 - 0.5) * 0.25, ru: 0.13, rv: 0.68, px: PX_SPOT_A },
      { u: 0.60 + r3 * 0.08, v: (r1 - 0.5) * 0.35, ru: 0.14, rv: 0.68, px: PX_SPOT_A },
    ];
  }
  if (pattern === 'blackGold') {
    return [
      { u: 0.20 + r1 * 0.04, v: (r2 - 0.5) * 0.30, ru: 0.10, rv: 0.58, px: PX_SPOT_A },
      { u: 0.42 + r2 * 0.06, v: -0.18 + r3 * 0.36, ru: 0.12, rv: 0.62, px: PX_SPOT_A },
      { u: 0.64 + r3 * 0.06, v: (r1 - 0.5) * 0.34, ru: 0.10, rv: 0.54, px: PX_SPOT_A },
    ];
  }
  if (pattern === 'asagi') {
    return [
      { u: 0.26 + r1 * 0.06, v: (r2 - 0.5) * 0.25, ru: 0.13, rv: 0.60, px: PX_SPOT_A },
      { u: 0.52 + r2 * 0.08, v: (r3 - 0.5) * 0.30, ru: 0.14, rv: 0.62, px: PX_SPOT_A },
      { u: 0.72 + r3 * 0.05, v: (r1 - 0.5) * 0.22, ru: 0.09, rv: 0.48, px: PX_SPOT_A },
    ];
  }
  if (pattern === 'shiro') {
    return [
      { u: 0.28 + r1 * 0.08, v: -0.22 + r2 * 0.44, ru: 0.06, rv: 0.36, px: PX_SPOT_A },
      { u: 0.50 + r2 * 0.08, v: 0.18 - r3 * 0.36, ru: 0.07, rv: 0.38, px: PX_SPOT_A },
      { u: 0.68 + r3 * 0.08, v: (r1 - 0.5) * 0.35, ru: 0.05, rv: 0.30, px: PX_SPOT_A },
    ];
  }
  return [];
}

let nextAutoId = 1;

export class Fish {
  constructor(opts = {}) {
    const {
      id = nextAutoId++,
      species = 'kohaku',
      x = 160,
      y = 90,
      angle = Math.random() * Math.PI * 2,
      size = 1.0,
      isPlayer = false,
    } = opts;

    const speciesKey = typeof species === 'string' ? species : species?.id || 'kohaku';
    const specDef = SPECIES[speciesKey] || SPECIES.kohaku;

    this.id = id;
    this.species = specDef.id;
    this._spec = specDef;
    this.x = x;
    this.y = y;
    this.angle = angle;
    this.speed = specDef.isPuffer ? 16 : 22 + hash01(Number(id) || 1) * 10;
    this.size = size;
    this.phase = hash01((Number(id) || 1) * 3.7) * Math.PI * 2;
    this.isPlayer = Boolean(isPlayer);
    this.isPuffer = Boolean(specDef.isPuffer);
    this.alive = true;
    this.tailFreq = this.isPuffer ? 5.2 : 6.2;

    // Internal organic motion & spine curvature state
    this._wanderAngle = 0;
    this._wanderTimer = 0.5 + hash01((Number(id) || 1) * 9.1) * 2.5;
    this._baseSpeed = this.speed;
    this._turnBend = 0;
    // Startle/flee level: spikes when the cursor comes close, then decays
    this._fear = 0;
    this._seed = (typeof id === 'number' ? id : String(id).length * 17) + hash01(x * 0.13 + y * 0.29) * 100;
    this._markings = buildFishMarkings(specDef.pattern, this._seed);

    // Cached spine coordinates (9 joints) for consistent shadow + body rendering
    this._spineX = new Float32Array(9);
    this._spineY = new Float32Array(9);
    this._spineR = new Float32Array(9);
    this._computeSpine();
  }

  getHitRadius() {
    if (this.isPuffer) {
      return Math.max(3.2, 5.4 * this.size);
    }
    return Math.max(2.8, 5.2 * this.size);
  }

  updateAmbient(dt, width, height, allFish = [], time = 0, pointer = null) {
    const clampedDt = Math.min(0.05, Math.max(0, dt || 0));
    if (clampedDt <= 0) return;

    // 1. Gentle organic wandering
    this._wanderTimer -= clampedDt;
    if (this._wanderTimer <= 0) {
      this._wanderTimer = 1.2 + Math.random() * 2.6;
      this._wanderAngle = (Math.random() - 0.5) * 1.4;
    }

    let desiredTurn = this._wanderAngle * 0.75 + Math.sin(time * 0.65 + this._seed) * 0.35;

    // 1b. Startle & flee from the mouse cursor: fish turn hard away from it
    //     and dart off with a burst of speed, then calm back down.
    if (pointer && pointer.active) {
      const dx = this.x - pointer.x;
      const dy = this.y - pointer.y;
      const dist = Math.hypot(dx, dy);
      const fleeRadius = (this.isPuffer ? 26 : 34) * Math.max(0.8, this.size);
      if (dist < fleeRadius && dist > 0.001) {
        const urgency = 1 - dist / fleeRadius;
        this._fear = Math.min(1.5, Math.max(this._fear, 0.4 + urgency * 1.1));
        desiredTurn += normalizeAngle(Math.atan2(dy, dx) - this.angle) * (6 + urgency * 8);
      }
    }

    // Panic fades smoothly once the cursor moves away
    this._fear = Math.max(0, this._fear - clampedDt * 0.9);
    const panic = Math.min(1.25, this._fear);

    // 2. Soft boundary avoidance (curves gracefully back into the pond)
    const margin = Math.max(18, Math.min(width, height) * 0.12);
    let edgeX = 0;
    let edgeY = 0;
    if (this.x < margin) edgeX += (margin - this.x) / margin;
    else if (this.x > width - margin) edgeX -= (this.x - (width - margin)) / margin;
    if (this.y < margin) edgeY += (margin - this.y) / margin;
    else if (this.y > height - margin) edgeY -= (this.y - (height - margin)) / margin;

    if (edgeX !== 0 || edgeY !== 0) {
      const toCenter = Math.atan2(edgeY, edgeX);
      const diff = normalizeAngle(toCenter - this.angle);
      desiredTurn += diff * (3.2 + panic * 2.5);
    }

    // 3. Subtle separation so ambient fish avoid stacking right on top of each other
    if (allFish && allFish.length > 1) {
      let sepX = 0;
      let sepY = 0;
      const personalSpace = (this.isPuffer ? 18 : 20) * Math.max(0.6, this.size);
      const spaceSq = personalSpace * personalSpace;
      for (let i = 0; i < allFish.length; i++) {
        const other = allFish[i];
        if (!other || other === this || !other.alive) continue;
        const dx = this.x - other.x;
        const dy = this.y - other.y;
        const dSq = dx * dx + dy * dy;
        if (dSq > 0.01 && dSq < spaceSq) {
          const d = Math.sqrt(dSq);
          const push = (1 - d / personalSpace);
          sepX += (dx / d) * push;
          sepY += (dy / d) * push;
        }
      }
      if (sepX !== 0 || sepY !== 0) {
        const awayAng = Math.atan2(sepY, sepX);
        desiredTurn += normalizeAngle(awayAng - this.angle) * 1.4;
      }
    }

    const maxTurnRate = (this.isPuffer ? 1.8 : 2.1) * (1 + panic * 2.4);
    const dAng = Math.max(-maxTurnRate, Math.min(maxTurnRate, desiredTurn)) * clampedDt;
    this.angle = normalizeAngle(this.angle + dAng);

    // Smoothly track turning curvature for authentic curved-body bending
    const targetBend = Math.max(-0.9, Math.min(0.9, (dAng / clampedDt) * 0.42));
    this._turnBend += (targetBend - this._turnBend) * Math.min(1, clampedDt * 6.5);

    // Gentle speed modulation, with a panic sprint while fleeing the cursor
    const targetSpeed =
      this._baseSpeed *
      (0.85 + 0.28 * Math.sin(time * 0.9 + this._seed)) *
      (1 + panic * 2.4);
    this.speed += (targetSpeed - this.speed) * Math.min(1, clampedDt * (3.0 + panic * 9));

    this.x += Math.cos(this.angle) * this.speed * clampedDt;
    this.y += Math.sin(this.angle) * this.speed * clampedDt;

    // Soft hard-bounds safety clamp
    this.x = Math.max(6, Math.min(width - 6, this.x));
    this.y = Math.max(6, Math.min(height - 6, this.y));

    // Advance undulation phase smoothly with speed
    this.tailFreq = this.isPuffer ? 4.8 : 5.6 + (this.speed / 30) * 1.8 + panic * 4;
    this.phase += clampedDt * this.tailFreq;

    this._computeSpine();
  }

  steerToward(tx, ty, dt, maxSpeed = 68, turnRate = 5.5, energyBoost = 0) {
    const clampedDt = Math.min(0.05, Math.max(0, dt || 0));
    if (clampedDt <= 0) return;

    const dx = tx - this.x;
    const dy = ty - this.y;
    const dist = Math.hypot(dx, dy);

    let dAng = 0;
    if (dist > 0.75) {
      const targetAngle = Math.atan2(dy, dx);
      const diff = normalizeAngle(targetAngle - this.angle);
      const maxStep = turnRate * clampedDt;
      dAng = Math.max(-maxStep, Math.min(maxStep, diff));
      this.angle = normalizeAngle(this.angle + dAng);
    }

    const targetBend = Math.max(-0.95, Math.min(0.95, (dAng / clampedDt) * 0.30));
    this._turnBend += (targetBend - this._turnBend) * Math.min(1, clampedDt * 8.0);

    // Smooth deceleration right near the target to prevent jittery orbiting
    const slowRadius = this.isPlayer ? 10 : 14;
    const arrivalScale = dist < slowRadius ? Math.max(0.18, dist / slowRadius) : 1.0;
    const boostMult = 1 + Math.max(0, energyBoost) * 0.45;
    const desiredSpeed = maxSpeed * arrivalScale * boostMult;
    this.speed += (desiredSpeed - this.speed) * Math.min(1, clampedDt * 7.5);

    this.x += Math.cos(this.angle) * this.speed * clampedDt;
    this.y += Math.sin(this.angle) * this.speed * clampedDt;

    // Tail wag frequency scales dynamically with speed & music energy
    const speedNorm = Math.min(2.2, this.speed / 34);
    this.tailFreq = (this.isPuffer ? 5.0 : 5.8) + speedNorm * 3.4 + Math.max(0, energyBoost) * 4.5;
    this.phase += clampedDt * this.tailFreq;

    this._computeSpine();
  }

  _computeSpine() {
    if (this.isPuffer) return;

    const bodyLen = 18.5 * this.size;
    const maxHalfW = 3.7 * this.size;
    const cosA = Math.cos(this.angle);
    const sinA = Math.sin(this.angle);
    const perpX = -sinA;
    const perpY = cosA;

    for (let i = 0; i < 9; i++) {
      const u = i / 8; // 0 = nose, 1 = tail base
      // Pivot near head/shoulders (u = 0.25) so head stays anchored while tail sweeps
      const along = (0.25 - u) * bodyLen;
      const amp = (0.14 + u * u * 1.45) * 2.15 * this.size;
      const wave = Math.sin(this.phase - u * 4.1) * amp;
      const bend = this._turnBend * (u - 0.25) * (u - 0.25) * 9.5 * this.size;
      const lat = wave + bend;

      this._spineX[i] = this.x + cosA * along + perpX * lat;
      this._spineY[i] = this.y + sinA * along + perpY * lat;
      this._spineR[i] = koiWidthProfile(u) * maxHalfW;
    }
  }

  drawShadow(ctx) {
    if (!this.alive) return;

    const offX = Math.max(2, Math.round(2.4 * Math.max(0.7, this.size)));
    const offY = Math.max(2, Math.round(3.0 * Math.max(0.7, this.size)));

    ctx.save();
    ctx.fillStyle = 'rgba(10, 48, 62, 0.26)';

    if (this.isPuffer) {
      const r = Math.max(3, Math.round(5.0 * this.size));
      const cx = Math.round(this.x) + offX;
      const cy = Math.round(this.y) + offY;
      for (let py = -r; py <= r; py++) {
        const span = Math.floor(Math.sqrt(r * r - py * py));
        ctx.fillRect(cx - span, cy + py, span * 2 + 1, 1);
      }
      ctx.restore();
      return;
    }

    // Articulated shadow matching the curved spine
    for (let i = 0; i < 9; i++) {
      const r = Math.max(1, Math.round(this._spineR[i] * 0.92));
      const sx = Math.round(this._spineX[i]) + offX;
      const sy = Math.round(this._spineY[i]) + offY;
      for (let py = -r; py <= r; py++) {
        const span = Math.floor(Math.sqrt(Math.max(0, r * r - py * py)));
        ctx.fillRect(sx - span, sy + py, span * 2 + 1, 1);
      }
    }

    // Tail shadow stub
    const tx = Math.round(this._spineX[8] - Math.cos(this.angle) * 3 * this.size) + offX;
    const ty = Math.round(this._spineY[8] - Math.sin(this.angle) * 3 * this.size) + offY;
    const tr = Math.max(1, Math.round(1.6 * this.size));
    ctx.fillRect(tx - tr, ty - tr, tr * 2 + 1, tr * 2 + 1);

    ctx.restore();
  }

  draw(ctx, opts = {}) {
    if (!this.alive) return;

    const {
      highlightHalo = false,
      label = null,
      blinkAlpha = 1,
    } = opts;

    const cx = Math.round(this.x);
    const cy = Math.round(this.y);

    // Optional subtle white circular aura/halo (player koi in Feeding Frenzy)
    if (highlightHalo) {
      const haloR = Math.max(7, Math.round((this.isPuffer ? 8.5 : 11.5) * this.size + 2));
      ctx.save();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      this._plotHaloCircle(ctx, cx, cy, haloR);
      ctx.fillStyle = 'rgba(200, 255, 255, 0.25)';
      this._plotHaloCircle(ctx, cx, cy, haloR - 1);
      ctx.restore();
    }

    ctx.save();
    if (blinkAlpha < 0.99) {
      ctx.globalAlpha = Math.max(0, Math.min(1, blinkAlpha));
    }

    if (this.isPuffer) {
      this._drawPufferfish(ctx, cx, cy);
    } else {
      this._drawArticulatedKoi(ctx, cx, cy);
    }

    ctx.restore();

    // Optional crisp pixel label above fish (e.g., "YOU" on player koi)
    if (label) {
      const labelY = cy - Math.round((this.isPuffer ? 9 : 11) * this.size) - 9;
      drawPixelText(ctx, label, cx, labelY, {
        scale: 1,
        color: '#FFE84A',
        shadowColor: '#0A2A35',
        align: 'center',
      });
    }
  }

  _plotHaloCircle(ctx, cx, cy, radius) {
    let x = radius;
    let y = 0;
    let err = 1 - x;
    while (x >= y) {
      ctx.fillRect(cx + x, cy + y, 1, 1);
      ctx.fillRect(cx + y, cy + x, 1, 1);
      ctx.fillRect(cx - y, cy + x, 1, 1);
      ctx.fillRect(cx - x, cy + y, 1, 1);
      ctx.fillRect(cx - x, cy - y, 1, 1);
      ctx.fillRect(cx - y, cy - x, 1, 1);
      ctx.fillRect(cx + y, cy - x, 1, 1);
      ctx.fillRect(cx + x, cy - y, 1, 1);
      y++;
      if (err < 0) err += 2 * y + 1;
      else {
        x--;
        err += 2 * (y - x) + 1;
      }
    }
  }

  _drawArticulatedKoi(ctx, originX, originY) {
    const spec = this._spec;
    const size = this.size;
    const markings = this._markings;

    // Track tight dirty bounding box inside reusable GRIDxGRID scratch buffer
    let minX = GRID - 1;
    let maxX = 0;
    let minY = GRID - 1;
    let maxY = 0;

    const setPx = (gx, gy, val) => {
      if (gx < 1 || gx >= GRID - 1 || gy < 1 || gy >= GRID - 1) return;
      scratchBuf[gy * GRID + gx] = val;
      if (gx < minX) minX = gx;
      if (gx > maxX) maxX = gx;
      if (gy < minY) minY = gy;
      if (gy > maxY) maxY = gy;
    };

    const stampDisk = (fx, fy, rad, val, onlyEmpty = false) => {
      const rInt = Math.ceil(rad);
      const rSq = (rad + 0.15) * (rad + 0.15);
      const cx = Math.round(fx);
      const cy = Math.round(fy);
      for (let dy = -rInt; dy <= rInt; dy++) {
        const gy = cy + dy;
        if (gy < 1 || gy >= GRID - 1) continue;
        for (let dx = -rInt; dx <= rInt; dx++) {
          if (dx * dx + dy * dy > rSq) continue;
          const gx = cx + dx;
          if (gx < 1 || gx >= GRID - 1) continue;
          if (onlyEmpty && scratchBuf[gy * GRID + gx] !== PX_EMPTY) continue;
          setPx(gx, gy, val);
        }
      }
    };

    // 1. Pectoral fins (drawn first so body overlaps cleanly on top)
    const finAnchorX = this._spineX[2] - originX + HALF_GRID;
    const finAnchorY = this._spineY[2] - originY + HALF_GRID;
    const bodyTan = Math.atan2(this._spineY[1] - this._spineY[3], this._spineX[1] - this._spineX[3]);
    const flap = Math.sin(this.phase * 0.95) * 0.24;
    const finLen = Math.max(2.0, 5.0 * size);
    const finWidth = Math.max(1.0, 1.8 * size);

    for (const side of [-1, 1]) {
      const finAng = bodyTan + side * (Math.PI * 0.62 + flap * side);
      const fCos = Math.cos(finAng);
      const fSin = Math.sin(finAng);
      const steps = Math.max(3, Math.ceil(finLen * 1.4));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const px = finAnchorX + fCos * (t * finLen);
        const py = finAnchorY + fSin * (t * finLen);
        const r = finWidth * (0.45 + 0.55 * Math.sin(t * Math.PI));
        stampDisk(px, py, r, PX_FIN, false);
      }
    }

    // 2. Flowing forked tail fin extending from spine joint 8
    const tailBaseX = this._spineX[8] - originX + HALF_GRID;
    const tailBaseY = this._spineY[8] - originY + HALF_GRID;
    const tailBackAng = Math.atan2(this._spineY[8] - this._spineY[6], this._spineX[8] - this._spineX[6]);
    const tailWhip = Math.sin(this.phase - 4.8) * 0.26;
    const tailLen = Math.max(2.4, 6.2 * size);

    for (const forkSide of [-1, 1]) {
      const lobeAng = tailBackAng + tailWhip + forkSide * 0.44;
      const lCos = Math.cos(lobeAng);
      const lSin = Math.sin(lobeAng);
      const steps = Math.max(3, Math.ceil(tailLen * 1.5));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const px = tailBaseX + lCos * (t * tailLen);
        const py = tailBaseY + lSin * (t * tailLen);
        const r = Math.max(0.65, (1.45 - t * 0.72) * size);
        const val = t > 0.58 ? PX_TAIL_TIP : PX_TAIL;
        stampDisk(px, py, r, val, false);
      }
    }

    // 3. Articulated S-curve body segments (tail-to-head so front overlaps naturally)
    const subSteps = Math.max(12, Math.round(18 * Math.min(1.6, Math.max(0.7, size))));
    for (let s = subSteps; s >= 0; s--) {
      const u = s / subSteps; // 0 = nose, 1 = tail base
      const segF = u * 8;
      const i0 = Math.min(7, Math.floor(segF));
      const frac = segF - i0;

      const sx = (this._spineX[i0] + (this._spineX[i0 + 1] - this._spineX[i0]) * frac) - originX + HALF_GRID;
      const sy = (this._spineY[i0] + (this._spineY[i0 + 1] - this._spineY[i0]) * frac) - originY + HALF_GRID;
      const rad = Math.max(0.95, this._spineR[i0] + (this._spineR[i0 + 1] - this._spineR[i0]) * frac);

      // Local forward tangent and left perpendicular for (u, v) skin mapping
      const tx = this._spineX[i0] - this._spineX[i0 + 1];
      const ty = this._spineY[i0] - this._spineY[i0 + 1];
      const tLen = Math.hypot(tx, ty) || 1;
      const nx = -ty / tLen;
      const ny = tx / tLen;

      const rInt = Math.ceil(rad);
      const rSq = (rad + 0.15) * (rad + 0.15);
      const icx = Math.round(sx);
      const icy = Math.round(sy);

      for (let dy = -rInt; dy <= rInt; dy++) {
        const gy = icy + dy;
        if (gy < 1 || gy >= GRID - 1) continue;
        for (let dx = -rInt; dx <= rInt; dx++) {
          if (dx * dx + dy * dy > rSq) continue;
          const gx = icx + dx;
          if (gx < 1 || gx >= GRID - 1) continue;

          // Signed normalized lateral coordinate v in [-1, 1] across dorsal ridge
          const v = ((gx - sx) * nx + (gy - sy) * ny) / Math.max(0.8, rad);

          let pxVal = PX_BASE;
          if (v > 0.42 || u > 0.84) {
            pxVal = PX_SHADE;
          } else if (Math.abs(v + 0.18) < 0.32 && u > 0.10 && u < 0.76) {
            pxVal = PX_HIGHLIGHT;
          }

          // Evaluate skin-locked dorsal species markings in (u, v) coordinates
          for (let m = 0; m < markings.length; m++) {
            const mk = markings[m];
            const du = (u - mk.u) / mk.ru;
            const dv = (v - mk.v) / mk.rv;
            if (du * du + dv * dv <= 1.0) {
              pxVal = mk.px;
            }
          }

          setPx(gx, gy, pxVal);
        }
      }
    }

    // 4. Crisp pixel eyes on the head
    const headX = this._spineX[1] - originX + HALF_GRID;
    const headY = this._spineY[1] - originY + HALF_GRID;
    const headFwdX = this._spineX[0] - this._spineX[2];
    const headFwdY = this._spineY[0] - this._spineY[2];
    const hfLen = Math.hypot(headFwdX, headFwdY) || 1;
    const hnx = -headFwdY / hfLen;
    const hny = headFwdX / hfLen;
    const eyeSpread = Math.max(1.1, this._spineR[1] * 0.65);

    for (const side of [-1, 1]) {
      const ex = Math.round(headX + hnx * eyeSpread * side);
      const ey = Math.round(headY + hny * eyeSpread * side);
      setPx(ex, ey, PX_EYE);
    }

    // 5. Crisp 1px dark outline around the entire articulated silhouette (expand box by 1)
    const oMinX = Math.max(0, minX - 1);
    const oMaxX = Math.min(GRID - 1, maxX + 1);
    const oMinY = Math.max(0, minY - 1);
    const oMaxY = Math.min(GRID - 1, maxY + 1);

    for (let gy = oMinY; gy <= oMaxY; gy++) {
      const row = gy * GRID;
      for (let gx = oMinX; gx <= oMaxX; gx++) {
        if (scratchBuf[row + gx] !== PX_EMPTY) continue;
        const left = gx > 0 ? scratchBuf[row + gx - 1] : 0;
        const right = gx < GRID - 1 ? scratchBuf[row + gx + 1] : 0;
        const up = gy > 0 ? scratchBuf[row - GRID + gx] : 0;
        const down = gy < GRID - 1 ? scratchBuf[row + GRID + gx] : 0;
        // Outline body & tail crisply (soft pectoral fins stay delicate unless adjacent to body)
        if (
          (left >= PX_BASE && left !== PX_FIN) ||
          (right >= PX_BASE && right !== PX_FIN) ||
          (up >= PX_BASE && up !== PX_FIN) ||
          (down >= PX_BASE && down !== PX_FIN)
        ) {
          scratchBuf[row + gx] = PX_OUTLINE;
        }
      }
    }

    // 6. Fast horizontal run-length blitting & immediate scratch cleanup
    const palette = [
      null,
      spec.outline,
      spec.base,
      spec.shade,
      spec.highlight,
      spec.spotA,
      spec.spotB,
      spec.tail,
      spec.tailTip,
      spec.fin,
      spec.eye,
      '#FFFFFF',
    ];

    this._blitAndClearScratch(ctx, originX, originY, oMinX, oMaxX, oMinY, oMaxY, palette);
  }

  _drawPufferfish(ctx, originX, originY) {
    const spec = this._spec;
    const size = this.size;
    const bodyR = Math.max(3.2, 5.2 * size);
    const cosA = Math.cos(this.angle);
    const sinA = Math.sin(this.angle);
    const perpX = -sinA;
    const perpY = cosA;

    let minX = GRID - 1;
    let maxX = 0;
    let minY = GRID - 1;
    let maxY = 0;

    const setPx = (gx, gy, val) => {
      if (gx < 1 || gx >= GRID - 1 || gy < 1 || gy >= GRID - 1) return;
      scratchBuf[gy * GRID + gx] = val;
      if (gx < minX) minX = gx;
      if (gx > maxX) maxX = gx;
      if (gy < minY) minY = gy;
      if (gy > maxY) maxY = gy;
    };

    const cx = HALF_GRID;
    const cy = HALF_GRID;

    // 1. Stubby fluttering side fins + tiny tail
    const flutter = Math.sin(this.phase * 1.4) * 0.35;
    for (const side of [-1, 1]) {
      const fAng = this.angle + side * (Math.PI * 0.55 + flutter * side);
      const fx = cx + Math.cos(fAng) * (bodyR + 1.4 * size);
      const fy = cy + Math.sin(fAng) * (bodyR + 1.4 * size);
      const fr = Math.max(1, Math.round(1.5 * size));
      for (let dy = -fr; dy <= fr; dy++) {
        for (let dx = -fr; dx <= fr; dx++) {
          if (dx * dx + dy * dy <= fr * fr + 0.5) {
            setPx(Math.round(fx) + dx, Math.round(fy) + dy, PX_FIN);
          }
        }
      }
    }

    // Tiny tail wagging behind puffer
    const tailWag = Math.sin(this.phase) * 1.1 * size;
    const tailX = cx - cosA * (bodyR + 1.8 * size) + perpX * tailWag;
    const tailY = cy - sinA * (bodyR + 1.8 * size) + perpY * tailWag;
    setPx(Math.round(tailX), Math.round(tailY), PX_TAIL);
    setPx(Math.round(tailX - cosA), Math.round(tailY - sinA), PX_TAIL_TIP);

    // 2. Round plump puffer body with warm highlight + dorsal speckles
    const rInt = Math.ceil(bodyR);
    const rSq = (bodyR + 0.15) * (bodyR + 0.15);
    for (let dy = -rInt; dy <= rInt; dy++) {
      for (let dx = -rInt; dx <= rInt; dx++) {
        const dSq = dx * dx + dy * dy;
        if (dSq > rSq) continue;
        const gx = cx + dx;
        const gy = cy + dy;

        const light = -(dx + dy) / (bodyR * 1.6);
        let pxVal = PX_BASE;
        if (light > 0.28) pxVal = PX_HIGHLIGHT;
        else if (light < -0.25) pxVal = PX_SHADE;

        // Cute subtle dorsal tan-brown spots on upper back
        const backProj = -(dx * cosA + dy * sinA) / bodyR;
        if (backProj > -0.1 && backProj < 0.65 && ((gx * 3 + gy * 5) & 7) === 0 && dSq < rSq * 0.72) {
          pxVal = PX_SPOT_A;
        }
        setPx(gx, gy, pxVal);
      }
    }

    // 3. Cute spiky radial spines poking out around perimeter
    const spineCount = 10;
    for (let k = 0; k < spineCount; k++) {
      const sAng = this.angle + (k / spineCount) * Math.PI * 2 + 0.31;
      const sx = Math.round(cx + Math.cos(sAng) * (bodyR + 1.1 * Math.max(0.8, size)));
      const sy = Math.round(cy + Math.sin(sAng) * (bodyR + 1.1 * Math.max(0.8, size)));
      setPx(sx, sy, PX_OUTLINE);
    }

    // 4. Crisp 1px dark outline around body
    const oMinX = Math.max(0, minX - 1);
    const oMaxX = Math.min(GRID - 1, maxX + 1);
    const oMinY = Math.max(0, minY - 1);
    const oMaxY = Math.min(GRID - 1, maxY + 1);

    for (let gy = oMinY; gy <= oMaxY; gy++) {
      const row = gy * GRID;
      for (let gx = oMinX; gx <= oMaxX; gx++) {
        if (scratchBuf[row + gx] !== PX_EMPTY) continue;
        const left = gx > 0 ? scratchBuf[row + gx - 1] : 0;
        const right = gx < GRID - 1 ? scratchBuf[row + gx + 1] : 0;
        const up = gy > 0 ? scratchBuf[row - GRID + gx] : 0;
        const down = gy < GRID - 1 ? scratchBuf[row + GRID + gx] : 0;
        if (
          (left >= PX_BASE && left !== PX_FIN) ||
          (right >= PX_BASE && right !== PX_FIN) ||
          (up >= PX_BASE && up !== PX_FIN) ||
          (down >= PX_BASE && down !== PX_FIN)
        ) {
          scratchBuf[row + gx] = PX_OUTLINE;
        }
      }
    }

    // 5. Big cartoon eyes near front of pufferfish (drawn on top of body)
    const eyeFwd = bodyR * 0.48;
    const eyeSide = bodyR * 0.44;
    for (const side of [-1, 1]) {
      const ex = Math.round(cx + cosA * eyeFwd + perpX * eyeSide * side);
      const ey = Math.round(cy + sinA * eyeFwd + perpY * eyeSide * side);
      // White sclera (2x2 on normal+ size)
      setPx(ex, ey, PX_EYE_WHITE);
      if (size >= 0.7) {
        setPx(ex - Math.round(cosA), ey - Math.round(sinA), PX_EYE_WHITE);
        setPx(ex + Math.round(perpX * side), ey + Math.round(perpY * side), PX_EYE_WHITE);
      }
      // Crisp black pupil facing forward
      setPx(Math.round(ex + cosA * 0.6), Math.round(ey + sinA * 0.6), PX_EYE);
    }

    const palette = [
      null,
      spec.outline,
      spec.base,
      spec.shade,
      spec.highlight,
      spec.spotA,
      spec.spotB,
      spec.tail,
      spec.tailTip,
      spec.fin,
      spec.eye,
      '#FFFFFF',
    ];

    this._blitAndClearScratch(ctx, originX, originY, oMinX, oMaxX, oMinY, oMaxY, palette);
  }

  _blitAndClearScratch(ctx, originX, originY, minX, maxX, minY, maxY, palette) {
    const baseWX = originX - HALF_GRID;
    const baseWY = originY - HALF_GRID;

    for (let gy = minY; gy <= maxY; gy++) {
      const row = gy * GRID;
      let gx = minX;
      while (gx <= maxX) {
        const val = scratchBuf[row + gx];
        if (val === PX_EMPTY) {
          gx++;
          continue;
        }
        const startX = gx;
        scratchBuf[row + gx] = PX_EMPTY;
        gx++;
        while (gx <= maxX && scratchBuf[row + gx] === val) {
          scratchBuf[row + gx] = PX_EMPTY;
          gx++;
        }
        const color = palette[val];
        if (color) {
          ctx.fillStyle = color;
          ctx.fillRect(baseWX + startX, baseWY + gy, gx - startX, 1);
        }
      }
    }
  }
}

export function createPondPopulation(width = 320, height = 180, count = 16) {
  const total = Math.max(2, Math.round(count));
  const fish = [];

  // Curated mix matching the reel: rich variety across all 7 koi species + 1 pufferfish
  const koiMix = [
    { species: 'kohaku', size: 1.05 },
    { species: 'kohaku', size: 0.92 },
    { species: 'kohaku', size: 1.12 },
    { species: 'sanke', size: 0.90 },
    { species: 'sanke', size: 0.84 },
    { species: 'blackGold', size: 0.98 },
    { species: 'blackGold', size: 0.90 },
    { species: 'yamabuki', size: 1.04 },
    { species: 'benigoi', size: 1.24 }, // big vibrant orange koi like in dance_01.jpg
    { species: 'asagi', size: 1.08 },
    { species: 'asagi', size: 0.96 },
    { species: 'shiro', size: 1.06 },
    { species: 'shiro', size: 0.95 },
    { species: 'kohaku', size: 0.88 },
    { species: 'blackGold', size: 1.02 },
  ];

  const koiCount = total - 1;
  const cx = width * 0.5;
  const cy = height * 0.5;
  const rx = width * 0.34;
  const ry = height * 0.32;

  for (let i = 0; i < koiCount; i++) {
    const preset = koiMix[i] || {
      species: KOI_SPECIES_KEYS[i % KOI_SPECIES_KEYS.length],
      size: 0.88 + (i % 4) * 0.08,
    };
    const ang = (i / Math.max(1, koiCount)) * Math.PI * 2 + (i % 3) * 0.22;
    const radScale = 0.55 + (i % 3) * 0.22;
    const x = Math.max(24, Math.min(width - 24, cx + Math.cos(ang) * rx * radScale));
    const y = Math.max(24, Math.min(height - 24, cy + Math.sin(ang) * ry * radScale));

    fish.push(
      new Fish({
        id: i + 1,
        species: preset.species,
        x,
        y,
        angle: ang + Math.PI * 0.5,
        size: preset.size,
        isPlayer: false,
      })
    );
  }

  // Always include 1 cute spiky pufferfish near the pond center-left
  fish.push(
    new Fish({
      id: total,
      species: 'pufferfish',
      x: cx - width * 0.06,
      y: cy + height * 0.06,
      angle: 0.4,
      size: 0.95,
      isPlayer: false,
    })
  );

  return fish;
}
