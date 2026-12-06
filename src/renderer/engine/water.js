// Pixel-art koi pond water engine:
// - Layered turquoise/cyan undulating diagonal wave bands (#2BA8BC, #40C4D4, #5CE0E8, #7BF0F5)
// - Animated translucent white-cyan Voronoi/cellular caustic web
// - Stationary clusters of muted teal-grey pixel river pebbles on the pond bed
// - Expanding solid and dotted pixel-art circular shockwave ripples
// - Notched green pixel-art lily pads with radial veins, dark 1px outline, drop shadows, and pink lotus blossoms

// Deterministic pseudo-random helper for consistent pond layout on resize
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Pre-packed ABGR (little-endian Uint32) palette helpers
function packRGBA(r, g, b, a = 255) {
  return ((a & 255) << 24) | ((b & 255) << 16) | ((g & 255) << 8) | (r & 255);
}

// 4 quantized turquoise/cyan water wave bands matching the reel
const BAND_RGB = [
  [0x2B, 0xA8, 0xBC], // #2BA8BC deepest turquoise
  [0x40, 0xC4, 0xD4], // #40C4D4 mid-deep cyan
  [0x5C, 0xE0, 0xE8], // #5CE0E8 bright aqua
  [0x7B, 0xF0, 0xF5], // #7BF0F5 lightest sunlit cyan
];

// Caustic tint blend targets (white-cyan cellular ridges & intersections)
const BAND_CAUSTIC_SOFT = BAND_RGB.map(([r, g, b]) =>
  packRGBA(
    Math.min(255, Math.round(r + (235 - r) * 0.28)),
    Math.min(255, Math.round(g + (255 - g) * 0.32)),
    Math.min(255, Math.round(b + (255 - b) * 0.34)),
    255
  )
);
const BAND_CAUSTIC_BRIGHT = BAND_RGB.map(([r, g, b]) =>
  packRGBA(
    Math.min(255, Math.round(r + (248 - r) * 0.56)),
    Math.min(255, Math.round(g + (255 - g) * 0.60)),
    Math.min(255, Math.round(b + (255 - b) * 0.62)),
    255
  )
);
const BAND_CAUSTIC_NODE = BAND_RGB.map(([r, g, b]) =>
  packRGBA(
    Math.min(255, Math.round(r + (255 - r) * 0.78)),
    Math.min(255, Math.round(g + (255 - g) * 0.80)),
    Math.min(255, Math.round(b + (255 - b) * 0.82)),
    255
  )
);
const BAND_PACKED = BAND_RGB.map(([r, g, b]) => packRGBA(r, g, b, 255));

// 1024-entry sine lookup table for zero-trig-call inner pixel loop
const SIN_LUT_SIZE = 1024;
const SIN_LUT_MASK = SIN_LUT_SIZE - 1;
const SIN_LUT_SCALE = SIN_LUT_SIZE / (Math.PI * 2);
const SIN_LUT = new Float32Array(SIN_LUT_SIZE);
for (let i = 0; i < SIN_LUT_SIZE; i++) {
  SIN_LUT[i] = Math.sin((i / SIN_LUT_SIZE) * Math.PI * 2);
}

export class PondWater {
  constructor(width = 320, height = 180) {
    this.width = 0;
    this.height = 0;
    this.time = 0;
    this.audioEnergy = 0;
    this.ripples = [];
    this.pebbleClusters = [];
    this.lilyPads = [];

    // Offscreen pixel buffer for crisp zero-allocation water + caustic rendering
    this._canvas = null;
    this._ctx = null;
    this._imageData = null;
    this._pixels32 = null;

    // Voronoi cellular grid state (grid cell size ~44 virtual pixels)
    this._cellSize = 44;
    this._gridCols = 0;
    this._gridRows = 0;
    this._ptsBaseX = null;
    this._ptsBaseY = null;
    this._ptsPhase = null;
    this._ptsSpeed = null;
    this._ptsCurX = null;
    this._ptsCurY = null;

    // Precomputed sine warp per row & column to eliminate Math.sin from inner loop
    this._rowSin = null;
    this._colSin = null;
    this._pebbleCanvas = null;
    this._lilyPadSprites = [];

    this.resize(width, height);
  }

