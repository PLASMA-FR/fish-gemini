'use strict';

/**
 * Cross-platform desktop wallpaper integration and CLI configuration
 * for Windows, macOS, and Linux.
 */

const { execFile } = require('child_process');
const path = require('path');

const VALID_MODES = new Set(['wallpaper', 'windowed', 'frenzy']);
const VALID_AUDIO = new Set(['system', 'mic', 'demo', 'off']);
const VALID_FORMATIONS = new Set([
  'auto',
  'carousel',
  'twinCircles',
  'radialStar',
  'huddleBurst',
  'concentricOrbit',
]);

/**
 * Parse command-line flags passed to the Electron executable.
 * Supported flags:
 *   --windowed / --no-wallpaper
 *   --mode=wallpaper|windowed|frenzy
 *   --audio=system|mic|demo|off
 *   --formation=auto|carousel|twinCircles|radialStar|huddleBurst|concentricOrbit
 *   --screenshot=<path>
 *   --screenshot-delay=<ms>
 */
function parseCliArgs(argv = process.argv) {
  const args = argv.slice(1);
  const config = {
    windowed: false,
    mode: null,
    audioSource: null,
    danceFormation: 'auto',
    screenshotPath: null,
    screenshotDelayMs: 1800,
    allowMulti: process.env.FISH_GEMINI_ALLOW_MULTI === '1',
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--windowed' || arg === '--no-wallpaper') {
      config.windowed = true;
    } else if (arg.startsWith('--mode=')) {
      const val = arg.slice('--mode='.length).trim();
      if (VALID_MODES.has(val)) {
        config.mode = val;
      }
    } else if (arg === '--mode' && args[i + 1]) {
      const val = args[++i].trim();
      if (VALID_MODES.has(val)) {
        config.mode = val;
      }
    } else if (arg.startsWith('--audio=')) {
      const val = arg.slice('--audio='.length).trim();
      if (VALID_AUDIO.has(val)) {
        config.audioSource = val;
      }
    } else if (arg === '--audio' && args[i + 1]) {
      const val = args[++i].trim();
      if (VALID_AUDIO.has(val)) {
        config.audioSource = val;
      }
    } else if (arg.startsWith('--formation=')) {
      const val = arg.slice('--formation='.length).trim();
      if (VALID_FORMATIONS.has(val)) {
        config.danceFormation = val;
      }
    } else if (arg.startsWith('--screenshot=')) {
      const val = arg.slice('--screenshot='.length).trim();
      if (val) config.screenshotPath = path.resolve(val);
    } else if (arg === '--screenshot' && args[i + 1]) {
      config.screenshotPath = path.resolve(args[++i].trim());
    } else if (arg.startsWith('--screenshot-delay=')) {
      const n = Number(arg.slice('--screenshot-delay='.length));
      if (Number.isFinite(n) && n >= 0) config.screenshotDelayMs = n;
    }
  }

  if (config.mode === 'windowed') {
    config.windowed = true;
  }

  if (!config.mode) {
    config.mode = config.windowed ? 'windowed' : 'wallpaper';
  }

  if (!config.audioSource) {
    config.audioSource = 'system';
  }

  return config;
}

function isWaylandSession() {
  if (process.platform !== 'linux') return false;
  return (
    process.env.XDG_SESSION_TYPE === 'wayland' ||
    Boolean(process.env.WAYLAND_DISPLAY)
  );
}

function isHeadlessLinux() {
  if (process.platform !== 'linux') return false;
  // Detect headless Xvfb or missing desktop environment
  return Boolean(
    !process.env.XDG_CURRENT_DESKTOP &&
    !process.env.DESKTOP_SESSION &&
    !process.env.WAYLAND_DISPLAY
  );
}

/**
 * Determine whether switching between two modes requires recreating the BrowserWindow.
 * On macOS & Linux X11, `type: 'desktop'` is immutable once created, so toggling between
 * true desktop wallpaper and interactive fullscreen Feeding Frenzy or windowed mode
 * cleanly recreates the window with the right native window type.
 */
