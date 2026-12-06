#!/usr/bin/env node
'use strict';

/**
 * Pure-Node pixel-art icon generator for Fish Gemini (zero native dependencies).
 *
 * Generates:
 *   - assets/icon.png                 (512x512 pixel-art koi pond app icon)
 *   - assets/tray-icon.png            (32x32 white pixel-art koi fish tray icon)
 *   - assets/tray-iconTemplate.png    (16x16 macOS monochrome template icon)
 *   - assets/tray-iconTemplate@2x.png (32x32 macOS Retina monochrome template icon)
 *
 * Usage:
 *   node scripts/generate-icons.js          # generate all PNG assets
 *   node scripts/generate-icons.js --verify # verify existing PNG assets
 */

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ASSETS_DIR = path.resolve(__dirname, '..', 'assets');
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

// Precompute CRC32 table for PNG chunk encoding
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression: deflate
  ihdr[11] = 0; // filter: adaptive
  ihdr[12] = 0; // interlace: none

  // Raw scanlines: 1 filter byte (0 = None) + width * 4 RGBA bytes per row
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function createCanvas(width, height) {
  const buf = Buffer.alloc(width * height * 4, 0);

  function setPixel(x, y, r, g, b, a = 255) {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const idx = (y * width + x) * 4;
    if (a >= 255 || buf[idx + 3] === 0) {
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = a;
      return;
    }
    if (a <= 0) return;
    const srcA = a / 255;
    const dstA = buf[idx + 3] / 255;
    const outA = srcA + dstA * (1 - srcA);
    buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
    buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
    buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
    buf[idx + 3] = Math.round(outA * 255);
  }

  function hex(colorHex, alpha = 255) {
    const n = parseInt(colorHex.replace('#', ''), 16);
    return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff, alpha];
  }

  function px(x, y, colorHex, alpha = 255) {
    const [r, g, b, a] = hex(colorHex, alpha);
    setPixel(Math.round(x), Math.round(y), r, g, b, a);
  }

  return { width, height, buf, setPixel, px };
}

function upscaleNearest(src, scale) {
  const dstW = src.width * scale;
  const dstH = src.height * scale;
  const dst = Buffer.alloc(dstW * dstH * 4, 0);

  for (let y = 0; y < dstH; y++) {
    const sy = Math.floor(y / scale);
    for (let x = 0; x < dstW; x++) {
      const sx = Math.floor(x / scale);
      const si = (sy * src.width + sx) * 4;
      const di = (y * dstW + x) * 4;
      dst[di] = src.buf[si];
      dst[di + 1] = src.buf[si + 1];
      dst[di + 2] = src.buf[si + 2];
      dst[di + 3] = src.buf[si + 3];
    }
  }
  return { width: dstW, height: dstH, buf: dst };
}

/**
 * Check if pixel (x, y) is inside a rounded-square icon silhouette on a 32x32 grid.
 */
function insideRoundedSquare(x, y, size, radius) {
  const cx = Math.min(Math.max(x, radius), size - 1 - radius);
  const cy = Math.min(Math.max(y, radius), size - 1 - radius);
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= radius * radius + 0.5;
}

/**
 * Generate the 512x512 pixel-art Koi Pond app icon (32x32 pixel art upscaled 16x).
 * Matches the reel's bright turquoise undulating pond + caustic glints + green lily pad
 * with pink lotus blossom + orange-and-white Kohaku koi swimming diagonally.
 */
