/**
 * Fish Gemini — Renderer Entry Point
 * Integrates the pixel-art koi pond engine, music-reactive dance choreographer,
 * real-time audio analyzer, procedural 8-bit chiptune engine, Feeding Frenzy
 * arcade minigame, and Electron desktop shell IPC.
 */

import { PondWater } from './engine/water.js';
import { createPondPopulation } from './engine/fish.js';
import { FORMATIONS, DanceChoreographer } from './engine/dance.js';
import { AudioAnalyzer } from './audio/analyzer.js';
import { ChiptuneAudio } from './audio/chiptune.js';
import { FeedingFrenzyGame } from './game/frenzy.js';

const STORAGE_HIGHSCORE_KEY = 'fishGemini.highScore';
const STORAGE_MUTED_KEY = 'fishGemini.musicMuted';

const canvas = document.getElementById('pond');
const ctx = canvas.getContext('2d', { alpha: false });

function computeVirtualSize() {
  return {
    width: Math.max(240, Math.round(window.innerWidth / 4)),
    height: Math.max(135, Math.round(window.innerHeight / 4)),
  };
}

let { width: vw, height: vh } = computeVirtualSize();
canvas.width = vw;
canvas.height = vh;
ctx.imageSmoothingEnabled = false;

// Core subsystems
const water = new PondWater(vw, vh);
const pondFish = createPondPopulation(vw, vh, 16);
const choreographer = new DanceChoreographer();
const analyzer = new AudioAnalyzer();
const chiptune = new ChiptuneAudio();

// App state
let mode = 'wallpaper'; // 'wallpaper' | 'windowed' | 'frenzy'
let returnPondMode = 'wallpaper';
let highScore = loadLocalHighScore();
let musicMuted = loadLocalMuted();
let elapsedTime = 0;
let lastFrameTime = performance.now();
let frameCount = 0;
let smoothFps = 60;
let lastAudioState = {
  active: false,
  energy: 0,
  bass: 0,
  mid: 0,
  treble: 0,
  beat: false,
  beatDrop: false,
  buildup: 0,
  bpmPhase: 0,
  source: 'off',
};

chiptune.setMuted(musicMuted);

const frenzyGame = new FeedingFrenzyGame({
  width: vw,
  height: vh,
  audio: chiptune,
  bestScore: highScore,
  onHighScore: (newBest) => {
    persistHighScore(newBest);
  },
  onQuit: () => {
    setMode(returnPondMode, true);
  },
});

// ==================== Persistence Helpers ====================

function loadLocalHighScore() {
  try {
    const raw = window.localStorage.getItem(STORAGE_HIGHSCORE_KEY);
    const num = Number(raw);
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : 0;
  } catch (_) {
    return 0;
  }
}

function loadLocalMuted() {
  try {
    return window.localStorage.getItem(STORAGE_MUTED_KEY) === 'true';
  } catch (_) {
    return false;
  }
}

function persistHighScore(score) {
  const clean = Math.max(highScore, Math.floor(Number(score) || 0));
  highScore = clean;
  frenzyGame.setBestScore(clean);
  try {
    window.localStorage.setItem(STORAGE_HIGHSCORE_KEY, String(clean));
  } catch (_) {
    // Ignore storage restriction
  }
  if (window.koiAPI && typeof window.koiAPI.saveHighScore === 'function') {
    Promise.resolve(window.koiAPI.saveHighScore(clean)).catch(() => {});
  }
}

function persistMusicMuted(muted, notifyShell = true) {
  musicMuted = Boolean(muted);
  chiptune.setMuted(musicMuted);
  try {
    window.localStorage.setItem(STORAGE_MUTED_KEY, String(musicMuted));
  } catch (_) {
    // Ignore
  }
  if (notifyShell && window.koiAPI && typeof window.koiAPI.setMusicMuted === 'function') {
    Promise.resolve(window.koiAPI.setMusicMuted(musicMuted)).catch(() => {});
  }
}

// ==================== Mode, Audio & Formation Control ====================

