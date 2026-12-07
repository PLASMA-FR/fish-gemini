'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('koiAPI', {
  /**
   * Fetch current shell state:
   * { mode, audioSource, musicMuted, highScore, platform, windowed, danceFormation }
   */
  getState: () => ipcRenderer.invoke('koi:getState'),

  /**
   * Request a mode change ('wallpaper' | 'windowed' | 'frenzy').
   */
  setMode: (mode) => ipcRenderer.invoke('koi:setMode', mode),

  /**
   * Persist Feeding Frenzy high score to disk.
   */
  saveHighScore: (score) => ipcRenderer.invoke('koi:saveHighScore', score),

  /**
   * Update active audio source ('system' | 'mic' | 'demo' | 'off').
   */
  setAudioSource: (source) => ipcRenderer.invoke('koi:setAudioSource', source),

  /**
   * Persist/sync arcade music mute state.
   */
  setMusicMuted: (muted) => ipcRenderer.invoke('koi:setMusicMuted', Boolean(muted)),

  /**
   * Listen for tray/main commands:
   *   { type: 'mode' | 'audioSource' | 'toggleMusic' | 'danceFormation', value }
   * Returns an unsubscribe callback.
   */
  onCommand: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => {
      try {
        callback(payload);
      } catch (err) {
        console.error('[koiAPI.onCommand] listener error:', err);
      }
    };
    ipcRenderer.on('koi:command', handler);
    return () => ipcRenderer.removeListener('koi:command', handler);
  },

  /**
   * Open a native file picker in the main process and return the chosen
   * audio files as [{ name, data }] where data is base64-encoded bytes.
   */
  pickSounds: () => ipcRenderer.invoke('koi:pickSounds'),

  /**
   * Listen for OS cursor position updates ({ x, y } in window coordinates),
   * forwarded by the main process while running as a live wallpaper.
   * Returns an unsubscribe callback.
   */
  onPointer: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const handler = (_event, payload) => {
      try {
        callback(payload);
      } catch (err) {
        console.error('[koiAPI.onPointer] listener error:', err);
      }
    };
    ipcRenderer.on('koi:pointer', handler);
    return () => ipcRenderer.removeListener('koi:pointer', handler);
  },
});