function buildAppIcon() {
  const GRID = 32;
  const c = createCanvas(GRID, GRID);
  const radius = 6;

  // 1. Turquoise water diagonal wave bands inside rounded square
  const wavePalette = ['#2BA8BC', '#40C4D4', '#5CE0E8', '#7BF0F5'];
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (!insideRoundedSquare(x, y, GRID, radius)) continue;

      const wave = Math.sin((x + y * 0.85) * 0.42) + 0.35 * Math.cos((x - y) * 0.35);
      let band = 1;
      if (wave < -0.55) band = 0;
      else if (wave < 0.1) band = 1;
      else if (wave < 0.72) band = 2;
      else band = 3;

      c.px(x, y, wavePalette[band]);
    }
  }

  // 2. Subtle pixel caustic web lines
  const caustics = [
    [5, 3], [6, 4], [7, 5], [8, 5], [9, 6], [10, 7],
    [4, 10], [5, 11], [6, 12], [7, 13], [8, 12], [9, 11],
    [13, 3], [14, 4], [14, 5], [13, 6], [12, 7],
    [3, 19], [4, 20], [5, 21], [6, 21], [7, 20],
    [19, 25], [20, 26], [21, 27], [22, 26], [23, 25],
    [25, 18], [26, 19], [27, 20], [26, 21],
  ];
  for (const [x, y] of caustics) {
    if (insideRoundedSquare(x, y, GRID, radius)) {
      c.px(x, y, '#C8FCFF', 135);
    }
  }

  // 3. Muted river pebbles on the pond bed (bottom-left and upper-left)
  const pebbles = [
    [6, 25, '#2A7888'], [7, 25, '#3E92A2'], [6, 26, '#236675'], [7, 26, '#2F8292'],
    [9, 27, '#2A7888'], [10, 27, '#3E92A2'],
    [5, 7, '#2A7888'], [6, 7, '#3E92A2'], [5, 8, '#236675'],
  ];
  for (const [x, y, col] of pebbles) {
    c.px(x, y, col, 210);
  }

  // 4. Pixel-art Kohaku Koi swimming bottom-left -> center-right (sleek S-curve body + forked tail)
  // Legend:
  //   '.' transparent
  //   'o' dark outline (#102C36)
  //   'w' pearl white (#F7FBFC)
  //   's' cool white shade (#D3E6EE)
  //   'r' bright vermilion koi red-orange (#ED4720)
  //   'h' warm orange highlight (#FF7B36)
  //   'f' soft translucent fin (#E2F3F7)
  //   'e' eye (#091A22)
  const koiSprite = [
    '...............oooo....',
    '.............oowrrwo...',
    '............owwrrhwo...',
    '...........owwwrrwweo..',
    '....oo....owwwwrrwwwo..',
    '...owfo..owwrrwwwwwwwo.',
    '..owwwooowrrhrwwwwffo..',
    '...oowwwowrrwwwwsswfo..',
    '...ooowwwwrwwwwsswoo...',
    '..owwwooowwwsssswoo....',
    '...oo...ofwwoooooo.....',
    '.........ooo...........',
  ];

  const koiOriginX = 3;
  const koiOriginY = 16;

  // Draw soft offset koi shadow first
  for (let sy = 0; sy < koiSprite.length; sy++) {
    for (let sx = 0; sx < koiSprite[sy].length; sx++) {
      if (koiSprite[sy][sx] !== '.') {
        const px = koiOriginX + sx + 1;
        const py = koiOriginY + sy + 2;
        if (insideRoundedSquare(px, py, GRID, radius)) {
          c.px(px, py, '#0B3E4B', 95);
        }
      }
    }
  }

  const koiColors = {
    o: ['#102C36', 255],
    w: ['#F7FBFC', 255],
    s: ['#D3E6EE', 255],
    r: ['#ED4720', 255],
    h: ['#FF7B36', 255],
    f: ['#E2F3F7', 210],
    e: ['#091A22', 255],
  };

  for (let sy = 0; sy < koiSprite.length; sy++) {
    for (let sx = 0; sx < koiSprite[sy].length; sx++) {
      const ch = koiSprite[sy][sx];
      if (ch === '.') continue;
      const [col, alpha] = koiColors[ch];
      const px = koiOriginX + sx;
      const py = koiOriginY + sy;
      if (insideRoundedSquare(px, py, GRID, radius)) {
        c.px(px, py, col, alpha);
      }
    }
  }

  // 5. Floating notched pixel-art Lily Pad in top-right (above water/fish)
  const padCx = 22.5;
  const padCy = 9.5;
  const padR = 5.6;

  // Lily pad drop shadow
  for (let y = 3; y <= 17; y++) {
    for (let x = 15; x <= 29; x++) {
      const dx = x - (padCx + 0.8);
      const dy = y - (padCy + 1.3);
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const inNotch = angle > 2.25 && angle < 2.85;
      if (dist <= padR && !inNotch && insideRoundedSquare(x, y, GRID, radius)) {
        c.px(x, y, '#0A3E4A', 95);
      }
    }
  }

  // Lily pad body + radial veins + dark 1px outline
  for (let y = 2; y <= 16; y++) {
    for (let x = 15; x <= 29; x++) {
      const dx = x - padCx;
      const dy = y - padCy;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const inNotch = angle > 2.25 && angle < 2.85;
      if (dist <= padR && !inNotch && insideRoundedSquare(x, y, GRID, radius)) {
        if (dist >= padR - 1.0) {
          c.px(x, y, '#174018');
        } else {
          // Radial veins + highlight
          const vein = Math.abs(Math.sin(angle * 4)) < 0.14 && dist > 1.2;
          if (vein) {
            c.px(x, y, '#3C8C26');
          } else if (dx + dy < -1.2) {
            c.px(x, y, '#6CD145');
          } else {
            c.px(x, y, '#52B533');
          }
        }
      }
    }
  }

  // Small pink lotus blossom on top of the lily pad
  const lotus = [
    [22, 8, '#FF78AD'], [24, 8, '#FF78AD'],
    [21, 9, '#FF78AD'], [22, 9, '#FFAAD0'], [23, 9, '#FFF0B8'], [24, 9, '#FFAAD0'], [25, 9, '#FF78AD'],
    [22, 10, '#FF78AD'], [23, 10, '#FFAAD0'], [24, 10, '#FF78AD'],
  ];
  for (const [x, y, col] of lotus) {
    c.px(x, y, col);
  }

  // 6. Clean 1px rounded-square dark teal outer rim for crisp icon definition
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      if (!insideRoundedSquare(x, y, GRID, radius)) continue;
      const onEdge =
        !insideRoundedSquare(x - 1, y, GRID, radius) ||
        !insideRoundedSquare(x + 1, y, GRID, radius) ||
        !insideRoundedSquare(x, y - 1, GRID, radius) ||
        !insideRoundedSquare(x, y + 1, GRID, radius);
      if (onEdge) {
        c.px(x, y, '#0E5B6B', 220);
      }
    }
  }

  // Upscale 32x32 -> 512x512 nearest-neighbor
  return upscaleNearest(c, 16);
}