function syncCursorClass() {
  const hideCursor = mode === 'frenzy' && frenzyGame.state === 'playing';
  document.body.classList.toggle('mode-frenzy', hideCursor);
}

function setMode(nextMode, notifyShell = true) {
  const normalized =
    nextMode === 'frenzy' || nextMode === 'windowed' || nextMode === 'wallpaper'
      ? nextMode
      : 'wallpaper';

  const prevMode = mode;
  if (normalized === 'wallpaper' || normalized === 'windowed') {
    returnPondMode = normalized;
  }

  mode = normalized;

  if (mode === 'frenzy') {
    if (prevMode !== 'frenzy') {
      frenzyGame.setBestScore(highScore);
      frenzyGame.enterTitle();
    }
  } else {
    chiptune.stopMusic();
  }

  syncCursorClass();

  if (notifyShell && window.koiAPI && typeof window.koiAPI.setMode === 'function') {
    Promise.resolve(window.koiAPI.setMode(mode)).catch(() => {});
  }
}

async function setAudioSource(source, notifyShell = true) {
  const actual = await analyzer.setSource(source);
  if (notifyShell && window.koiAPI && typeof window.koiAPI.setAudioSource === 'function') {
    Promise.resolve(window.koiAPI.setAudioSource(source)).catch(() => {});
  }
  return actual;
}

function setFormation(formation) {
  choreographer.setFormation(formation || 'auto');
  return choreographer.getCurrentFormation();
}

function toggleMusic(notifyShell = true) {
  chiptune.unlock();
  const nextMuted = chiptune.toggleMute();
  persistMusicMuted(nextMuted, notifyShell);
  return nextMuted;
}

// ==================== Resize & Input Handling ====================

function handleResize() {
  const next = computeVirtualSize();
  if (next.width === vw && next.height === vh) return;

  vw = next.width;
  vh = next.height;
  canvas.width = vw;
  canvas.height = vh;
  ctx.imageSmoothingEnabled = false;

  water.resize(vw, vh);
  frenzyGame.resize(vw, vh);

  for (const fish of pondFish) {
    fish.x = Math.max(12, Math.min(vw - 12, fish.x));
    fish.y = Math.max(12, Math.min(vh - 12, fish.y));
  }
}

function clientToVirtual(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const w = rect.width || window.innerWidth || 1;
  const h = rect.height || window.innerHeight || 1;
  return {
    x: ((clientX - rect.left) / w) * vw,
    y: ((clientY - rect.top) / h) * vh,
  };
}

window.addEventListener('resize', handleResize);

window.addEventListener('mousemove', (e) => {
  const pos = clientToVirtual(e.clientX, e.clientY);
  frenzyGame.setPointer(pos.x, pos.y);
});

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  chiptune.unlock();
  const pos = clientToVirtual(e.clientX, e.clientY);

  if (mode === 'frenzy') {
    frenzyGame.handleClick(pos.x, pos.y);
    syncCursorClass();
    return;
  }

  // Delightful interactive pond ripple on click in windowed/pond mode
  water.addRipple(pos.x, pos.y, {
    maxRadius: 24,
    color: 'rgba(232, 255, 255, 0.85)',
    dotted: false,
    speed: 42,
    thickness: 1,
  });

  // Gently startle nearby ambient fish away from the tap
  if (!choreographer.isDancing()) {
    for (const fish of pondFish) {
      const dx = fish.x - pos.x;
      const dy = fish.y - pos.y;
      const d = Math.hypot(dx, dy);
      if (d > 1 && d < 36) {
        fish.angle = Math.atan2(dy, dx);
      }
    }
  }
});

