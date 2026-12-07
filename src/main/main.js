'use strict';

const fs = require('fs');
const path = require('path');
const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  nativeImage,
  ipcMain,
  screen,
  session,
  desktopCapturer,
  dialog,
} = require('electron');

const {
  VALID_MODES,
  VALID_AUDIO,
  VALID_FORMATIONS,
  parseCliArgs,
  needsWindowRecreate,
  getWindowOptions,
  applyPlatformWindowBehavior,
  detachWindowsWorkerW,
} = require('./platform');

const cli = parseCliArgs(process.argv);

// Ensure only one instance runs at a time (unless explicitly overridden for testing)
if (!cli.allowMulti && !cli.screenshotPath) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
  }
}

// Allow Web Audio playback without requiring prior click gesture in wallpaper/demo modes
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

function resolveAssetsDir() {
  if (app.isPackaged && process.resourcesPath) {
    const unpacked = path.join(process.resourcesPath, 'app.asar.unpacked', 'assets');
    if (fs.existsSync(unpacked)) {
      return unpacked;
    }
  }
  return path.resolve(__dirname, '..', '..', 'assets');
}

const ASSETS_DIR = resolveAssetsDir();
const RENDERER_INDEX = path.resolve(__dirname, '..', 'renderer', 'index.html');
const PRELOAD_PATH = path.resolve(__dirname, 'preload.js');

const state = {
  mode: cli.mode,
  lastPondMode: cli.windowed || cli.mode === 'windowed' ? 'windowed' : 'wallpaper',
  audioSource: cli.audioSource,
  danceFormation: cli.danceFormation,
  musicMuted: false,
  highScore: 0,
  windowed: cli.windowed,
  workerWAttached: false,
};

let mainWindow = null;
let tray = null;
let isQuitting = false;
let quitCleanupInProgress = false;
let isSwitchingWindow = false;
let cursorPollTimer = null;

// In live-wallpaper mode the window sits behind the desktop icon layer, which
// swallows mouse-move events. Poll the OS cursor position and forward it to the
// renderer so the koi can still flee from the pointer.
function startCursorPolling() {
  if (cursorPollTimer || process.platform !== 'win32') return;
  cursorPollTimer = setInterval(() => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (state.mode !== 'wallpaper') return;
    try {
      const pt = screen.getCursorScreenPoint();
      const bounds = getPrimaryDisplayBounds();
      mainWindow.webContents.send('koi:pointer', { x: pt.x - bounds.x, y: pt.y - bounds.y });
    } catch {
      // Display may be unavailable during teardown; ignore.
    }
  }, 66);
  if (typeof cursorPollTimer.unref === 'function') cursorPollTimer.unref();
}

function stopCursorPolling() {
  if (cursorPollTimer) {
    clearInterval(cursorPollTimer);
    cursorPollTimer = null;
  }
}

function getHighScoreFilePath() {
  return path.join(app.getPath('userData'), 'highscore.json');
}

function loadHighScore() {
  try {
    const filePath = getHighScoreFilePath();
    if (!fs.existsSync(filePath)) return 0;
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const val = Number(data && data.highScore);
    return Number.isFinite(val) && val > 0 ? Math.floor(val) : 0;
  } catch (err) {
    console.warn('[Fish Gemini] Failed to load high score:', err.message);
    return 0;
  }
}

function saveHighScore(score) {
  const numeric = Number(score);
  if (!Number.isFinite(numeric) || numeric < 0) return state.highScore;
  const next = Math.max(state.highScore, Math.floor(numeric));
  state.highScore = next;
  try {
    const filePath = getHighScoreFilePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(
      filePath,
      JSON.stringify({ highScore: next, updatedAt: new Date().toISOString() }, null, 2),
      'utf8'
    );
  } catch (err) {
    console.warn('[Fish Gemini] Failed to persist high score:', err.message);
  }
  return state.highScore;
}

function getPublicState() {
  return {
    mode: state.mode,
    audioSource: state.audioSource,
    musicMuted: state.musicMuted,
    highScore: state.highScore,
    platform: process.platform,
    windowed: state.windowed || state.mode === 'windowed',
    danceFormation: state.danceFormation,
  };
}

function sendCommand(type, value) {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('koi:command', { type, value });
}

function getPrimaryDisplayMetrics() {
  try {
    const display = screen.getPrimaryDisplay();
    return {
      bounds: display.bounds,
      scaleFactor: Number.isFinite(display.scaleFactor) && display.scaleFactor > 0
        ? display.scaleFactor
        : 1,
    };
  } catch {
    return { bounds: { x: 0, y: 0, width: 1280, height: 720 }, scaleFactor: 1 };
  }
}