function needsWindowRecreate(platform, fromMode, toMode, cliWindowed) {
  if (cliWindowed) return false;
  if (platform === 'win32') return false;
  if (platform === 'linux' && (isWaylandSession() || isHeadlessLinux())) {
    return false;
  }
  const wasDesktop = fromMode === 'wallpaper';
  const isDesktop = toMode === 'wallpaper';
  return wasDesktop !== isDesktop || (fromMode === 'windowed') !== (toMode === 'windowed');
}

/**
 * Compute BrowserWindow constructor options for the given mode & platform.
 */
function getWindowOptions({
  platform = process.platform,
  displayBounds,
  mode,
  windowed,
  preloadPath,
  iconPath,
}) {
  const base = {
    title: 'Fish Gemini',
    backgroundColor: '#1c8a9e',
    icon: iconPath,
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  };

  // Interactive windowed mode (1280x720) — ideal for previewing, testing, or Wayland users
  if (windowed || mode === 'windowed') {
    return {
      ...base,
      width: 1280,
      height: 720,
      minWidth: 640,
      minHeight: 360,
      frame: true,
      resizable: true,
      movable: true,
      minimizable: true,
      maximizable: true,
      fullscreenable: true,
      skipTaskbar: false,
      focusable: true,
    };
  }

  // Interactive fullscreen Feeding Frenzy arcade mode
  if (mode === 'frenzy') {
    return {
      ...base,
      x: displayBounds.x,
      y: displayBounds.y,
      width: displayBounds.width,
      height: displayBounds.height,
      frame: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: true,
      hasShadow: false,
      skipTaskbar: false,
      focusable: true,
      alwaysOnTop: true,
    };
  }

  // True Live Desktop Wallpaper mode
  const wallpaperBase = {
    ...base,
    x: displayBounds.x,
    y: displayBounds.y,
    width: displayBounds.width,
    height: displayBounds.height,
    frame: false,
    transparent: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    hasShadow: false,
    skipTaskbar: true,
  };

  if (platform === 'darwin') {
    return {
      ...wallpaperBase,
      type: 'desktop',
      enableLargerThanScreen: true,
      focusable: false,
    };
  }

  if (platform === 'linux') {
    if (isWaylandSession() || isHeadlessLinux()) {
      // Safe borderless fallback on Wayland / headless Xvfb where _NET_WM_WINDOW_TYPE_DESKTOP
      // is unsupported or lacks an EWMH compositor.
      return {
        ...wallpaperBase,
        focusable: true,
      };
    }
    return {
      ...wallpaperBase,
      type: 'desktop',
      focusable: false,
    };
  }

  // Windows: borderless full-screen skipTaskbar window; WorkerW parent attached post-creation
  return {
    ...wallpaperBase,
    focusable: false,
  };
}

/**
 * Extract Win32 HWND integer string from BrowserWindow.getNativeWindowHandle().
 */
function readNativeHwnd(win) {
  const buf = win.getNativeWindowHandle();
  if (!buf || buf.length < 4) return null;
  if (buf.length >= 8 && typeof buf.readBigUInt64LE === 'function') {
    return buf.readBigUInt64LE(0).toString();
  }
  return String(buf.readUInt32LE(0));
}

/**
 * Scale Electron DIP display bounds into Win32 physical pixels.
 */
function toPhysicalBounds(displayBounds, scaleFactor = 1) {
  const sf = Number.isFinite(scaleFactor) && scaleFactor > 0 ? scaleFactor : 1;
  return {
    x: Math.round(((displayBounds && displayBounds.x) || 0) * sf),
    y: Math.round(((displayBounds && displayBounds.y) || 0) * sf),
    width: Math.max(1, Math.round(((displayBounds && displayBounds.width) || 1280) * sf)),
    height: Math.max(1, Math.round(((displayBounds && displayBounds.height) || 720) * sf)),
  };
}

/**
 * Encode a PowerShell script as UTF-16LE Base64 for `-EncodedCommand`.
 * Eliminates command-line quoting, escaping, and newline fragility.
 */