/**
 * 16x16 crisp pixel-art koi fish silhouette facing left (classic menu bar fish).
 * '#' = foreground pixel (white for standard tray, black for macOS Template).
 */
const TRAY_FISH_16 = [
  '................',
  '................',
  '................',
  '................',
  '.....#####......',
  '...#########..#.',
  '..###.######.##.',
  '.#############..',
  '.############...',
  '.#############..',
  '..##########.##.',
  '...#########..#.',
  '.....#####......',
  '......###.......',
  '................',
  '................',
];

function buildTrayIcon(scale, colorHex) {
  const c = createCanvas(16, 16);
  for (let y = 0; y < 16; y++) {
    const row = TRAY_FISH_16[y];
    for (let x = 0; x < 16; x++) {
      if (row[x] === '#') {
        c.px(x, y, colorHex, 255);
      }
    }
  }
  return scale === 1 ? c : upscaleNearest(c, scale);
}

const EXPECTED_FILES = [
  { name: 'icon.png', width: 512, height: 512 },
  { name: 'tray-icon.png', width: 32, height: 32 },
  { name: 'tray-iconTemplate.png', width: 16, height: 16 },
  { name: 'tray-iconTemplate@2x.png', width: 32, height: 32 },
];

function verifyIcons() {
  let ok = true;
  for (const spec of EXPECTED_FILES) {
    const filePath = path.join(ASSETS_DIR, spec.name);
    if (!fs.existsSync(filePath)) {
      console.error(`Missing icon asset: ${filePath}`);
      ok = false;
      continue;
    }
    const buf = fs.readFileSync(filePath);
    if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIGNATURE)) {
      console.error(`Invalid PNG signature: ${filePath}`);
      ok = false;
      continue;
    }
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (w !== spec.width || h !== spec.height) {
      console.error(`Unexpected dimensions for ${spec.name}: got ${w}x${h}, expected ${spec.width}x${spec.height}`);
      ok = false;
      continue;
    }
    console.log(`Verified ${spec.name} (${w}x${h}, ${buf.length} bytes)`);
  }
  if (!ok) {
    process.exit(1);
  }
}

function generateAll() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const outputs = [
    { name: 'icon.png', img: buildAppIcon() },
    { name: 'tray-icon.png', img: buildTrayIcon(2, '#FFFFFF') },
    { name: 'tray-iconTemplate.png', img: buildTrayIcon(1, '#000000') },
    { name: 'tray-iconTemplate@2x.png', img: buildTrayIcon(2, '#000000') },
  ];

  for (const { name, img } of outputs) {
    const png = encodePNG(img.width, img.height, img.buf);
    const outPath = path.join(ASSETS_DIR, name);
    fs.writeFileSync(outPath, png);
    console.log(`Generated ${path.relative(process.cwd(), outPath)} (${img.width}x${img.height}, ${png.length} bytes)`);
  }
}

if (process.argv.includes('--verify')) {
  verifyIcons();
} else {
  generateAll();
}
