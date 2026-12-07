'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..');
const platform = require(path.join(ROOT, 'src', 'main', 'platform.js'));

function collectJsFiles(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectJsFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results.sort();
}

async function importRendererModule(relPath) {
  const fullPath = path.join(ROOT, 'src', 'renderer', relPath);
  return import(pathToFileURL(fullPath).href);
}

// ============================================================================
// 1. Icon Asset Integrity & Full Codebase Syntax Checks
// ============================================================================

test('generated icon assets exist with valid PNG signatures and dimensions', () => {
  const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const expected = [
    ['icon.png', 512, 512],
    ['tray-icon.png', 32, 32],
    ['tray-iconTemplate.png', 16, 16],
    ['tray-iconTemplate@2x.png', 32, 32],
  ];

  for (const [name, expW, expH] of expected) {
    const p = path.join(ROOT, 'assets', name);
    assert.ok(fs.existsSync(p), `Missing asset: ${name}`);
    const buf = fs.readFileSync(p);
    assert.ok(buf.length >= 33, `${name} too small`);
    assert.ok(buf.subarray(0, 8).equals(PNG_SIG), `${name} invalid PNG signature`);
    assert.equal(buf.readUInt32BE(16), expW, `${name} width mismatch`);
    assert.equal(buf.readUInt32BE(20), expH, `${name} height mismatch`);
  }
});

test('all main, script, and renderer JS modules pass node --check syntax validation', () => {
  const files = [
    ...collectJsFiles(path.join(ROOT, 'src', 'main')),
    ...collectJsFiles(path.join(ROOT, 'scripts')),
    ...collectJsFiles(path.join(ROOT, 'src', 'renderer')),
  ];

  assert.ok(files.length >= 10, `Expected at least 10 JS files, found ${files.length}`);

  for (const file of files) {
    assert.doesNotThrow(
      () => execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' }),
      `Syntax check failed for ${path.relative(ROOT, file)}`
    );
  }
});

// ============================================================================
// 2. Cross-Platform Shell Helpers (src/main/platform.js)
// ============================================================================

test('parseCliArgs parses defaults and all supported flags', () => {
  const defaults = platform.parseCliArgs(['electron', '.']);
  assert.equal(defaults.windowed, false);
  assert.equal(defaults.mode, 'wallpaper');
  assert.equal(defaults.audioSource, 'system');
  assert.equal(defaults.danceFormation, 'auto');
  assert.equal(defaults.screenshotPath, null);

  const custom = platform.parseCliArgs([
    'electron',
    '.',
    '--windowed',
    '--mode=frenzy',
    '--audio=demo',
    '--formation=concentricOrbit',
    '--screenshot=/tmp/koi-test.png',
    '--screenshot-delay=750',
  ]);
  assert.equal(custom.windowed, true);
  assert.equal(custom.mode, 'frenzy');
  assert.equal(custom.audioSource, 'demo');
  assert.equal(custom.danceFormation, 'concentricOrbit');
  assert.equal(custom.screenshotPath, path.resolve('/tmp/koi-test.png'));
  assert.equal(custom.screenshotDelayMs, 750);

  const windowedMode = platform.parseCliArgs(['electron', '.', '--mode=windowed', '--audio=invalid']);
  assert.equal(windowedMode.windowed, true);
  assert.equal(windowedMode.mode, 'windowed');
  assert.equal(windowedMode.audioSource, 'system');
});

