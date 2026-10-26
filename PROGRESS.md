# PRISM ROLL — progress log

Resuming? Read this file, run `git log --oneline | head -20`, run `npm run test:ci`, then continue at **Next steps**.

## Phases
- ✅ 0. Scaffold (Vite + TS strict + Vitest + Electron + electron-builder)
- ✅ 1. Physics core + tests (`src/physics`, `tests/unit`, `tests/sim`)
- ⏳ 2. Vertical slice (Golden Causeway at full quality) + first `.app` — built, E2E 8/8, perf OK; art-director gate pending
- ❌ 3. Gameplay loop (gems, timer, finish, checkpoints, power-ups, menus, save, replays, ghosts)
- ❌ 4. VFX + audio
- ❌ 5. Remaining 7 levels, autopilot, golden replays
- ❌ 6. Packaging polish (.dmg, icon, offline check)
- ❌ 7. QA + polish passes, perf, soak

## Now
Phase 2 is nearly done. The Golden Causeway slice renders at full quality. The packaged `.app`/`.dmg` builds and passes E2E 8/8.
Perf at fullscreen (1512×982 @2x, uncapped): High is 78 fps (p99 16.2 ms) and Medium is 137 fps (p99 9.5 ms).

## Next steps
1. Phase 2 gate: run the art-director subagent review on `shots/high/golden-causeway--*.png` (§13.2), fix its top issues, then rebuild the package, tag v0.2.0 and publish a prerelease.
2. Phase 3: main menu, level select, pause, finish screen, settings, save data via `window.prismHost`, ghosts, power-up flow.
3. Phase 4: particles (src/render/particles.ts) and Web Audio (src/audio).
4. Phase 5: autopilot bot plus golden replays (`replays/<id>.json`, test in tests/sim/replays.test.ts), then the other 7 levels.
5. App icon (phase 6): render the marble, then `iconutil` into `build/icon.icns` and re-add `mac.icon` to package.json.

## Tooling
- `npm run test:ci` runs the headless tests. `node tools/screenshots.mjs --level <id>` writes shots to shots/high. `node tools/e2e.mjs` runs E2E on the packaged app (`--dev` for dist).
- `node tools/perf.mjs --quality high --uncapped [--qo key:val]` measures perf. Use `?qo=csm:0,ao:0` style quality overrides and `?gldebug` to locate GL errors.

## Decisions
- **Own BVH in the physics core** instead of three-mesh-bvh: the physics module must stay pure TS with no three.js dependency (runs in Node, deterministic). three-mesh-bvh is used render-side (AO bake, camera).
- **Drive torque 315 rad/s²** (brief's reference 75): in this model the drive acts on ω and only 2/7 of it reaches linear speed through contact friction, so it's scaled to reach the 0.6–0.9 s acceleration target (measured 0.75 s).
- **Braking is a rolling-consistent deceleration** (v and ω changed together). Friction alone (μ·g = 22 u/s²) can't brake at 30 u/s² without sliding, which the brief forbids at roll speed.
- **Rolling resistance fades out between 6° and 16° slopes** so inclines roll at exactly 5/7·g·sinθ while flat-ground coasting stops in 3–5 s.
- **Grip surfaces** have strong rolling resistance (12 u/s²) at any slope so a marble rests on a 30° grip incline (rest-stability test).
- **Wall impacts**: no friction on the impact substep, and the rolling spin is reflected with the velocity, so the marble rolls away from walls instead of climbing them or being dragged back.
- **Rolling transitions**: a contact reached while rolling on a surface with a similar normal (<45°) and approach < 8 u/s doesn't bounce (ramp feet, segmented curves, gravity loops).
- **Speculative contacts** + substeps (≤ 0.5·r travel per substep) prevent tunneling; bounce position is corrected so apex heights decay by exactly e².
- **Internal edges**: edges are welded (0.1 mm) and classified convex/concave/coplanar; non-convex edge contacts only count when the centre projects onto the face; leftover edge contacts lying in a face contact's plane are pruned (handles unwelded tile seams).

## Feel targets (measured, tests/sim/feel.test.ts → test-results/feel.json)
| Target | Measured |
|---|---|
| 0 → 90% max speed: 0.6–0.9 s | 0.75 s |
| Max → stop (opposite input): ≈0.5 s | 0.49 s |
| Coast to stop: 3–5 s | 4.17 s |
| Jump apex ≈1.406 (±2%) | 1.391 (−1.1%) |
| 30° incline 5/7·g·sinθ = 7.143 (±5%) | 7.143 |
| Wall hit 15 u/s → ≈7.5 back | 7.42 (45°: normal 0.50, tangential kept 99%) |
| Rest speed after 1 s < 1e-5 | 0 |

## Decisions (render)
- **CSM chunk patched**: three's CSM addon ships a stale `lights_fragment_begin` with no DFG lookup, which makes metals render black. engine.ts splices only the CSM block into three's current chunk.
- **IBL is captured from our own sky and cloud sea** (Sky.captureCube → PMREM) instead of the HDRI, because pure-sky HDRIs have a dark ground hemisphere.
- **Transmissive objects sit on layer 2**, which the marble's reflection cube camera skips (transmission inside a cube render breaks the frame). Far scenery sits on layer 3.
- The reflection cube renders one face per frame, round robin.
- Assets live in `public/assets/` (Vite's public dir). The brief's `assets/` is satisfied by this path, and the manifest is at `public/assets/manifest.json`.
- Tree models were dropped (200 MB, over GitHub's file limit). Foliage will be procedural.

## Known bugs
- `manifest.json`: qwantani_dusk_2 and wasteland_clouds have a null skyScale (log of zero in the exposure pass). Fix in fetch-assets before using them.
- No app icon yet (default Electron icon).
- LICENSES.md is not written yet (sources are recorded in manifest.json).
