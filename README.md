# Fish Gemini

A cross-platform (**Windows**, **Linux**, and **macOS**) pixel-art koi pond desktop application combining an interactive **live desktop wallpaper**, a **music-reactive dancing fish visualizer**, and a built-in **Feeding Frenzy** retro arcade minigame.

---

## Features

### 1. Live Pixel-Art Koi Pond Wallpaper
- Renders a crisp, nearest-neighbor upscaled pixel-art koi pond behind your desktop icons and windows (or in a resizable interactive window).

- Skittish koi: they dart away from your mouse cursor and settle back down when it leaves the pond.
- Layered turquoise wave bands, animated cellular water caustics, river pebble clusters, and notched green lily pads with occasional pink lotus blossoms floating above the fish.
- **8 articulated pixel-art species** with sinuous S-curve spine animation, pectoral fins, forked tails, and soft drop shadows:
  - *Kohaku* (white with bright red markings)
  - *Sanke / Showa* (tricolor red, white, and black)
  - *Black & Gold* (jet black with gold spots and fin tips)
  - *Yamabuki Ogon* (solid golden-yellow koi)
  - *Benigoi* (bright orange-red koi)
  - *Asagi* (slate blue-grey with red dorsal accents)
  - *Shiro / Bekko* (pearl-white with dark specks)
  - *Pufferfish* (round spiky pufferfish)

### 2. Music-Reactive "Dancing Fish" Mode
- Reacts in real time to **system audio playback**, **microphone input**, or a **built-in 124 BPM demo beat** so you can enjoy or test synchronized choreography on any machine even without external music playing.
- Smoothly transitions from organic ambient swimming into 5 choreographed formations as music plays, and gently relaxes back when audio stops:
  1. **Grand Carousel** — nose-to-tail rotating ring
  2. **Twin Circles** — dual side-by-side spinning loops
  3. **Radial Star** — multi-spoke pinwheel radiating from the center
  4. **Huddle & Burst** — tight center buildup followed by a beat-drop radial burst
  5. **Concentric Orbit** — layered rings orbiting the center pufferfish with expanding solid and dotted pixel shockwave ripples

### 3. Built-in "FEEDING FRENZY" Arcade Minigame
- Launches directly on the live koi pond canvas (hiding lily pads and switching into interactive foreground gameplay).
- **Controls:** Move your mouse to guide your *Kohaku* koi toward the pixel crosshair; eat smaller fish and dodge larger predators and spiky pufferfish.
- **Progression:** Eating smaller fish triggers retro 8-bit chomp SFX, pixel splash particles, floating score popups, and fills your growth bar. Leveling up grows your koi so you can eat larger fish tiers and grants `+1 LIFE`.
- **Arcade Audio & High Scores:** Procedural Web Audio 8-bit chiptune soundtrack (toggleable with `M`), retro SFX, and locally persisted `BEST` high score.

### 4. Soundpad
- Press `P` to open a 12-pad soundboard overlay. Click pads or use the printed hotkeys (`Q W E R / A S D F / Z X C V`) to fire short sounds.
- **+ ADD SOUNDS** opens a native file picker (WAV, MP3, OGG, FLAC, M4A, AAC, OPUS), everything mixes through a master volume slider, **STOP ALL** cuts playback, and right-clicking a pad removes it.
- The koi **dance to the soundpad audio** too: when no external audio is playing, the pad mix feeds the dance choreographer's analyser.

---

## Controls & Shortcuts

### System Tray / Menu Bar
Click the pixel-fish tray icon to control Fish Gemini at any time:
- **Mode:** `Live Desktop Wallpaper`, `Windowed Pond`, `Play Feeding Frenzy`
- **Dancing Fish Audio:** `System Audio (Loopback)`, `Microphone`, `Built-in Demo Beat`, `Off`
- **Dance Formation:** `Auto (Follows Music)`, `Grand Carousel`, `Twin Circles`, `Radial Star`, `Huddle & Burst`, `Concentric Orbit`
- **Audio:** `Toggle Arcade Music (M)`
- **App:** `Quit`