function getPrimaryDisplayBounds() {
  return getPrimaryDisplayMetrics().bounds;
}

function getAppIconPath() {
  return path.join(ASSETS_DIR, 'icon.png');
}

function createTrayIcon() {
  const iconFile =
    process.platform === 'darwin'
      ? path.join(ASSETS_DIR, 'tray-iconTemplate.png')
      : path.join(ASSETS_DIR, 'tray-icon.png');

  const img = nativeImage.createFromPath(iconFile);
  if (process.platform === 'darwin' && !img.isEmpty()) {
    img.setTemplateImage(true);
  }
  return img;
}

function updateTrayMenu() {
  if (!tray || tray.isDestroyed()) return;

  const menu = Menu.buildFromTemplate([
    {
      label: 'Live Desktop Wallpaper',
      type: 'radio',
      checked: state.mode === 'wallpaper',
      click: () => setAppMode('wallpaper', { fromTray: true }),
    },
    {
      label: 'Windowed Pond',
      type: 'radio',
      checked: state.mode === 'windowed',
      click: () => setAppMode('windowed', { fromTray: true }),
    },
    {
      label: 'Play Feeding Frenzy',
      type: 'radio',
      checked: state.mode === 'frenzy',
      click: () => setAppMode('frenzy', { fromTray: true }),
    },
    { type: 'separator' },
    {
      label: 'Dancing Fish Audio',
      submenu: [
        {
          label: 'System Audio (Loopback)',
          type: 'radio',
          checked: state.audioSource === 'system',
          click: () => setAudioSource('system', true),
        },
        {
          label: 'Microphone',
          type: 'radio',
          checked: state.audioSource === 'mic',
          click: () => setAudioSource('mic', true),
        },
        {
          label: 'Built-in Demo Beat',
          type: 'radio',
          checked: state.audioSource === 'demo',
          click: () => setAudioSource('demo', true),
        },
        {
          label: 'Off',
          type: 'radio',
          checked: state.audioSource === 'off',
          click: () => setAudioSource('off', true),
        },
      ],
    },
    {
      label: 'Dance Formation',
      submenu: [
        {
          label: 'Auto (Follows Music)',
          type: 'radio',
          checked: state.danceFormation === 'auto',
          click: () => setDanceFormation('auto'),
        },
        {
          label: 'Grand Carousel',
          type: 'radio',
          checked: state.danceFormation === 'carousel',
          click: () => setDanceFormation('carousel'),
        },
        {
          label: 'Twin Circles',
          type: 'radio',
          checked: state.danceFormation === 'twinCircles',
          click: () => setDanceFormation('twinCircles'),
        },
        {
          label: 'Radial Star',
          type: 'radio',
          checked: state.danceFormation === 'radialStar',
          click: () => setDanceFormation('radialStar'),
        },
        {
          label: 'Huddle & Burst',
          type: 'radio',
          checked: state.danceFormation === 'huddleBurst',
          click: () => setDanceFormation('huddleBurst'),
        },
        {
          label: 'Concentric Orbit',
          type: 'radio',
          checked: state.danceFormation === 'concentricOrbit',
          click: () => setDanceFormation('concentricOrbit'),
        },
      ],
    },
    { type: 'separator' },
    {
      label: 'Toggle Arcade Music (M)',
      type: 'checkbox',
      checked: !state.musicMuted,
      click: () => {
        state.musicMuted = !state.musicMuted;
        updateTrayMenu();
        sendCommand('toggleMusic', state.musicMuted);
      },
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
}

function setupTray() {
  try {
    const icon = createTrayIcon();
    tray = new Tray(icon);
    tray.setToolTip('Fish Gemini — Pixel Koi Pond');
    updateTrayMenu();
    tray.on('double-click', () => {
      if (state.mode === 'frenzy') {
        setAppMode(state.lastPondMode);
      } else {
        setAppMode('frenzy');
      }
    });
  } catch (err) {
    // Headless environments (e.g. Xvfb without status notifier) may not support Tray
    console.warn('[Fish Gemini] Tray unavailable in this environment:', err.message);
    tray = null;
  }
}

function setupDisplayMediaHandler() {
  const ses = session.defaultSession;
  if (!ses) return;

  if (typeof ses.setPermissionRequestHandler === 'function') {
    ses.setPermissionRequestHandler((_webContents, permission, callback) => {
      const allowed = new Set(['media', 'audioCapture', 'display-capture', 'mediaKeySystem']);
      callback(allowed.has(permission));
    });
  }

  if (typeof ses.setDisplayMediaRequestHandler !== 'function') return;

  ses.setDisplayMediaRequestHandler(async (_request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen'] });
      const primary = sources && sources.length > 0 ? sources[0] : null;
      if (!primary) {
        callback({});
        return;
      }

      try {
        callback({ video: primary, audio: 'loopback' });
      } catch (loopbackErr) {
        console.warn('[Fish Gemini] Loopback audio unavailable, falling back:', loopbackErr.message);
        try {
          callback({ video: primary });
        } catch {
          callback({});
        }
      }
    } catch (err) {
      console.warn('[Fish Gemini] Display media source enumeration failed:', err.message);
      try {
        callback({});
      } catch {
        // ignore
      }
    }
  });
}

function setAudioSource(source, notifyRenderer = false) {
  if (!VALID_AUDIO.has(source)) return state.audioSource;
  state.audioSource = source;
  updateTrayMenu();
  if (notifyRenderer) {
    sendCommand('audioSource', source);
  }
  return state.audioSource;
}

function setDanceFormation(formation) {
  if (!VALID_FORMATIONS.has(formation)) return state.danceFormation;
  state.danceFormation = formation;
  updateTrayMenu();
  sendCommand('danceFormation', formation);
  return state.danceFormation;
}

async function createMainWindow() {
  const displayBounds = getPrimaryDisplayBounds();
  const isWindowedMode = state.windowed || state.mode === 'windowed';

  const options = getWindowOptions({
    platform: process.platform,
    displayBounds,
    mode: state.mode,
    windowed: isWindowedMode,
    preloadPath: PRELOAD_PATH,
    iconPath: getAppIconPath(),
  });

  const win = new BrowserWindow(options);
  win.setMenuBarVisibility(false);

  win.once('ready-to-show', async () => {
    const { bounds, scaleFactor } = getPrimaryDisplayMetrics();
    const res = await applyPlatformWindowBehavior(win, {
      mode: state.mode,
      windowed: isWindowedMode,
      displayBounds: bounds,
      scaleFactor,
      wasWorkerWAttached: state.workerWAttached,
    });
    state.workerWAttached = Boolean(res.workerWAttached);
  });

  win.webContents.once('did-finish-load', () => {
    if (state.danceFormation && state.danceFormation !== 'auto') {
      win.webContents.send('koi:command', {
        type: 'danceFormation',
        value: state.danceFormation,
      });
    }

    if (cli.screenshotPath) {
      setTimeout(async () => {
        try {
          if (!win.isDestroyed()) {
            const image = await win.webContents.capturePage();
            fs.mkdirSync(path.dirname(cli.screenshotPath), { recursive: true });
            fs.writeFileSync(cli.screenshotPath, image.toPNG());
            console.log(`[Fish Gemini] Saved screenshot to ${cli.screenshotPath}`);
          }
        } catch (err) {
          console.error('[Fish Gemini] Screenshot capture failed:', err);
          app.exit(1);
          return;
        }
        isQuitting = true;
        app.exit(0);
      }, cli.screenshotDelayMs);
    }
  });

  win.on('closed', () => {
    if (mainWindow === win) {
      mainWindow = null;
    }
    if (!isSwitchingWindow && (state.windowed || state.mode === 'windowed') && !tray) {
      app.quit();
    }
  });

  await win.loadFile(RENDERER_INDEX);
  mainWindow = win;
  return win;
}

async function setAppMode(requestedMode, { fromTray = false } = {}) {
  if (!VALID_MODES.has(requestedMode)) return getPublicState();

  const nextMode =
    !fromTray && cli.windowed && requestedMode === 'wallpaper'
      ? 'windowed'
      : requestedMode;

  const prevMode = state.mode;
  if (nextMode === 'wallpaper' || nextMode === 'windowed') {
    state.lastPondMode = nextMode;
  }

  // Switching explicitly to 'wallpaper' clears forced windowed flag;
  // switching explicitly to 'windowed' enables windowed mode.
  if (nextMode === 'wallpaper') {
    state.windowed = false;
  } else if (nextMode === 'windowed') {
    state.windowed = true;
  }

  state.mode = nextMode;
  updateTrayMenu();

  if (process.platform === 'darwin' && app.dock) {
    if (nextMode === 'wallpaper') {
      app.dock.hide();
    } else if (nextMode === 'windowed') {
      app.dock.show().catch(() => {});
    }
  }

  const { bounds: displayBounds, scaleFactor } = getPrimaryDisplayMetrics();
  const effectiveWindowed = state.windowed || nextMode === 'windowed';

  if (!mainWindow || mainWindow.isDestroyed()) {
    await createMainWindow();
    return getPublicState();
  }

  const recreate = needsWindowRecreate(
    process.platform,
    prevMode,
    nextMode,
    cli.windowed && !fromTray
  );
  if (recreate) {
    isSwitchingWindow = true;
    const oldWin = mainWindow;
    mainWindow = null;
    try {
      await createMainWindow();
    } finally {
      if (oldWin && !oldWin.isDestroyed()) {
        oldWin.close();
      }
      isSwitchingWindow = false;
    }
    return getPublicState();
  }

  const res = await applyPlatformWindowBehavior(mainWindow, {
    mode: nextMode,
    windowed: effectiveWindowed,
    displayBounds,
    scaleFactor,
    wasWorkerWAttached: state.workerWAttached,
  });
  state.workerWAttached = Boolean(res.workerWAttached);

  sendCommand('mode', nextMode);
  return getPublicState();
}

function registerIpcHandlers() {
  ipcMain.handle('koi:getState', () => getPublicState());

  ipcMain.handle('koi:setMode', async (_event, mode) => {
    const resolved = mode === 'back' ? state.lastPondMode : mode;
    return setAppMode(resolved);
  });

  ipcMain.handle('koi:saveHighScore', (_event, score) => {
    const highScore = saveHighScore(score);
    return { highScore };
  });

  ipcMain.handle('koi:setAudioSource', (_event, source) => {
    const audioSource = setAudioSource(source, false);
    return { audioSource };
  });

  ipcMain.handle('koi:setMusicMuted', (_event, muted) => {
    state.musicMuted = Boolean(muted);
    updateTrayMenu();
    return { musicMuted: state.musicMuted };
  });

  // Soundpad: let the user pick audio files; return their bytes to the renderer.
  ipcMain.handle('koi:pickSounds', async () => {
    if (!mainWindow || mainWindow.isDestroyed()) return [];
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Add sounds to the soundpad',
      properties: ['openFile', 'multiSelections'],
      filters: [
        { name: 'Audio', extensions: ['wav', 'mp3', 'ogg', 'flac', 'm4a', 'aac', 'opus'] },
      ],
    });
    if (result.canceled) return [];

    const files = [];
    for (const filePath of result.filePaths) {
      try {
        const stat = fs.statSync(filePath);
        if (!stat.isFile() || stat.size > 25 * 1024 * 1024) continue;
        files.push({
          name: path.basename(filePath),
          data: fs.readFileSync(filePath).toString('base64'),
        });
      } catch (err) {
        console.warn('[Fish Gemini] Could not read sound file:', filePath, err.message);
      }
    }
    return files;
  });
}