window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  chiptune.unlock();

  // ESC: Exit Feeding Frenzy -> wallpaper / windowed pond
  if (e.code === 'Escape') {
    if (mode === 'frenzy') {
      e.preventDefault();
      frenzyGame.handleKeyDown(e.code);
      syncCursorClass();
    }
    return;
  }

  // M: Toggle arcade music on/off
  if (e.code === 'KeyM') {
    e.preventDefault();
    toggleMusic(true);
    return;
  }

  // F: Launch Feeding Frenzy arcade mode
  if (e.code === 'KeyF') {
    if (mode !== 'frenzy') {
      e.preventDefault();
      setMode('frenzy', true);
    }
    return;
  }

  // D: Toggle Demo Beat dance mode
  if (e.code === 'KeyD') {
    if (mode !== 'frenzy') {
      e.preventDefault();
      const nextSource = analyzer.getSource() === 'demo' ? 'off' : 'demo';
      setAudioSource(nextSource, true);
    }
    return;
  }

  // 1-5: Preview dance formations (0 resets to auto cycle)
  if (mode !== 'frenzy') {
    if (e.code === 'Digit0') {
      e.preventDefault();
      setFormation('auto');
      return;
    }
    const digitMatch = /^Digit([1-5])$/.exec(e.code);
    if (digitMatch) {
      e.preventDefault();
      const idx = Number(digitMatch[1]) - 1;
      const targetFormation = FORMATIONS[idx];
      if (targetFormation) {
        setFormation(targetFormation);
        // Ensure music/demo beat is active so previewing a formation dances immediately
        if (analyzer.getSource() === 'off') {
          setAudioSource('demo', true);
        }
      }
      return;
    }
  }

  // Feeding Frenzy keys (Space / Enter to start or retry)
  if (mode === 'frenzy') {
    if (frenzyGame.handleKeyDown(e.code)) {
      e.preventDefault();
      syncCursorClass();
    }
  }
});

// ==================== Simulation & Render Step ====================

function tick(dt) {
  elapsedTime += dt;
  frameCount += 1;

  if (mode === 'frenzy') {
    water.update(dt, 0.14);
    frenzyGame.update(dt, water);
    syncCursorClass();

    const shake = frenzyGame.getShakeOffset();
    ctx.save();
    if (shake.x !== 0 || shake.y !== 0) {
      ctx.translate(shake.x, shake.y);
    }
    water.drawBackground(ctx);
    water.drawRipples(ctx);
    frenzyGame.draw(ctx);
    ctx.restore();
    return;
  }

  // Wallpaper / Windowed Pond + Music-Reactive Dancing Fish Mode
  lastAudioState = analyzer.update(dt);
  water.update(dt, lastAudioState.energy);

  choreographer.update(dt, pondFish, lastAudioState, vw, vh, water);
  if (choreographer.getBlend() < 0.002) {
    for (const fish of pondFish) {
      fish.updateAmbient(dt, vw, vh, pondFish, elapsedTime);
    }
  }

  water.drawBackground(ctx);
  water.drawRipples(ctx);

  for (const fish of pondFish) {
    fish.drawShadow(ctx);
  }
  for (const fish of pondFish) {
    fish.draw(ctx);
  }

  // Lily pads float ABOVE the fish layer in wallpaper/pond mode
  water.drawLilyPads(ctx);
}

function loop(now) {
  const rawDt = (now - lastFrameTime) / 1000;
  lastFrameTime = now;
  const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

  if (rawDt > 0) {
    const instFps = 1 / rawDt;
    smoothFps = smoothFps * 0.92 + Math.min(144, instFps) * 0.08;
  }

  ctx.imageSmoothingEnabled = false;
  tick(dt);
  window.requestAnimationFrame(loop);
}

// ==================== Electron IPC & Bootstrap ====================