### Keyboard Shortcuts
| Key | Action |
| --- | --- |
| `F` | Launch **Feeding Frenzy** |
| `P` | Toggle the **Soundpad** |
| `Q W E R / A S D F / Z X C V` | Trigger soundpad pads (while the soundpad is open) |
| `ESC` | Exit **Feeding Frenzy** / close the **Soundpad** |
| `M` | Toggle 8-bit arcade music on/off |
| `D` | Toggle built-in **Demo Beat** dance mode |
| `1` – `5` | Preview individual dance formations (Carousel, Twin Circles, Radial Star, Huddle & Burst, Concentric Orbit) |
| `0` | Reset dance formation to **Auto (Follows Music)** |

### CLI Flags
Launch directly in a specific mode or audio source:
```bash
npx electron . --windowed
npx electron . --mode=frenzy --windowed
npx electron . --mode=wallpaper --audio=demo --formation=concentricOrbit
```
- `--windowed` — Open in an interactive `1280x720` window (ideal for previewing or Wayland/headless environments).
- `--mode=wallpaper|windowed|frenzy` — Choose startup mode.
- `--audio=system|mic|demo|off` — Choose initial dance audio source.
- `--formation=auto|carousel|twinCircles|radialStar|huddleBurst|concentricOrbit` — Choose initial dance formation.

---

## Platform Notes (Wallpaper & Audio)

### Windows
- **Wallpaper Layer:** Uses a borderless full-screen window with optional Win32 `WorkerW` desktop attachment (`Progman` → `WorkerW`) so the pond sits behind desktop icons, automatically detaching cleanly when entering **Feeding Frenzy** and falling back safely if `WorkerW` is unavailable.
- **System Audio:** Supports Electron desktop audio loopback out of the box. Microphone and Built-in Demo Beat are always available as fallbacks.

### macOS
- **Wallpaper Layer:** Runs as a borderless desktop-level window (`type: 'desktop'`) visible across Spaces with click-through enabled in wallpaper mode and a monochrome menu bar template icon (`LSUIElement: true`).
- **System Audio:** Uses Electron loopback capture (macOS 13+ may prompt once for *Screen & System Audio Recording* permission). If unavailable or denied, switch to **Microphone** or **Built-in Demo Beat** from the menu bar.

### Linux
- **Wallpaper Layer:** Uses an EWMH `desktop`-type window on X11 with automatic fallback to borderless/windowed mode on Wayland or headless setups (or launch with `--windowed`).
- **System Audio:** Captures desktop monitor audio where supported by PipeWire/PulseAudio, with **Microphone** and **Built-in Demo Beat** fallbacks.

---

## Development

### Prerequisites
- **Node.js 20+** (tested with Node.js 22) and **npm**

### Run Locally
```bash
npm install
npm start
```

To run in an interactive window instead of desktop wallpaper mode:
```bash
npm start -- --windowed
```

### Run Tests & Regenerate Icons
```bash
npm test
npm run icons
```

---

## Building Distributables

Package native installers and archives with `electron-builder`:

```bash
# Windows (NSIS installer + portable .exe for x64 / arm64)
npm run dist:win

# macOS (.dmg + .zip for arm64 / x64)
npm run dist:mac

# Linux (.AppImage + .deb for x64 / arm64)
npm run dist:linux
```

Automated cross-platform builds for Windows, macOS, and Linux are also configured via GitHub Actions in [.github/workflows/release.yml](.github/workflows/release.yml) whenever a `v*` tag is pushed (or triggered manually via `workflow_dispatch`).

---

## Project Structure

```text
fish-gemini/
├── assets/                   # Generated pixel-art app & tray icons
├── scripts/
│   └── generate-icons.js     # Zero-dependency PNG pixel-art icon generator
├── src/
│   ├── main/
│   │   ├── main.js           # Electron lifecycle, tray menu, IPC & loopback setup
│   │   ├── platform.js       # Windows / macOS / Linux wallpaper window integration
│   │   └── preload.js        # Context-isolated renderer bridge (window.koiAPI)
│   └── renderer/
│       ├── index.html        # Minimal pixel-rendered canvas shell
│       ├── app.js            # Main loop, input bindings & mode orchestration
│       ├── engine/           # Water, articulated fish, bitmap font & choreography
│       ├── audio/            # Real-time audio analyzer & 8-bit Web Audio chiptune
│       └── game/             # Feeding Frenzy arcade game state & HUD
├── electron-builder.yml      # Cross-platform packaging config
├── package.json
└── .github/workflows/        # CI and 3-OS release pipelines
```

---

## License

Released under the [MIT License](LICENSE).