function encodePowerShellCommand(script) {
  return Buffer.from(String(script), 'utf16le').toString('base64');
}

function runPowerShell(script) {
  const encoded = encodePowerShellCommand(script);
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-WindowStyle',
        'Hidden',
        '-EncodedCommand',
        encoded,
      ],
      { timeout: 5000, windowsHide: true },
      (err, stdout, stderr) => {
        if (err) {
          resolve({ ok: false, error: err.message, stderr });
          return;
        }
        resolve({ ok: true, stdout: (stdout || '').trim() });
      }
    );
  });
}

/**
 * Attach Electron BrowserWindow to Windows Desktop WorkerW layer behind icons:
 *   Progman -> SendMessageTimeout(0x052C) -> find WorkerW behind SHELLDLL_DefView -> SetParent
 */
async function attachWindowsWorkerW(win, displayBounds, scaleFactor = 1) {
  if (process.platform !== 'win32' || !win || win.isDestroyed()) {
    return { ok: false, reason: 'not-win32' };
  }
  const hwnd = readNativeHwnd(win);
  if (!hwnd) return { ok: false, reason: 'no-hwnd' };

  const phys = toPhysicalBounds(displayBounds, scaleFactor);
  const w = phys.width;
  const h = phys.height;

  const ps = `
$code = @"
using System;
using System.Runtime.InteropServices;

public static class FishGeminiDesktop {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr FindWindow(string lpClassName, string lpWindowName);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr FindWindowEx(IntPtr parentHandle, IntPtr childAfter, string className, string windowTitle);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr SendMessageTimeout(
    IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam,
    uint fuFlags, uint uTimeout, out IntPtr lpdwResult);

  [DllImport("user32.dll")]
  [return: MarshalAs(UnmanagedType.Bool)]
  public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr SetParent(IntPtr hWndChild, IntPtr hWndNewParent);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetWindowPos(
    IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

  public static bool Attach(long childHwnd, int width, int height) {
    IntPtr progman = FindWindow("Progman", null);
    if (progman == IntPtr.Zero) return false;
    IntPtr result = IntPtr.Zero;
    SendMessageTimeout(progman, 0x052C, new IntPtr(0xD), new IntPtr(1), 0x0000, 1000, out result);

    IntPtr workerW = IntPtr.Zero;
    EnumWindows((topHandle, lParam) => {
      IntPtr shellView = FindWindowEx(topHandle, IntPtr.Zero, "SHELLDLL_DefView", null);
      if (shellView != IntPtr.Zero) {
        workerW = FindWindowEx(IntPtr.Zero, topHandle, "WorkerW", null);
        return false;
      }
      return true;
    }, IntPtr.Zero);

    if (workerW == IntPtr.Zero) {
      workerW = FindWindowEx(progman, IntPtr.Zero, "WorkerW", null);
    }
    if (workerW == IntPtr.Zero) return false;

    IntPtr child = new IntPtr(childHwnd);
    SetParent(child, workerW);
    SetWindowPos(child, IntPtr.Zero, 0, 0, width, height, 0x0040);
    return true;
  }
}
"@
Add-Type -TypeDefinition $code -Language CSharp -ErrorAction Stop
$ok = [FishGeminiDesktop]::Attach(${hwnd}, ${w}, ${h})
if ($ok) { Write-Output "ATTACHED" } else { Write-Output "FALLBACK" }
`;

  try {
    const res = await runPowerShell(ps);
    return { ok: res.ok && res.stdout.includes('ATTACHED'), ...res };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Detach Electron BrowserWindow from Windows WorkerW before entering interactive Feeding Frenzy.
 */
async function detachWindowsWorkerW(win, displayBounds, scaleFactor = 1) {
  if (process.platform !== 'win32' || !win || win.isDestroyed()) {
    return { ok: false, reason: 'not-win32' };
  }
  const hwnd = readNativeHwnd(win);
  if (!hwnd) return { ok: false, reason: 'no-hwnd' };

  const phys = toPhysicalBounds(displayBounds, scaleFactor);
  const x = phys.x;
  const y = phys.y;
  const w = phys.width;
  const h = phys.height;

  const ps = `
$code = @"
using System;
using System.Runtime.InteropServices;

public static class FishGeminiDetach {
  [DllImport("user32.dll", SetLastError = true)]
  public static extern IntPtr SetParent(IntPtr hWndChild, IntPtr hWndNewParent);

  [DllImport("user32.dll", SetLastError = true)]
  public static extern bool SetWindowPos(
    IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);

  public static void Detach(long childHwnd, int x, int y, int width, int height) {
    IntPtr child = new IntPtr(childHwnd);
    SetParent(child, IntPtr.Zero);
    SetWindowPos(child, new IntPtr(-1), x, y, width, height, 0x0040);
  }
}
"@
Add-Type -TypeDefinition $code -Language CSharp -ErrorAction Stop
[FishGeminiDetach]::Detach(${hwnd}, ${x}, ${y}, ${w}, ${h})
Write-Output "DETACHED"
`;

  try {
    const res = await runPowerShell(ps);
    return { ok: res.ok && res.stdout.includes('DETACHED'), ...res };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

/**
 * Apply OS-specific window attributes after BrowserWindow creation or mode change.
 */
async function applyPlatformWindowBehavior(
  win,
  { mode, windowed, displayBounds, scaleFactor = 1, wasWorkerWAttached }
) {
  if (!win || win.isDestroyed()) return { workerWAttached: false };
  const platform = process.platform;
  let workerWAttached = Boolean(wasWorkerWAttached);

  if (windowed || mode === 'windowed') {
    if (platform === 'win32' && workerWAttached) {
      await detachWindowsWorkerW(win, displayBounds, scaleFactor);
      workerWAttached = false;
    }
    win.setIgnoreMouseEvents(false);
    win.setSkipTaskbar(false);
    win.setAlwaysOnTop(false);
    if (typeof win.setFocusable === 'function') {
      win.setFocusable(true);
    }
    win.show();
    win.focus();
    return { workerWAttached };
  }

  if (mode === 'frenzy') {
    if (platform === 'win32' && workerWAttached) {
      await detachWindowsWorkerW(win, displayBounds, scaleFactor);
      workerWAttached = false;
    }
    win.setIgnoreMouseEvents(false);
    win.setSkipTaskbar(false);
    if (typeof win.setFocusable === 'function') {
      win.setFocusable(true);
    }
    win.setBounds(displayBounds);
    if (platform === 'darwin') {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } else {
      win.setAlwaysOnTop(true);
    }
    win.show();
    win.focus();
    return { workerWAttached };
  }

  // Wallpaper mode
  win.setBounds(displayBounds);
  win.setSkipTaskbar(true);
  win.setAlwaysOnTop(false);

  if (platform === 'darwin') {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    win.setIgnoreMouseEvents(true, { forward: false });
    win.setHasShadow(false);
    win.showInactive();
  } else if (platform === 'linux') {
    const fallback = isWaylandSession() || isHeadlessLinux();
    if (!fallback) {
      win.setIgnoreMouseEvents(true);
      if (typeof win.setFocusable === 'function') {
        win.setFocusable(false);
      }
      win.showInactive();
    } else {
      win.setIgnoreMouseEvents(false);
      win.show();
    }
  } else if (platform === 'win32') {
    win.setIgnoreMouseEvents(true);
    if (typeof win.setFocusable === 'function') {
      win.setFocusable(false);
    }
    win.showInactive();
    const res = await attachWindowsWorkerW(win, displayBounds, scaleFactor);
    workerWAttached = Boolean(res.ok);
  } else {
    win.show();
  }

  return { workerWAttached };
}

module.exports = {
  VALID_MODES,
  VALID_AUDIO,
  VALID_FORMATIONS,
  parseCliArgs,
  isWaylandSession,
  isHeadlessLinux,
  needsWindowRecreate,
  getWindowOptions,
  toPhysicalBounds,
  encodePowerShellCommand,
  applyPlatformWindowBehavior,
  attachWindowsWorkerW,
  detachWindowsWorkerW,
};
