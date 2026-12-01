# Experiments

Project experiment index. No experiment records were present in this checkout at the start of this work.

## 2026-12-01 — README screenshot capture

- **Question:** Can the current game produce clear README screenshots from the actual running build?
- **Approach:** Capture menu and in-game views with the project's Playwright/Electron screenshot tooling, then inspect each selected image.
- **Outcome:** Captured and inspected seven 1600×900 JPEGs with the Electron/Playwright harness. Screens show the title menu, four distinct live courses, a gem effect, and the pause menu; the gallery images are 72–336 KB each.
- **Verification:** `npm run typecheck` passed; `npm run test:ci` passed (120 tests, 9 skipped); `npm run build:web` passed. `node tools/menu-shots.mjs` reported a clean console; the four live course captures also reported no console errors or warnings.
- **Evidence:** [README](README.md), [screenshots](docs/screenshots/).

## 2026-12-01 — Public repository safety audit

- **Finding:** The initial history audit found an internal build brief in the repository history.
- **Scan result:** No provider credential patterns, credential assignments, or `.env` files were found. No non-public personal email or local user path was found; the email/path pattern matches were public role addresses and a registry URL segment.
- **Decision:** The repository stayed private pending cleanup of the internal brief from all refs.
- **Evidence:** The initial audit was recorded in the task log; sensitive brief contents and obsolete commit IDs are not retained here.

## 2026-12-01 — History scrub

- **Approach:** Rewrote all commit-bearing refs to remove the internal brief, removed it from the local checkpoint tree, deleted filter-branch backup refs, and refreshed both worktrees.
- **Outcome:** Rewrote `main` and all tags, force-pushed them to `origin`, and verified a fresh mirror clone contains no `PROMPT.md` path in reachable history or objects. The remote `main` retains `README.md` and the seven existing screenshots; GitHub visibility is now public.
- **Evidence:** `git log --all -- PROMPT.md` and the mirror clone path scan returned no matches; `git ls-tree` on remote `main` listed all seven screenshot files; GitHub reports `PUBLIC`.

## 2026-12-01 — README screenshot refresh

- **Question:** Can the gallery better show the game's lighting, reflections, and materials?
- **Approach:** Captured twelve in-game camera views across Dawn Atelier, Golden Causeway, and Floating Gardens with the Electron/Playwright harness; removed HUD overlays for clean art views; visually inspected each candidate.
- **Outcome:** Replaced the canyon, Crystal Depths, Rain City, effect, pause, and Clockwork Cathedral images with six stronger views: a reflective glass marble and shadow, golden colonnade shadows, brass pendulums, the sunrise course, and two Floating Gardens angles. The README now links to the hero plus all six selected screenshots.
- **Verification:** All three course capture runs reported clean consoles; all seven README image references resolve to local files. JPEGs are 1600×900 and 192–448 KB.
- **Evidence:** [README](README.md), [screenshots](docs/screenshots/).
