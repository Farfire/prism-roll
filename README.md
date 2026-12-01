# PRISM ROLL

![PRISM ROLL title screen](docs/screenshots/hero-menu.jpg)

**A cinematic marble time-trial platformer set above the clouds.** Roll glass and stone courses, collect every gem, master each course's hazards, and race the clock for medals.

## Screenshots

| Glass marble reflections | Golden Causeway's sunset shadows |
|---|---|
| ![Clouds and the course reflected in the glass marble, with its shadow on the stone](docs/screenshots/glass-marble-reflection.jpg) | ![Golden light and long column shadows across the causeway](docs/screenshots/golden-causeway-colonnade.jpg) |
| Brass pendulums | Sunrise over the clouds |
| ![Polished brass pendulums over a sunlit course](docs/screenshots/golden-causeway-pendulums.jpg) | ![Dawn Atelier's marble and brass course at sunrise](docs/screenshots/dawn-atelier-ramp.jpg) |
| Floating Gardens | Reflective marble in the gardens |
| ![Floating garden islands above the clouds](docs/screenshots/floating-gardens.jpg) | ![A reflective glass marble in the garden grass](docs/screenshots/floating-gardens-marble.jpg) |
| Red Canyon half-pipe | Rain City at night |
| ![The red sandstone half-pipe and glowing gem in Red Canyon](docs/screenshots/red-canyon--halfpipe.jpg) | ![Rain City rooftops, lit windows, and rain at night](docs/screenshots/rain-city--start.jpg) |
| Crystal Depths | Clockwork Cathedral |
| ![Blue crystal formations and the cavern path in Crystal Depths](docs/screenshots/crystal-depths--hall.jpg) | ![A sweeping hazard crossing the sunlit Clockwork Cathedral course](docs/screenshots/clockwork-cathedral--sweeper.jpg) |
| Starfall pendulums | |
| ![Brass pendulums beneath the arches in Starfall](docs/screenshots/starfall--pendulums.jpg) | |

## The game

PRISM ROLL has eight handcrafted courses with distinct materials, lighting, and mechanics: from sandstone half-pipes and floating gardens to moving platforms, pendulums, gravity stone, and a rooftop speed run. Collect every gem to open the finish portal. Your best run is saved with its replay, so you can race your own translucent ghost.

### Highlights

- Deterministic custom marble physics with a fixed 240 Hz simulation step.
- Eight courses, each with a skill shortcut, checkpoints, collectibles, and medal times.
- Glass marbles, real-time reflections, cinematic lighting, particles, and procedural audio.
- Keyboard, mouse, and gamepad controls; adjustable graphics and accessibility settings.
- Offline Electron app for macOS; the game makes no network requests.

## Play

Download the macOS app from [GitHub Releases](https://github.com/Farfire/prism-roll/releases), or run it locally from source. There is currently no hosted web demo.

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

Menus work with the mouse, arrow keys and Enter/Esc, or the gamepad d-pad and A/B.

## Run locally

Requirements: macOS on Apple Silicon, Node 22, and npm 10.

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (by default, `http://localhost:5173`). To launch the desktop app instead:

```bash
npm run start
```

`npm run start` builds the web bundle and Electron shell, then launches PRISM ROLL. If Electron's binary is missing after install, run `node node_modules/electron/install.js`.

Build the double-clickable app and disk image into `release/`:

```bash
npm run build:mac
```

This produces `release/mac-arm64/PRISM ROLL.app` and `release/PRISM ROLL-<version>-arm64.dmg`.

## Test

```bash
npm run typecheck
npm run test:ci
npm run build:web
```

The headless Vitest suite covers physics, feel targets, adversarial cases, level validation, save data, and golden replay completion. CI runs it on pushes to `main` and pull requests.

Local GPU-dependent Playwright tools:

| Command | What it does |
|---|---|
| `node tools/e2e.mjs [--dev]` | Checks WebGL2, driving, restart, respawn, golden replay, menus, and audio in Electron |
| `node tools/screenshots.mjs [--level id]` | Captures course camera poses to `shots/high` |
| `node tools/menu-shots.mjs` / `node tools/vfx-shots.mjs` | Captures menus and visual effects |
| `node tools/perf.mjs --quality high --uncapped [--visible --fullscreen]` | Measures frame times during golden replays |
| `npm run record` | Re-records golden replays with the autopilot bot (`PRISM_LEVEL=<id>` for one level) |

## Tech stack

TypeScript, Three.js with WebGL2, a custom deterministic physics engine, Vite, Electron, Vitest, and Playwright. The UI is plain TypeScript, HTML, and CSS.

## Courses

| # | Course | Features |
|---|---|---|
| 1 | Dawn Atelier | Tutorial course, hint plaques, first gap |
| 2 | Golden Causeway | Travertine arches, narrowing beam, pendulums |
| 3 | Red Canyon | Sandstone half-pipe, boost pads, boulder chute |
| 4 | Floating Gardens | Grassy islands, Super Jump, Feather Fall glide shortcut |
| 5 | Clockwork Cathedral | Shuttle platform, sweeping arm, crusher pistons, collapsing tiles |
| 6 | Crystal Depths | Gravity stone wall ride, ice bridge |
| 7 | Rain City | Night rooftops, boost chain, slick steel, narrow beam |
| 8 | Starfall | Finale with every mechanic, three checkpoints, Super Jump |

Each course has an optional skill shortcut. Courses unlock in order.

## Rules

- Collect **all gems** to unlock the finish portal, then roll into it.
- The timer starts at **GO**, keeps running through respawns, and pauses with the game.
- Medal times are shown on the finish screen. Diamond is hidden until you reach gold.
- Best runs are saved with their replays and can be played as translucent **ghosts** (toggle in Settings).
- Medals unlock new marbles in the Marbles menu.

## Project layout

```text
src/physics   deterministic marble physics (pure TypeScript, 240 Hz fixed step)
src/game      rules, session, replays, ghosts, autopilot, save data, app shell
src/level     level format, validation, procedural geometry builders
src/levels    the level definitions
src/render    engine, materials, sky and clouds, post chain, marble, items, particles and VFX
src/audio     procedural Web Audio engine (rolling loop, sound effects, generative score, ambience)
src/ui        HUD and menus
electron      main process and preload bridge
tests         unit and simulation tests
replays       golden replays
```

## Credits

All textures, HDRIs, and models are CC0 from Poly Haven and ambientCG (see `public/assets/manifest.json` and `LICENSES.md`). Fonts: Cinzel, Inter, and JetBrains Mono (SIL OFL). Every sound is synthesized at runtime; there are no audio files.