async function bootstrap() {
  // Optional query params when opened directly in a browser
  const params = new URLSearchParams(window.location.search);
  const queryMode = params.get('mode');
  const queryAudio = params.get('audio');
  const queryFormation = params.get('formation');

  if (window.koiAPI && typeof window.koiAPI.getState === 'function') {
    try {
      const shellState = await window.koiAPI.getState();
      if (shellState) {
        if (Number.isFinite(shellState.highScore) && shellState.highScore > highScore) {
          highScore = Math.floor(shellState.highScore);
          frenzyGame.setBestScore(highScore);
        }
        if (typeof shellState.musicMuted === 'boolean') {
          persistMusicMuted(shellState.musicMuted, false);
        }
        if (shellState.windowed) {
          returnPondMode = 'windowed';
        }
        if (shellState.danceFormation) {
          setFormation(shellState.danceFormation);
        }
        if (shellState.mode) {
          setMode(shellState.mode, false);
        }
        if (shellState.audioSource) {
          await setAudioSource(shellState.audioSource, false);
        }
      }
    } catch (err) {
      console.warn('[Fish Gemini] Failed to load shell state:', err);
    }

    if (typeof window.koiAPI.onCommand === 'function') {
      window.koiAPI.onCommand((cmd) => {
        if (!cmd || !cmd.type) return;
        if (cmd.type === 'mode') {
          setMode(cmd.value, false);
        } else if (cmd.type === 'audioSource') {
          setAudioSource(cmd.value, false);
        } else if (cmd.type === 'toggleMusic') {
          if (typeof cmd.value === 'boolean') {
            persistMusicMuted(cmd.value, false);
          } else {
            toggleMusic(true);
          }
        } else if (cmd.type === 'danceFormation') {
          setFormation(cmd.value);
        }
      });
    }
  } else {
    // Standalone browser defaults / query overrides
    if (queryFormation) setFormation(queryFormation);
    if (queryMode) setMode(queryMode, false);
    if (queryAudio) await setAudioSource(queryAudio, false);
  }

  lastFrameTime = performance.now();
  window.requestAnimationFrame(loop);
}

// ==================== Automated Verification Debug Hook ====================

window.__koiDebug = {
  setMode(nextMode) {
    setMode(nextMode, false);
    return mode;
  },
  async setAudioSource(source) {
    return setAudioSource(source, false);
  },
  setFormation(formation) {
    return setFormation(formation);
  },
  startFrenzyGame() {
    if (mode !== 'frenzy') {
      setMode('frenzy', false);
    }
    frenzyGame.start();
    syncCursorClass();
    return frenzyGame.getState();
  },
  enterFrenzyTitle() {
    if (mode !== 'frenzy') {
      setMode('frenzy', false);
    }
    frenzyGame.enterTitle();
    syncCursorClass();
    return frenzyGame.getState();
  },
  triggerLevelUp() {
    if (mode !== 'frenzy') {
      setMode('frenzy', false);
    }
    frenzyGame.triggerLevelUp(water);
    syncCursorClass();
    return frenzyGame.getState();
  },
  triggerGameOver() {
    if (mode !== 'frenzy') {
      setMode('frenzy', false);
    }
    frenzyGame.triggerGameOver();
    syncCursorClass();
    return frenzyGame.getState();
  },
  setPointer(vx, vy) {
    frenzyGame.setPointer(vx, vy);
  },
  stepFrames(count = 1, dt = 1 / 60) {
    const n = Math.max(1, Math.min(600, Math.round(count)));
    for (let i = 0; i < n; i++) {
      tick(dt);
    }
    return this.getMetrics();
  },
  getMetrics() {
    return {
      mode,
      returnPondMode,
      audioSource: analyzer.getSource(),
      requestedAudioSource: analyzer.getRequestedSource(),
      formation: choreographer.getCurrentFormation(),
      formations: [...FORMATIONS],
      isDancing: choreographer.isDancing(),
      danceBlend: Number(choreographer.getBlend().toFixed(3)),
      musicMuted: chiptune.isMuted(),
      highScore,
      virtualWidth: vw,
      virtualHeight: vh,
      pondFishCount: pondFish.length,
      fps: Math.round(smoothFps),
      frameCount,
      lastAudio: {
        active: lastAudioState.active,
        energy: Number(lastAudioState.energy.toFixed(3)),
        bass: Number(lastAudioState.bass.toFixed(3)),
        mid: Number(lastAudioState.mid.toFixed(3)),
        treble: Number(lastAudioState.treble.toFixed(3)),
        buildup: Number(lastAudioState.buildup.toFixed(3)),
        source: lastAudioState.source,
      },
      frenzy: frenzyGame.getState(),
    };
  },
};

bootstrap();
