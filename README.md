# PRISM ROLL

A cinematic 3D marble-rolling time-trial platformer for macOS. Roll a hand-blown glass marble across
courses of real stone and brass floating above the clouds. Collect every gem to open the portal, then
race to the finish for bronze, silver, gold, or a hidden diamond medal.

Built with TypeScript, Three.js (WebGL2), a custom deterministic marble physics engine and Electron.

## Play

Download the `.dmg` from the GitHub releases, or build it yourself (below), then double-click
**PRISM ROLL.app**. The app works offline and makes no network requests.

### Controls

| Action | Keyboard & mouse | Gamepad |
|---|---|---|
| Roll | W A S D / arrow keys | Left stick (analog) |
| Camera | Mouse (pointer lock) | Right stick |
| Jump | Space | A / Cross |
| Use power-up | Left click / E | X / Square or RT |
| Restart level | Hold R (0.4 s) | Select |
| Respawn at checkpoint | Backspace / Q | Y / Triangle |
| Pause | Esc | Start |
| Debug overlay | F3 (F4 slow-mo, F5 single step while F3 is open) | |
| Fullscreen | Cmd+Ctrl+F | |

Menus work with the mouse, the arrow keys with Enter/Esc, or the gamepad's d-pad with A/B.

### Courses

| # | Course | Features |
|---|---|---|
| 1 | Dawn Atelier | Tutorial: white marble and brass at sunrise, hint plaques, a first gap |
| 2 | Golden Causeway | Travertine arches at golden hour, staircase, a narrowing beam, pedestal gaps, pendulums |
| 3 | Red Canyon | Sandstone half-pipe, boost pads, banked turn, a boulder chute, a boosted gap |
| 4 | Floating Gardens | Grassy islands, Super Jump, a Feather Fall glide shortcut, stepping stones |
| 5 | Clockwork Cathedral | A shuttle platform, a sweeping arm, crusher pistons, collapsing tiles, giant gears |
| 6 | Crystal Depths | Gravity stone: roll up a quarter-pipe onto a wall over a chasm; an ice bridge |
| 7 | Rain City | Night rooftops: a boost chain, slick wet steel, a narrow beam, a Super Speed street jump |
| 8 | Starfall | The finale: every mechanic, three checkpoints, a Super Jump into the finish |

Each course has an optional skill shortcut. Courses unlock in order.

### Rules

- Collect **all gems** to unlock the finish portal, then roll into it.
- The timer starts at **GO**, keeps running through respawns, and pauses with the game.
- Medal times are shown on the finish screen. Diamond is hidden until you reach gold.
- Your best run is saved with its replay and plays back as a translucent **ghost** (toggle in Settings).
- Medals unlock new marbles (Marbles menu).

## Build and run from source

Requirements: macOS on Apple Silicon, Node 22, npm 10.

```bash
npm install
```

```bash
npm run start
```

`npm run start` builds the web bundle and the Electron shell, then launches the game. If Electron's
binary is missing after install, run `node node_modules/electron/install.js`.

Build the double-clickable app and disk image into `release/`:

```bash
npm run build:mac
```

This produces `release/mac-arm64/PRISM ROLL.app` and `release/PRISM ROLL-<version>-arm64.dmg`.

## Test

```bash
npm run test:ci
```

The headless suite (Vitest, no GPU) covers the physics, feel targets, adversarial edge cases, level
validation and save data. It also re-simulates every level's **golden replay**, proving each level can
be finished with all gems. CI runs it on every push.

Local, GPU-dependent tools (Playwright driving Electron):

| Command | What it does |
|---|---|
| `node tools/e2e.mjs [--dev]` | E2E on the packaged app (or the dev build): clean console, WebGL2, driving, restart, respawn, golden replay in the renderer, menu flow, audio |
| `node tools/screenshots.mjs [--level id]` | Screenshot every level's camera poses to `shots/high` |
| `node tools/menu-shots.mjs` / `node tools/vfx-shots.mjs` | Menu and effect screenshots |
| `node tools/perf.mjs --quality high --uncapped [--visible --fullscreen]` | Frame-time distribution while playing each golden replay |
| `npm run record` | Re-record golden replays with the autopilot bot (`PRISM_LEVEL=<id>` for one level) |

## Project layout

```
src/physics   deterministic marble physics (pure TS, 240 Hz fixed step, runs in Node)
src/game      rules, session, replays, ghosts, autopilot, save data, app shell
src/level     level format, validation, procedural geometry builders
src/levels    the level definitions
src/render    engine, materials, sky and clouds, post chain, marble, items, particles and VFX
src/audio     procedural Web Audio engine (rolling loop, SFX, generative score, ambience)
src/ui        HUD and menus
electron      main process and preload bridge
tests         unit and sim tests; replays/ holds the golden replays
tools         asset fetcher, screenshot, E2E, perf and profiling runners
```

## Credits

All textures, HDRIs and models are CC0 from Poly Haven and ambientCG (see `public/assets/manifest.json`
and `LICENSES.md`). Fonts: Cinzel, Inter and JetBrains Mono (SIL OFL). Every sound is synthesized at
runtime; there are no audio files.
