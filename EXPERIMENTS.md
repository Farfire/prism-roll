# Experiments

Project experiment index. No experiment records were present in this checkout at the start of this work.

## 2026-12-01 — README screenshot capture

- **Question:** Can the current game produce clear README screenshots from the actual running build?
- **Approach:** Capture menu and in-game views with the project's Playwright/Electron screenshot tooling, then inspect each selected image.
- **Outcome:** Captured and inspected seven 1600×900 JPEGs with the Electron/Playwright harness. Screens show the title menu, four distinct live courses, a gem effect, and the pause menu; the gallery images are 72–336 KB each.
- **Verification:** `npm run typecheck` passed; `npm run test:ci` passed (120 tests, 9 skipped); `npm run build:web` passed. `node tools/menu-shots.mjs` reported a clean console; the four live course captures also reported no console errors or warnings.
- **Evidence:** [README](README.md), [screenshots](docs/screenshots/).

## 2026-12-01 — Public repository safety audit

- **Finding:** `PROMPT.md` is present in committed history (commits `619795e`, `cae1bcb`, `e2c1a7b`) and contains an internal build brief, private repository workflow instructions, a local checkout path, and personal machine and environment details.
- **Scan result:** No provider credential patterns, credential assignments, or `.env` files were found. No non-public personal email or local user path was found; email/path pattern matches were public role addresses and the `/tmp/` segment in an npm registry URL.
- **Decision:** Repository visibility remains private. Do not make it public until the committed internal material has been reviewed and removed from the history.
- **Evidence:** `git log --all -- PROMPT.md`; current file [PROMPT.md](PROMPT.md).

## 2026-12-01 — README screenshot refresh

- **Question:** Can the gallery better show the game's lighting, reflections, and materials?
- **Approach:** Captured twelve in-game camera views across Dawn Atelier, Golden Causeway, and Floating Gardens with the Electron/Playwright harness; removed HUD overlays for clean art views; visually inspected each candidate.
- **Outcome:** Replaced the canyon, Crystal Depths, Rain City, effect, pause, and Clockwork Cathedral images with six stronger views: a reflective glass marble and shadow, golden colonnade shadows, brass pendulums, the sunrise course, and two Floating Gardens angles. The README now links to the hero plus all six selected screenshots.
- **Verification:** All three course capture runs reported clean consoles; all seven README image references resolve to local files. JPEGs are 1600×900 and 192–448 KB.
- **Evidence:** [README](README.md), [screenshots](docs/screenshots/).