  resize(width, height) {
    const w = Math.max(64, Math.round(width));
    const h = Math.max(64, Math.round(height));
    if (w === this.width && h === this.height && this._pixels32) return;

    this.width = w;
    this.height = h;

    // Setup offscreen buffer if in browser/DOM environment
    if (typeof document !== 'undefined') {
      this._canvas = document.createElement('canvas');
      this._canvas.width = w;
      this._canvas.height = h;
      this._ctx = this._canvas.getContext('2d', { alpha: false });
      this._imageData = this._ctx.createImageData(w, h);
      this._pixels32 = new Uint32Array(this._imageData.data.buffer);
    } else {
      this._pixels32 = new Uint32Array(w * h);
    }

    this._rowSin = new Float32Array(h);
    this._colSin = new Float32Array(w);
    this._initVoronoiGrid(w, h);
    this._initPebbles(w, h);
    this._initLilyPads(w, h);
  }

  _initVoronoiGrid(w, h) {
    // Scale Voronoi cell size gently with virtual resolution (~42–56 px)
    this._cellSize = Math.max(36, Math.min(58, Math.round(Math.min(w, h) * 0.24)));
    const cs = this._cellSize;
    this._gridCols = Math.ceil(w / cs) + 2;
    this._gridRows = Math.ceil(h / cs) + 2;
    const total = this._gridCols * this._gridRows;

    this._ptsBaseX = new Float32Array(total);
    this._ptsBaseY = new Float32Array(total);
    this._ptsPhase = new Float32Array(total);
    this._ptsSpeed = new Float32Array(total);
    this._ptsCurX = new Float32Array(total);
    this._ptsCurY = new Float32Array(total);

    const rng = mulberry32(133742);
    for (let gy = 0; gy < this._gridRows; gy++) {
      for (let gx = 0; gx < this._gridCols; gx++) {
        const idx = gy * this._gridCols + gx;
        // Cell origin offset by -1 cell so border cells wrap cleanly off-screen
        this._ptsBaseX[idx] = (gx - 1 + 0.18 + rng() * 0.64) * cs;
        this._ptsBaseY[idx] = (gy - 1 + 0.18 + rng() * 0.64) * cs;
        this._ptsPhase[idx] = rng() * Math.PI * 2;
        this._ptsSpeed[idx] = 0.45 + rng() * 0.55;
      }
    }
  }

  _initPebbles(w, h) {
    const rng = mulberry32(902107);
    this.pebbleClusters = [];

    // 7–9 natural clusters of muted teal-grey pixel river pebbles on the pond bed
    const clusterSpecs = [
      { rx: 0.12, ry: 0.24 },
      { rx: 0.26, ry: 0.54 },
      { rx: 0.17, ry: 0.80 },
      { rx: 0.48, ry: 0.20 },
      { rx: 0.62, ry: 0.58 },
      { rx: 0.78, ry: 0.28 },
      { rx: 0.84, ry: 0.72 },
      { rx: 0.43, ry: 0.84 },
    ];

    for (const spec of clusterSpecs) {
      const cx = Math.round(spec.rx * w + (rng() - 0.5) * w * 0.06);
      const cy = Math.round(spec.ry * h + (rng() - 0.5) * h * 0.06);
      const count = 2 + Math.floor(rng() * 3); // 2 to 4 stones per cluster
      const stones = [];
      for (let i = 0; i < count; i++) {
        const ang = rng() * Math.PI * 2;
        const dist = i === 0 ? 0 : 2.5 + rng() * 5.5;
        stones.push({
          dx: Math.round(Math.cos(ang) * dist),
          dy: Math.round(Math.sin(ang) * dist),
          rx: 2 + Math.floor(rng() * 2.6), // radius 2–4 px
          ry: 2 + Math.floor(rng() * 2.1),
          shade: Math.floor(rng() * 3),
        });
      }
      this.pebbleClusters.push({ cx, cy, stones });
    }

    // Pre-render stationary pebbles into a cached offscreen layer for zero per-frame cost
    if (typeof document !== 'undefined') {
      const pCanvas = document.createElement('canvas');
      pCanvas.width = w;
      pCanvas.height = h;
      const pCtx = pCanvas.getContext('2d');
      this._renderPebblesToCtx(pCtx);
      this._pebbleCanvas = pCanvas;
    } else {
      this._pebbleCanvas = null;
    }
  }