test('getWindowOptions returns valid BrowserWindow configs for each mode and platform', () => {
  const bounds = { x: 0, y: 0, width: 1920, height: 1080 };
  const common = {
    displayBounds: bounds,
    preloadPath: '/tmp/preload.js',
    iconPath: '/tmp/icon.png',
  };

  const winOpts = platform.getWindowOptions({ ...common, platform: 'win32', mode: 'windowed', windowed: true });
  assert.equal(winOpts.width, 1280);
  assert.equal(winOpts.height, 720);
  assert.equal(winOpts.frame, true);
  assert.equal(winOpts.skipTaskbar, false);
  assert.equal(winOpts.webPreferences.contextIsolation, true);
  assert.equal(winOpts.webPreferences.nodeIntegration, false);
  assert.equal(winOpts.webPreferences.backgroundThrottling, false);

  const macWall = platform.getWindowOptions({ ...common, platform: 'darwin', mode: 'wallpaper', windowed: false });
  assert.equal(macWall.type, 'desktop');
  assert.equal(macWall.frame, false);
  assert.equal(macWall.skipTaskbar, true);
  assert.equal(macWall.hasShadow, false);
  assert.equal(macWall.width, 1920);
  assert.equal(macWall.height, 1080);

  const winWall = platform.getWindowOptions({ ...common, platform: 'win32', mode: 'wallpaper', windowed: false });
  assert.equal(winWall.frame, false);
  assert.equal(winWall.skipTaskbar, true);
  assert.equal(winWall.focusable, false);

  const frenzyOpts = platform.getWindowOptions({ ...common, platform: 'darwin', mode: 'frenzy', windowed: false });
  assert.equal(frenzyOpts.frame, false);
  assert.equal(frenzyOpts.focusable, true);
  assert.equal(frenzyOpts.alwaysOnTop, true);
});

test('needsWindowRecreate handles windowed, Windows, and macOS transitions properly', () => {
  assert.equal(platform.needsWindowRecreate('darwin', 'wallpaper', 'frenzy', true), false);
  assert.equal(platform.needsWindowRecreate('win32', 'wallpaper', 'frenzy', false), false);
  assert.equal(platform.needsWindowRecreate('darwin', 'wallpaper', 'frenzy', false), true);
  assert.equal(platform.needsWindowRecreate('darwin', 'frenzy', 'wallpaper', false), true);
  assert.equal(platform.needsWindowRecreate('darwin', 'wallpaper', 'wallpaper', false), false);
});

test('toPhysicalBounds scales Windows HiDPI coordinates and encodePowerShellCommand encodes UTF-16LE', () => {
  assert.deepEqual(
    platform.toPhysicalBounds({ x: 0, y: 0, width: 1920, height: 1080 }, 1.5),
    { x: 0, y: 0, width: 2880, height: 1620 }
  );
  assert.deepEqual(
    platform.toPhysicalBounds({ x: 100, y: 50, width: 1280, height: 720 }, 2),
    { x: 200, y: 100, width: 2560, height: 1440 }
  );
  assert.deepEqual(
    platform.toPhysicalBounds({ x: 0, y: 0, width: 1280, height: 720 }, 0),
    { x: 0, y: 0, width: 1280, height: 720 }
  );

  const script = 'Write-Output "ATTACHED"';
  const encoded = platform.encodePowerShellCommand(script);
  assert.equal(Buffer.from(encoded, 'base64').toString('utf16le'), script);
});

// ============================================================================
// 3. Pond Engine Unit Tests (fish.js, dance.js)
// ============================================================================

test('Fish & createPondPopulation produce all 8 species and update cleanly', async () => {
  const { SPECIES, Fish, createPondPopulation } = await importRendererModule('engine/fish.js');

  const expectedSpecies = [
    'kohaku',
    'sanke',
    'blackGold',
    'yamabuki',
    'benigoi',
    'asagi',
    'shiro',
    'pufferfish',
  ];
  for (const key of expectedSpecies) {
    assert.ok(SPECIES[key], `Missing species: ${key}`);
  }
  assert.equal(SPECIES.pufferfish.isPuffer, true);

  const pop = createPondPopulation(320, 180, 16);
  assert.equal(pop.length, 16);
  assert.equal(pop.filter((f) => f.isPuffer).length, 1);

  const f0 = pop[0];
  const prevX = f0.x;
  const prevY = f0.y;
  for (let i = 0; i < 20; i++) {
    f0.updateAmbient(1 / 60, 320, 180, pop, i / 60);
  }
  assert.ok(Number.isFinite(f0.x) && Number.isFinite(f0.y));
  assert.notEqual(Math.hypot(f0.x - prevX, f0.y - prevY), 0);

  const small = new Fish({ id: 99, species: 'kohaku', x: 50, y: 50, angle: 0, size: 0.6 });
  const big = new Fish({ id: 100, species: 'benigoi', x: 100, y: 50, angle: 0, size: 1.4 });
  assert.ok(big.getHitRadius() > small.getHitRadius());

  small.steerToward(200, 120, 1 / 60, 60, 4.5, 0.5);
  assert.ok(Number.isFinite(small.x) && Number.isFinite(small.y));
});

