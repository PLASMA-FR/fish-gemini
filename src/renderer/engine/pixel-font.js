// Crisp 5x7 retro pixel bitmap font and arcade HUD pixel primitives.
// All drawing snaps to integer pixel coordinates for nearest-neighbor clarity.

const GLYPHS = {
  A: [
    '01110',
    '10001',
    '10001',
    '11111',
    '10001',
    '10001',
    '10001',
  ],
  B: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10001',
    '10001',
    '11110',
  ],
  C: [
    '01111',
    '10000',
    '10000',
    '10000',
    '10000',
    '10000',
    '01111',
  ],
  D: [
    '11110',
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '11110',
  ],
  E: [
    '11111',
    '10000',
    '10000',
    '11110',
    '10000',
    '10000',
    '11111',
  ],
  F: [
    '11111',
    '10000',
    '10000',
    '11110',
    '10000',
    '10000',
    '10000',
  ],
  G: [
    '01111',
    '10000',
    '10000',
    '10111',
    '10001',
    '10001',
    '01110',
  ],
  H: [
    '10001',
    '10001',
    '10001',
    '11111',
    '10001',
    '10001',
    '10001',
  ],
  I: [
    '11111',
    '00100',
    '00100',
    '00100',
    '00100',
    '00100',
    '11111',
  ],
  J: [
    '00111',
    '00010',
    '00010',
    '00010',
    '10010',
    '10010',
    '01100',
  ],
  K: [
    '10001',
    '10010',
    '10100',
    '11000',
    '10100',
    '10010',
    '10001',
  ],
  L: [
    '10000',
    '10000',
    '10000',
    '10000',
    '10000',
    '10000',
    '11111',
  ],
  M: [
    '10001',
    '11011',
    '10101',
    '10101',
    '10001',
    '10001',
    '10001',
  ],
  N: [
    '10001',
    '11001',
    '10101',
    '10011',
    '10001',
    '10001',
    '10001',
  ],
  O: [
    '01110',
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '01110',
  ],
  P: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10000',
    '10000',
    '10000',
  ],
  Q: [
    '01110',
    '10001',
    '10001',
    '10001',
    '10101',
    '10010',
    '01101',
  ],
  R: [
    '11110',
    '10001',
    '10001',
    '11110',
    '10100',
    '10010',
    '10001',
  ],
  S: [
    '01111',
    '10000',
    '10000',
    '01110',
    '00001',
    '00001',
    '11110',
  ],
  T: [
    '11111',
    '00100',
    '00100',
    '00100',
    '00100',
    '00100',
    '00100',
  ],
  U: [
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '01110',
  ],
  V: [
    '10001',
    '10001',
    '10001',
    '10001',
    '10001',
    '01010',
    '00100',
  ],
  W: [
    '10001',
    '10001',
    '10001',
    '10101',
    '10101',
    '11011',
    '10001',
  ],
  X: [
    '10001',
    '10001',
    '01010',
    '00100',
    '01010',
    '10001',
    '10001',
  ],
  Y: [
    '10001',
    '10001',
    '01010',
    '00100',
    '00100',
    '00100',
    '00100',
  ],
  Z: [
    '11111',
    '00001',
    '00010',
    '00100',
    '01000',
    '10000',
    '11111',
  ],
  '0': [
    '01110',
    '10001',
    '10011',
    '10101',
    '11001',
    '10001',
    '01110',
  ],
  '1': [
    '00100',
    '01100',
    '00100',
    '00100',
    '00100',
    '00100',
    '01110',
  ],
  '2': [
    '01110',
    '10001',
    '00001',
    '00110',
    '01000',
    '10000',
    '11111',
  ],
  '3': [
    '11110',
    '00001',
    '00001',
    '01110',
    '00001',
    '00001',
    '11110',
  ],
  '4': [
    '00010',
    '00110',
    '01010',
    '10010',
    '11111',
    '00010',
    '00010',
  ],
  '5': [
    '11111',
    '10000',
    '11110',
    '00001',
    '00001',
    '10001',
    '01110',
  ],
  '6': [
    '01110',
    '10000',
    '11110',
    '10001',
    '10001',
    '10001',
    '01110',
  ],
  '7': [
    '11111',
    '00001',
    '00010',
    '00100',
    '01000',
    '01000',
    '01000',
  ],
  '8': [
    '01110',
    '10001',
    '10001',
    '01110',
    '10001',
    '10001',
    '01110',
  ],
  '9': [
    '01110',
    '10001',
    '10001',
    '01111',
    '00001',
    '00001',
    '01110',
  ],
  ' ': [
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
  ],
  '+': [
    '00000',
    '00100',
    '00100',
    '11111',
    '00100',
    '00100',
    '00000',
  ],
  '-': [
    '00000',
    '00000',
    '00000',
    '11111',
    '00000',
    '00000',
    '00000',
  ],
  '.': [
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '01100',
    '01100',
  ],
  ':': [
    '00000',
    '01100',
    '01100',
    '00000',
    '01100',
    '01100',
    '00000',
  ],
  '!': [
    '00100',
    '00100',
    '00100',
    '00100',
    '00100',
    '00000',
    '00100',
  ],
  '/': [
    '00001',
    '00010',
    '00010',
    '00100',
    '01000',
    '01000',
    '10000',
  ],
  '·': [
    '00000',
    '00000',
    '00000',
    '00100',
    '00000',
    '00000',
    '00000',
  ],
  ',': [
    '00000',
    '00000',
    '00000',
    '00000',
    '00100',
    '00100',
    '01000',
  ],
  "'": [
    '00100',
    '00100',
    '01000',
    '00000',
    '00000',
    '00000',
    '00000',
  ],
  '?': [
    '01110',
    '10001',
    '00001',
    '00110',
    '00100',
    '00000',
    '00100',
  ],
  '(': [
    '00010',
    '00100',
    '01000',
    '01000',
    '01000',
    '00100',
    '00010',
  ],
  ')': [
    '01000',
    '00100',
    '00010',
    '00010',
    '00010',
    '00100',
    '01000',
  ],
  '_': [
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '00000',
    '11111',
  ],
  '%': [
    '11001',
    '11010',
    '00010',
    '00100',
    '01000',
    '01011',
    '10011',
  ],
};