  _renderPebblesToCtx(ctx) {
    const bodyColors = [
      'rgba(78, 145, 158, 0.72)',
      'rgba(92, 160, 172, 0.70)',
      'rgba(68, 132, 146, 0.74)',
    ];
    for (const cluster of this.pebbleClusters) {
      for (const s of cluster.stones) {
        const sx = cluster.cx + s.dx;
        const sy = cluster.cy + s.dy;
        const rx = s.rx;
        const ry = s.ry;

        // Soft bottom-right pebble shadow on pond bed
        ctx.fillStyle = 'rgba(22, 82, 98, 0.36)';
        for (let py = -ry; py <= ry; py++) {
          for (let px = -rx; px <= rx; px++) {
            if ((px * px) / (rx * rx) + (py * py) / (ry * ry) <= 1.0) {
              ctx.fillRect(sx + px + 1, sy + py + 1, 1, 1);
            }
          }
        }

        // Pebble body
        ctx.fillStyle = bodyColors[s.shade];
        for (let py = -ry; py <= ry; py++) {
          for (let px = -rx; px <= rx; px++) {
            const d = (px * px) / (rx * rx) + (py * py) / (ry * ry);
            if (d <= 1.0) {
              ctx.fillRect(sx + px, sy + py, 1, 1);
            }
          }
        }

        // Subtle dark lower rim + light top-left highlight pixel
        ctx.fillStyle = 'rgba(34, 96, 112, 0.55)';
        ctx.fillRect(sx, sy + ry - 1, Math.max(1, rx), 1);
        ctx.fillStyle = 'rgba(176, 232, 238, 0.65)';
        ctx.fillRect(sx - Math.max(1, rx - 1), sy - Math.max(1, ry - 1), 1, 1);
        if (rx >= 3) {
          ctx.fillRect(sx - rx + 2, sy - ry + 1, 1, 1);
        }
      }
    }
  }

  _initLilyPads(w, h) {
    // 5 notched green pixel-art lily pads arranged like the reel (edges + upper-mid),
    // with 1–2 sporting a small pink lotus blossom.
    const baseRadius = Math.max(9, Math.min(16, Math.round(Math.min(w, h) * 0.068)));
    const specs = [
      { rx: 0.05, ry: 0.12, rScale: 0.92, notchAngle: 0.55, hasLotus: true, phase: 0.2 },
      { rx: 0.44, ry: 0.24, rScale: 1.08, notchAngle: -1.95, hasLotus: false, phase: 1.4 },
      { rx: 0.87, ry: 0.22, rScale: 0.88, notchAngle: 2.35, hasLotus: false, phase: 2.8 },
      { rx: 0.07, ry: 0.72, rScale: 0.96, notchAngle: 1.25, hasLotus: false, phase: 4.1 },
      { rx: 0.88, ry: 0.78, rScale: 1.00, notchAngle: -0.75, hasLotus: true, phase: 5.2 },
    ];

    this.lilyPads = specs.map((sp) => ({
      x: Math.round(sp.rx * w),
      y: Math.round(sp.ry * h),
      radius: Math.max(8, Math.round(baseRadius * sp.rScale)),
      notchAngle: sp.notchAngle,
      hasLotus: sp.hasLotus,
      phase: sp.phase,
    }));

    // Pre-bake each lily pad (and its offset drop shadow) into crisp pixel-art sprites
    this._lilyPadSprites = this.lilyPads.map((pad) => this._bakeLilyPadSprite(pad));
  }