test('Fish flee from a nearby cursor and calm back down afterwards', async () => {
  const { Fish } = await importRendererModule('engine/fish.js');

  // Pointer just behind the tail: the fish should bolt straight away from it.
  const fish = new Fish({ id: 7, species: 'kohaku', x: 100, y: 100, angle: 0, size: 1.0 });
  const pointer = { x: 92, y: 100, active: true };
  const startDist = Math.hypot(fish.x - pointer.x, fish.y - pointer.y);
  for (let i = 0; i < 40; i++) {
    fish.updateAmbient(1 / 60, 320, 180, [fish], i / 60, pointer);
  }
  const endDist = Math.hypot(fish.x - pointer.x, fish.y - pointer.y);
  assert.ok(endDist > startDist + 8, `Expected fish to escape, ${startDist} -> ${endDist}`);
  assert.ok(fish.speed > fish._baseSpeed * 1.6, `Expected a flee speed burst, got ${fish.speed}`);

  // Pointer right in front of the nose: the fish must start turning away.
  const fish2 = new Fish({ id: 8, species: 'sanke', x: 100, y: 100, angle: 0, size: 1.0 });
  const ahead = { x: 120, y: 100, active: true };
  for (let i = 0; i < 8; i++) {
    fish2.updateAmbient(1 / 60, 320, 180, [fish2], i / 60, ahead);
  }
  assert.ok(Math.cos(fish2.angle) < 0.9, `Expected fish to start turning away, got angle ${fish2.angle}`);

  // Cursor gone: panic decays and speed settles back to normal cruising
  for (let i = 0; i < 400; i++) {
    fish.updateAmbient(1 / 60, 320, 180, [fish], i / 60, null);
  }
  assert.equal(fish._fear, 0);
  assert.ok(fish.speed < fish._baseSpeed * 1.5);
});

test('DanceChoreographer supports all 5 formations, beat ripples, and smooth blend/relax', async () => {
  const { createPondPopulation } = await importRendererModule('engine/fish.js');
  const { FORMATIONS, DanceChoreographer } = await importRendererModule('engine/dance.js');

  assert.deepEqual(FORMATIONS, [
    'carousel',
    'twinCircles',
    'radialStar',
    'huddleBurst',
    'concentricOrbit',
  ]);

  const pop = createPondPopulation(320, 180, 16);
  const dance = new DanceChoreographer();
  const ripples = [];
  const mockWater = {
    addRipple: (x, y, opts) => ripples.push({ x, y, opts }),
  };

  assert.equal(dance.isDancing(), false);
  assert.equal(dance.getBlend(), 0);

  // Test every formation under active beat + beatDrop
  for (const formation of FORMATIONS) {
    dance.setFormation(formation);
    assert.equal(dance.getCurrentFormation(), formation);

    for (let i = 0; i < 25; i++) {
      dance.update(
        1 / 30,
        pop,
        {
          active: true,
          energy: 0.85,
          bass: 0.9,
          mid: 0.7,
          treble: 0.65,
          beat: i % 8 === 0,
          beatDrop: i === 16,
          buildup: i < 16 ? i / 16 : 0,
          bpmPhase: (i % 8) / 8,
        },
        320,
        180,
        mockWater
      );
    }
  }

  assert.equal(dance.isDancing(), true);
  assert.ok(dance.getBlend() > 0.7);
  assert.ok(ripples.length > 0, 'Expected beat/drop ripples to be spawned');
  assert.ok(
    ripples.some((r) => r.opts && r.opts.dotted),
    'Expected at least one dotted pixel shockwave ripple'
  );

  // Relax back to ambient when audio stops
  dance.setFormation('auto');
  for (let i = 0; i < 300; i++) {
    dance.update(1 / 30, pop, { active: false, energy: 0 }, 320, 180, mockWater);
  }
  assert.equal(dance.isDancing(), false);
  assert.equal(dance.getBlend(), 0);
});