// Precompile glyph rows into horizontal run-length segments for ultra-fast rendering
const GLYPH_RUNS = Object.create(null);
for (const [ch, rows] of Object.entries(GLYPHS)) {
  const runs = [];
  for (let r = 0; r < 7; r++) {
    const row = rows[r];
    let c = 0;
    while (c < 5) {
      if (row[c] === '1') {
        const start = c;
        while (c < 5 && row[c] === '1') c++;
        runs.push(start, r, c - start);
      } else {
        c++;
      }
    }
  }
  GLYPH_RUNS[ch] = runs;
}

const CHAR_W = 5;
const CHAR_H = 7;
const CHAR_GAP = 1;

export function measurePixelText(text, scale = 1) {
  const str = String(text ?? '');
  if (!str.length) {
    return { width: 0, height: CHAR_H * scale };
  }
  const s = Math.max(1, scale);
  const width = (str.length * (CHAR_W + CHAR_GAP) - CHAR_GAP) * s;
  return { width, height: CHAR_H * s };
}

function drawGlyphPass(ctx, str, startX, startY, s) {
  const step = (CHAR_W + CHAR_GAP) * s;
  let cx = startX;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    const runs = GLYPH_RUNS[ch] || GLYPH_RUNS[ch.toUpperCase()];
    if (runs) {
      for (let j = 0; j < runs.length; j += 3) {
        ctx.fillRect(cx + runs[j] * s, startY + runs[j + 1] * s, runs[j + 2] * s, s);
      }
    }
    cx += step;
  }
}

export function drawPixelText(ctx, text, x, y, opts = {}) {
  const str = String(text ?? '').toUpperCase();
  if (!str.length) return;

  const {
    scale = 1,
    color = '#FFFFFF',
    shadowColor = '#0A2A35',
    align = 'left',
  } = opts;

  const s = Math.max(1, Math.round(scale));
  const { width } = measurePixelText(str, s);

  let drawX = Math.round(x);
  if (align === 'center') {
    drawX = Math.round(x - width / 2);
  } else if (align === 'right') {
    drawX = Math.round(x - width);
  }
  const drawY = Math.round(y);

  if (shadowColor) {
    ctx.fillStyle = shadowColor;
    drawGlyphPass(ctx, str, drawX + s, drawY + s, s);
  }

  ctx.fillStyle = color;
  drawGlyphPass(ctx, str, drawX, drawY, s);
}

// 9x8 pixel-art heart sprite:
// '.' = empty, 'O' = dark outline, 'R' = bright red, 'D' = deep red shade, 'H' = white shine
const HEART_FILLED = [
  '.OO...OO.',
  'ORRO.ORRO',
  'OHRRORRRR',
  'ORRRRRRDO',
  '.ORRRRDO.',
  '..ORRDO..',
  '...ODO...',
  '....O....',
];

const HEART_EMPTY = [
  '.OO...OO.',
  'O..O.O..O',
  'O...O...O',
  'O.......O',
  '.O.....O.',
  '..O...O..',
  '...O.O...',
  '....O....',
];

export function drawPixelHeart(ctx, x, y, scale = 1, filled = true) {
  const s = Math.max(1, Math.round(scale));
  const bx = Math.round(x);
  const by = Math.round(y);
  const rows = filled ? HEART_FILLED : HEART_EMPTY;

  for (let r = 0; r < rows.length; r++) {
    const row = rows[r];
    for (let c = 0; c < row.length; c++) {
      const ch = row[c];
      if (ch === '.') continue;
      if (ch === 'O') ctx.fillStyle = filled ? '#2A0B14' : '#0E3240';
      else if (ch === 'R') ctx.fillStyle = '#FF384C';
      else if (ch === 'D') ctx.fillStyle = '#C91D35';
      else if (ch === 'H') ctx.fillStyle = '#FFB8C2';
      ctx.fillRect(bx + c * s, by + r * s, s, s);
    }
  }
}

export function drawPixelCrosshair(ctx, x, y, scale = 1, color = '#FFFFFF') {
  const s = Math.max(1, Math.round(scale));
  const cx = Math.round(x);
  const cy = Math.round(y);
  const gap = 2 * s;
  const arm = 3 * s;

  // Subtle dark pixel shadow for visibility over bright caustics
  ctx.fillStyle = 'rgba(10, 42, 53, 0.55)';
  // Top arm
  ctx.fillRect(cx + s, cy - gap - arm + s, s, arm);
  // Bottom arm
  ctx.fillRect(cx + s, cy + gap + s, s, arm);
  // Left arm
  ctx.fillRect(cx - gap - arm + s, cy + s, arm, s);
  // Right arm
  ctx.fillRect(cx + gap + s, cy + s, arm, s);

  // Crisp bright crosshair arms
  ctx.fillStyle = color;
  ctx.fillRect(cx, cy - gap - arm, s, arm);
  ctx.fillRect(cx, cy + gap, s, arm);
  ctx.fillRect(cx - gap - arm, cy, arm, s);
  ctx.fillRect(cx + gap, cy, arm, s);

  // Tiny center cyan dot
  ctx.fillStyle = '#C8FFFF';
  ctx.fillRect(cx, cy, s, s);
}