app.on('second-instance', () => {
  if (mainWindow && !mainWindow.isDestroyed() && state.mode !== 'wallpaper') {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.on('before-quit', (event) => {
  isQuitting = true;
  stopCursorPolling();

  if (
    process.platform === 'win32' &&
    state.workerWAttached &&
    mainWindow &&
    !mainWindow.isDestroyed() &&
    !quitCleanupInProgress
  ) {
    event.preventDefault();
    quitCleanupInProgress = true;
    const { bounds, scaleFactor } = getPrimaryDisplayMetrics();
    detachWindowsWorkerW(mainWindow, bounds, scaleFactor)
      .catch(() => {
        // best effort cleanup
      })
      .finally(() => {
        state.workerWAttached = false;
        if (tray && !tray.isDestroyed()) {
          tray.destroy();
          tray = null;
        }
        app.quit();
      });
    return;
  }

  if (tray && !tray.isDestroyed()) {
    tray.destroy();
    tray = null;
  }
});

app.on('window-all-closed', () => {
  if (isQuitting || cli.windowed || state.windowed || !tray) {
    app.quit();
  }
});

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && app.dock && state.mode === 'wallpaper') {
    app.dock.hide();
  }

  state.highScore = loadHighScore();
  setupDisplayMediaHandler();
  registerIpcHandlers();
  setupTray();
  startCursorPolling();
  await createMainWindow();

  screen.on('display-metrics-changed', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (state.mode === 'wallpaper' || (state.mode === 'frenzy' && !state.windowed)) {
      mainWindow.setBounds(getPrimaryDisplayBounds());
    }
  });
});