test('DanceChoreographer picks formations from the music tone in auto mode', async () => {
  const { createPondPopulation } = await importRendererModule('engine/fish.js');
  const { DanceChoreographer } = await importRendererModule('engine/dance.js');

  const pop = createPondPopulation(320, 180, 16);
  const dance = new DanceChoreographer();
  const run = (audio, seconds) => {
    const dt = 1 / 30;
    const steps = Math.round(seconds / dt);
    for (let i = 0; i < steps; i++) {
      dance.update(dt, pop, { active: true, beat: false, beatDrop: false, buildup: 0, ...audio }, 320, 180, null);
    }
  };

  // Bass-heavy passage -> concentric orbit rings
  run({ energy: 0.5, bass: 0.95, mid: 0.2, treble: 0.05 }, 8);
  assert.equal(dance.getCurrentFormation(), 'concentricOrbit');

  // Bright treble passage -> radial star pinwheel
  run({ energy: 0.5, bass: 0.05, mid: 0.2, treble: 0.95 }, 8);
  assert.equal(dance.getCurrentFormation(), 'radialStar');

  // Calm, quiet passage -> gentle twin circles
  run({ energy: 0.05, bass: 0.05, mid: 0.05, treble: 0.05 }, 8);
  assert.equal(dance.getCurrentFormation(), 'twinCircles');
});

// ============================================================================
// 4. Audio Analyzer & Soundboard Unit Tests (audio/)
// ============================================================================

test('AudioAnalyzer demo beat mode emits beats, beatDrops, and cleanly turns off', async () => {
  const { AudioAnalyzer } = await importRendererModule('audio/analyzer.js');
  const analyzer = new AudioAnalyzer();

  await analyzer.setSource('demo');
  assert.equal(analyzer.getSource(), 'demo');

  let beatCount = 0;
  let dropCount = 0;
  let maxEnergy = 0;

  // Simulate ~16 seconds (full 8-bar 124 BPM cycle is ~15.48s)
  for (let i = 0; i < 16 * 60; i++) {
    const out = analyzer.update(1 / 60);
    assert.equal(out.active, true);
    assert.equal(out.source, 'demo');
    assert.ok(out.energy >= 0 && out.energy <= 1.5);
    if (out.energy > maxEnergy) maxEnergy = out.energy;
    if (out.beat) beatCount++;
    if (out.beatDrop) dropCount++;
  }

  assert.ok(beatCount >= 20, `Expected >=20 beats in 16s at 124 BPM, got ${beatCount}`);
  assert.ok(dropCount >= 1, `Expected >=1 beatDrop in 8-bar cycle, got ${dropCount}`);
  assert.ok(maxEnergy > 0.4, `Expected strong demo energy, got ${maxEnergy}`);

  await analyzer.setSource('off');
  const offState = analyzer.update(1 / 60);
  assert.equal(offState.active, false);
  assert.equal(offState.source, 'off');
});

test('Soundboard splits spectrum bands and maps unique pad hotkeys', async () => {
  const { PAD_KEYS, MAX_PADS, splitBands } = await importRendererModule('audio/soundboard.js');

  assert.equal(PAD_KEYS.length, MAX_PADS);
  assert.equal(PAD_KEYS.length, 12);
  assert.equal(new Set(PAD_KEYS).size, PAD_KEYS.length, 'Pad hotkeys must be unique');

  // Spectrum with strong bass, some mids, no treble
  const freq = new Uint8Array(100);
  for (let i = 0; i < 5; i++) freq[i] = 255;
  for (let i = 10; i < 30; i++) freq[i] = 128;

  const bands = splitBands(freq);
  assert.ok(bands.bass > 0.5, `Expected strong bass, got ${bands.bass}`);
  assert.ok(bands.bass > bands.mid && bands.bass > bands.treble);
  assert.ok(bands.mid > 0.04, `Expected some mids, got ${bands.mid}`);
  assert.equal(bands.treble, 0);

  assert.deepEqual(splitBands(new Uint8Array(0)), { bass: 0, mid: 0, treble: 0 });
  assert.deepEqual(splitBands(null), { bass: 0, mid: 0, treble: 0 });
});