  _bakeLilyPadSprite(pad) {
    const r = pad.radius;
    const margin = 4;
    const size = (r + margin) * 2 + 1;
    const cx = r + margin;
    const cy = r + margin;

    if (typeof document === 'undefined') {
      return { canvas: null, cx, cy, size };
    }

    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const notchHalf = 0.38; // ~44° V-notch wedge cut out
    const mask = new Uint8Array(size * size);

    // Build interior pixel mask for notched circular lily pad
    for (let y = 0; y < size; y++) {
      const dy = y - cy;
      for (let x = 0; x < size; x++) {
        const dx = x - cx;
        const dist = Math.hypot(dx, dy);
        if (dist <= r + 0.15) {
          let ang = Math.atan2(dy, dx) - pad.notchAngle;
          while (ang > Math.PI) ang -= Math.PI * 2;
          while (ang < -Math.PI) ang += Math.PI * 2;
          if (Math.abs(ang) > notchHalf || dist < 1.3) {
            mask[y * size + x] = 1;
          }
        }
      }
    }

    // 1. Offset drop shadow (shifted +2, +3 down-right)
    ctx.fillStyle = 'rgba(10, 52, 66, 0.30)';
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (mask[y * size + x]) {
          const sx = x + 2;
          const sy = y + 3;
          if (sx < size && sy < size) {
            ctx.fillRect(sx, sy, 1, 1);
          }
        }
      }
    }

    // 2. Crisp 1px dark outline around the pad silhouette (including notch edges)
    ctx.fillStyle = '#183C14';
    for (let y = 1; y < size - 1; y++) {
      for (let x = 1; x < size - 1; x++) {
        if (!mask[y * size + x]) {
          if (
            mask[y * size + (x - 1)] ||
            mask[y * size + (x + 1)] ||
            mask[(y - 1) * size + x] ||
            mask[(y + 1) * size + x]
          ) {
            ctx.fillRect(x, y, 1, 1);
          }
        }
      }
    }

    // 3. Layered green fill, sunlit highlight, and radial veins
    const numVeins = 7;
    for (let y = 0; y < size; y++) {
      const dy = y - cy;
      for (let x = 0; x < size; x++) {
        if (!mask[y * size + x]) continue;
        const dx = x - cx;
        const dist = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx);

        // Directional top-left sunlit shading
        const light = -(dx + dy) / (r * 1.6);
        let color = '#4EA12C'; // primary lush lily green
        if (light > 0.32 && dist < r * 0.88) {
          color = '#6CC23E'; // bright sunlit top-left
        } else if (light < -0.35 || dist > r * 0.85) {
          color = '#3C8520'; // deeper rim/lower shade
        }

        // Radial veins fanning out from center
        if (dist > 1.8 && dist < r - 1.2) {
          const relAng = ang - pad.notchAngle;
          const sector = ((relAng + Math.PI * 4) % ((Math.PI * 2) / numVeins));
          const veinDist = Math.abs(sector - Math.PI / numVeins) * dist;
          if (veinDist < 0.65) {
            color = light > 0.2 ? '#59AD32' : '#35771C';
          }
        }

        // Center stem dimple
        if (dist < 1.6) {
          color = '#2E6A18';
        }

        ctx.fillStyle = color;
        ctx.fillRect(x, y, 1, 1);
      }
    }

    // 4. Optional small pixel-art pink lotus blossom resting near the pad center
    if (pad.hasLotus) {
      const lx = cx + Math.round(Math.cos(pad.notchAngle + Math.PI) * (r * 0.25));
      const ly = cy + Math.round(Math.sin(pad.notchAngle + Math.PI) * (r * 0.25));
      // Dark outline behind flower
      ctx.fillStyle = '#521E36';
      ctx.fillRect(lx - 3, ly - 1, 7, 3);
      ctx.fillRect(lx - 1, ly - 3, 3, 7);
      ctx.fillRect(lx - 2, ly - 2, 5, 5);
      // Outer pink petals
      ctx.fillStyle = '#EB78A4';
      ctx.fillRect(lx - 2, ly - 1, 5, 3);
      ctx.fillRect(lx - 1, ly - 2, 3, 5);
      // Inner pale pink petals
      ctx.fillStyle = '#FFB6D2';
      ctx.fillRect(lx - 1, ly - 1, 3, 3);
      // Bright highlight pixels on petal tips
      ctx.fillStyle = '#FFE4F0';
      ctx.fillRect(lx - 2, ly, 1, 1);
      ctx.fillRect(lx, ly - 2, 1, 1);
      // Golden pollen center
      ctx.fillStyle = '#FFE052';
      ctx.fillRect(lx, ly, 1, 1);
    }

    return { canvas, cx, cy, size };
  }

  addRipple(x, y, opts = {}) {
    const {
      maxRadius = 46,
      color = '#E8FFFF',
      dotted = false,
      speed = 36,
      thickness = 1,
    } = opts;

    // Cap total simultaneous ripples for smooth 60fps even during intense beat drops
    if (this.ripples.length >= 28) {
      this.ripples.shift();
    }

    this.ripples.push({
      x: Number(x) || this.width * 0.5,
      y: Number(y) || this.height * 0.5,
      radius: 2,
      maxRadius: Math.max(8, maxRadius),
      color,
      dotted: Boolean(dotted),
      speed: Math.max(8, speed),
      thickness: Math.max(1, Math.round(thickness)),
      alpha: 0.85,
      phase: Math.random() * Math.PI * 2,
    });
  }

  update(dt, audioEnergy = 0) {
    const clampedDt = Math.min(0.05, Math.max(0, dt || 0));
    const energy = Math.max(0, Math.min(1.5, Number(audioEnergy) || 0));
    this.audioEnergy += (energy - this.audioEnergy) * Math.min(1, clampedDt * 8);

    // Water flow speeds up subtly with music energy
    this.time += clampedDt * (1.0 + this.audioEnergy * 0.45);

    // Update active expanding ripples
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.radius += r.speed * clampedDt;
      const progress = r.radius / r.maxRadius;
      if (progress >= 1) {
        this.ripples.splice(i, 1);
      } else {
        // Smooth fade-out curve
        r.alpha = Math.max(0, (1 - progress) * (1 - progress * 0.35) * 0.85);
      }
    }
  }

  _updateWaterBuffer() {
    const w = this.width;
    const h = this.height;
    const pixels = this._pixels32;
    const t = this.time;

    // 1. Update drifting Voronoi seed points
    const cs = this._cellSize;
    const invCs = 1 / cs;
    const cols = this._gridCols;
    const rows = this._gridRows;
    const totalPts = cols * rows;
    const driftAmp = cs * 0.22;

    const baseX = this._ptsBaseX;
    const baseY = this._ptsBaseY;
    const phase = this._ptsPhase;
    const speed = this._ptsSpeed;
    const curX = this._ptsCurX;
    const curY = this._ptsCurY;

    for (let i = 0; i < totalPts; i++) {
      const a = t * speed[i] + phase[i];
      curX[i] = baseX[i] + Math.cos(a) * driftAmp;
      curY[i] = baseY[i] + Math.sin(a * 0.83 + 1.1) * driftAmp;
    }

    // 2. Precompute row & column sine warps for diagonal wave bands
    const rowSin = this._rowSin;
    const colSin = this._colSin;
    const waveFreq = 0.042;
    const rowWarpFreq = 0.036;
    const rowTime = t * 0.72;
    const phaseShift = t * 0.55;
    for (let y = 0; y < h; y++) {
      rowSin[y] = y * waveFreq + Math.sin(y * rowWarpFreq + rowTime) * 1.45 + phaseShift;
    }
    for (let x = 0; x < w; x++) {
      colSin[x] = x * waveFreq + Math.sin(x * 0.018 - rowTime * 0.6) * 0.45;
    }

    // Caustic edge thresholds + fast squared-difference reject bound
    const energyPulse = 1.0 + this.audioEnergy * 0.22;
    const ridgeSoft = 4.6 * energyPulse;
    const ridgeBright = 2.1 * energyPulse;
    const nodeThresh = 5.4 * energyPulse;
    const fastRejectSq = ridgeSoft * (2.6 * cs + ridgeSoft);

    // 3. Render quantized diagonal wave bands + Voronoi cellular caustic web
    // Process in horizontal spans of one Voronoi cell width so the 9 neighbor points
    // stay in registers across ~44 consecutive pixels (huge V8 speedup).
    let pIdx = 0;
    for (let y = 0; y < h; y++) {
      const rTerm = rowSin[y];
      const gy0 = ((y * invCs) | 0) + 1;
      const rUp = (gy0 - 1) * cols;
      const rMid = gy0 * cols;
      const rDn = (gy0 + 1) * cols;

      let x = 0;
      let gx0 = 1;
      while (x < w) {
        const xEnd = Math.min(w, gx0 * cs);

        // Load all 9 neighbor cell points (dx computed per x, dy constant for entire span!)
        const i0 = rUp + gx0 - 1;
        const x0 = curX[i0], dy0Sq = (y - curY[i0]) * (y - curY[i0]);
        const i1 = rUp + gx0;
        const x1 = curX[i1], dy1Sq = (y - curY[i1]) * (y - curY[i1]);
        const i2 = rUp + gx0 + 1;
        const x2 = curX[i2], dy2Sq = (y - curY[i2]) * (y - curY[i2]);

        const i3 = rMid + gx0 - 1;
        const x3 = curX[i3], dy3Sq = (y - curY[i3]) * (y - curY[i3]);
        const i4 = rMid + gx0;
        const x4 = curX[i4], dy4Sq = (y - curY[i4]) * (y - curY[i4]);
        const i5 = rMid + gx0 + 1;
        const x5 = curX[i5], dy5Sq = (y - curY[i5]) * (y - curY[i5]);

        const i6 = rDn + gx0 - 1;
        const x6 = curX[i6], dy6Sq = (y - curY[i6]) * (y - curY[i6]);
        const i7 = rDn + gx0;
        const x7 = curX[i7], dy7Sq = (y - curY[i7]) * (y - curY[i7]);
        const i8 = rDn + gx0 + 1;
        const x8 = curX[i8], dy8Sq = (y - curY[i8]) * (y - curY[i8]);

        for (; x < xEnd; x++) {
          // Fast LUT sine for quantized diagonal wave band
          const wVal = SIN_LUT[((rTerm + colSin[x]) * SIN_LUT_SCALE) & SIN_LUT_MASK];
          let band;
          if (wVal < -0.45) band = 0;
          else if (wVal < 0.05) band = 1;
          else if (wVal < 0.55) band = 2;
          else band = 3;

          // Unrolled 9-neighbor Voronoi F1/F2/F3 squared distances
          let d1Sq = 1e9, d2Sq = 1e9, d3Sq = 1e9;
          let dx, dSq;

          dx = x - x0; dSq = dx * dx + dy0Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          dx = x - x1; dSq = dx * dx + dy1Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          dx = x - x2; dSq = dx * dx + dy2Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          dx = x - x3; dSq = dx * dx + dy3Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          dx = x - x4; dSq = dx * dx + dy4Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          dx = x - x5; dSq = dx * dx + dy5Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          dx = x - x6; dSq = dx * dx + dy6Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          dx = x - x7; dSq = dx * dx + dy7Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          dx = x - x8; dSq = dx * dx + dy8Sq;
          if (dSq < d1Sq) { d3Sq = d2Sq; d2Sq = d1Sq; d1Sq = dSq; } else if (dSq < d2Sq) { d3Sq = d2Sq; d2Sq = dSq; } else if (dSq < d3Sq) { d3Sq = dSq; }

          // Skip Math.sqrt completely for pixels far inside Voronoi cell interiors
          if (d2Sq - d1Sq > fastRejectSq) {
            pixels[pIdx++] = BAND_PACKED[band];
          } else {
            const d1 = Math.sqrt(d1Sq);
            const edgeDist = Math.sqrt(d2Sq) - d1;
            if (edgeDist < ridgeBright) {
              if (Math.sqrt(d3Sq) - d1 < nodeThresh) {
                pixels[pIdx++] = BAND_CAUSTIC_NODE[band];
              } else {
                pixels[pIdx++] = BAND_CAUSTIC_BRIGHT[band];
              }
            } else if (edgeDist < ridgeSoft) {
              pixels[pIdx++] = BAND_CAUSTIC_SOFT[band];
            } else {
              pixels[pIdx++] = BAND_PACKED[band];
            }
          }
        }
        gx0++;
      }
    }
  }

  drawBackground(ctx) {
    this._updateWaterBuffer();

    if (this._ctx && this._imageData && this._canvas) {
      this._ctx.putImageData(this._imageData, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(this._canvas, 0, 0);
      if (this._pebbleCanvas) {
        ctx.drawImage(this._pebbleCanvas, 0, 0);
      }
    } else {
      // Fallback for non-DOM environments
      ctx.fillStyle = '#40C4D4';
      ctx.fillRect(0, 0, this.width, this.height);
      this._renderPebblesToCtx(ctx);
    }
  }

  drawRipples(ctx) {
    if (!this.ripples.length) return;

    ctx.save();
    for (let i = 0; i < this.ripples.length; i++) {
      const r = this.ripples[i];
      if (r.alpha <= 0.02) continue;

      const cx = Math.round(r.x);
      const cy = Math.round(r.y);
      const rad = Math.round(r.radius);
      if (rad < 2) continue;

      ctx.globalAlpha = r.alpha;
      ctx.fillStyle = r.color;

      if (r.dotted) {
        // Crisp dotted pixel-art shockwave ring (evenly spaced pixel dots around circle)
        const circumference = 2 * Math.PI * rad;
        const dotCount = Math.max(10, Math.round(circumference / 5));
        const t = r.thickness;
        for (let k = 0; k < dotCount; k++) {
          const ang = r.phase + (k / dotCount) * Math.PI * 2;
          const px = Math.round(cx + Math.cos(ang) * rad);
          const py = Math.round(cy + Math.sin(ang) * rad);
          ctx.fillRect(px, py, t, t);
        }
      } else {
        // Crisp integer midpoint circle algorithm for solid pixel-art ripple ring
        this._plotPixelCircle(ctx, cx, cy, rad, r.thickness);
        if (r.thickness > 1 && rad > 3) {
          ctx.globalAlpha = r.alpha * 0.55;
          this._plotPixelCircle(ctx, cx, cy, rad - 1, 1);
        }
      }
    }
    ctx.restore();
  }

  _plotPixelCircle(ctx, cx, cy, radius, size = 1) {
    let x = radius;
    let y = 0;
    let err = 1 - x;

    while (x >= y) {
      ctx.fillRect(cx + x, cy + y, size, size);
      ctx.fillRect(cx + y, cy + x, size, size);
      ctx.fillRect(cx - y, cy + x, size, size);
      ctx.fillRect(cx - x, cy + y, size, size);
      ctx.fillRect(cx - x, cy - y, size, size);
      ctx.fillRect(cx - y, cy - x, size, size);
      ctx.fillRect(cx + y, cy - x, size, size);
      ctx.fillRect(cx + x, cy - y, size, size);
      y++;
      if (err < 0) {
        err += 2 * y + 1;
      } else {
        x--;
        err += 2 * (y - x) + 1;
      }
    }
  }

  drawLilyPads(ctx) {
    if (!this.lilyPads.length) return;

    ctx.save();
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < this.lilyPads.length; i++) {
      const pad = this.lilyPads[i];
      const sprite = this._lilyPadSprites[i];
      // Gentle water bobbing (snapped to crisp integer virtual pixels)
      const bobX = Math.round(Math.sin(this.time * 0.65 + pad.phase) * 0.9);
      const bobY = Math.round(Math.cos(this.time * 0.52 + pad.phase * 1.3) * 0.9);
      const drawX = pad.x + bobX;
      const drawY = pad.y + bobY;

      if (sprite && sprite.canvas) {
        ctx.drawImage(sprite.canvas, drawX - sprite.cx, drawY - sprite.cy);
      } else {
        // Minimal non-DOM fallback
        ctx.fillStyle = '#4EA12C';
        ctx.fillRect(drawX - pad.radius, drawY - pad.radius, pad.radius * 2, pad.radius * 2);
      }
    }
    ctx.restore();
  }
}