// ============================================================================
// 5. Feeding Frenzy Minigame Unit Tests (game/frenzy.js)
// ============================================================================

test('FeedingFrenzyGame transitions title -> playing -> eating/levelup -> damage -> gameover', async () => {
  const { Fish } = await importRendererModule('engine/fish.js');
  const { FeedingFrenzyGame } = await importRendererModule('game/frenzy.js');

  const sfx = [];
  const mockAudio = {
    unlock: () => sfx.push('unlock'),
    startMusic: () => sfx.push('startMusic'),
    stopMusic: () => sfx.push('stopMusic'),
    playStart: () => sfx.push('start'),
    playChomp: () => sfx.push('chomp'),
    playLevelUp: () => sfx.push('levelUp'),
    playHurt: () => sfx.push('hurt'),
    playGameOver: () => sfx.push('gameOver'),
  };

  let persistedBest = 0;
  let quitCalled = false;
  const game = new FeedingFrenzyGame({
    width: 320,
    height: 180,
    audio: mockAudio,
    bestScore: 50,
    onHighScore: (s) => {
      persistedBest = s;
    },
    onQuit: () => {
      quitCalled = true;
    },
  });

  // 1. Starts on title screen
  assert.equal(game.state, 'title');
  assert.ok(game.fish.length > 0);

  // 2. Click starts active gameplay
  assert.equal(game.handleClick(160, 90), true);
  assert.equal(game.state, 'playing');
  assert.equal(game.lives, 3);
  assert.equal(game.level, 1);
  assert.equal(game.score, 0);
  assert.ok(game.player && game.player.species === 'kohaku');

  // 3. Eating a smaller fish increases score, XP, popups, and plays chomp SFX
  const prey = new Fish({
    id: 9001,
    species: 'shiro',
    x: game.player.x,
    y: game.player.y,
    angle: 0,
    size: 0.4,
  });
  game.fish = [prey];
  game.update(1 / 60, null);
  assert.ok(game.score > 0, 'Eating smaller fish should award score');
  assert.ok(game.xp > 0, 'Eating smaller fish should award XP');
  assert.ok(sfx.includes('chomp'), 'Expected chomp SFX on eat');

  // 4. Leveling up grows player, increments level & lives, updates high score
  const initialTargetSize = game.targetPlayerSize;
  const livesBefore = game.lives;
  game.triggerLevelUp(null);
  assert.equal(game.level, 2);
  assert.ok(game.targetPlayerSize > initialTargetSize);
  assert.equal(game.lives, livesBefore + 1);
  assert.ok(game.bestScore > 50);
  assert.equal(persistedBest, game.bestScore);
  assert.ok(sfx.includes('levelUp'));

  // 5. Colliding with a bigger predator after invulnerability expires costs 1 life
  game.invulnTimer = 0;
  const livesBeforeHit = game.lives;
  const predator = new Fish({
    id: 9002,
    species: 'benigoi',
    x: game.player.x,
    y: game.player.y,
    angle: 0,
    size: game.player.size * 1.5,
  });
  game.fish = [predator];
  game.update(1 / 60, null);
  assert.equal(game.lives, livesBeforeHit - 1);
  assert.ok(game.invulnTimer > 0, 'Should grant brief invulnerability after hit');
  assert.ok(sfx.includes('hurt'));

  // 6. Losing final life enters gameover; Space restarts; Escape calls onQuit
  game.lives = 1;
  game.invulnTimer = 0;
  const puffer = new Fish({
    id: 9003,
    species: 'pufferfish',
    x: game.player.x,
    y: game.player.y,
    angle: 0,
    size: 0.8,
  });
  game.fish = [puffer];
  game.update(1 / 60, null);
  assert.equal(game.state, 'gameover');
  assert.equal(game.lives, 0);
  assert.ok(sfx.includes('gameOver'));

  game.gameoverLockTimer = 0;
  assert.equal(game.handleKeyDown('Space'), true);
  assert.equal(game.state, 'playing');

  assert.equal(game.handleKeyDown('Escape'), true);
  assert.equal(quitCalled, true);
});
