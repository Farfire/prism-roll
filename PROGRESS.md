# PRISM ROLL — progress log

Resuming? Read this file, run `git log --oneline | head -20`, run `npm run test:ci`, then continue at **Next steps**.

## Phases
- ✅ 0. Scaffold (Vite + TS strict + Vitest + Electron + electron-builder)
- ✅ 1. Physics core + tests (`src/physics`, `tests/unit`, `tests/sim`)
- ✅ 2. Vertical slice (Golden Causeway at full quality) + first `.app`. The art-director review is addressed (QA_LOG). Open from it: volumetric cloud towers, god rays, life.
- ✅ 3. Gameplay loop: menus (main/level select/marbles/settings/pause/finish), save v2 with migration, medals, skin unlocks, ghosts, intro flyover, replays. Autopilot plus golden replay for level 2. Packaged E2E 15/15. v0.3.0.
- ✅ 4. VFX + audio. GPU particles (`src/render/particles.ts`, analytic motion, ring buffers) and the VFX director (`src/render/vfx.ts`). Procedural Web Audio (`src/audio/audio.ts`): rolling loop, one-shots, generative score per mood, ambience, spatial one-shots, ducking. Not done: soft-particle depth fade, particles receiving shadows, motion blur.
- ✅ 5. All 8 levels, each with a clean autopilot golden replay (CI-verified) and par times: 1 Dawn Atelier, 2 Golden Causeway, 3 Red Canyon, 4 Floating Gardens, 5 Clockwork Cathedral, 6 Crystal Depths, 7 Rain City, 8 Starfall.
- ✅ 6. Packaging: icon, README, LICENSES; the E2E verifies offline (no non-local requests).
- ⏳ 7. QA + polish: art-director review #2 and polish pass 1 are done (QA_LOG). Per-level fuzz (10,000 s each) passes. The 15-minute soak ran (216 loads); every leak it found is fixed, and texture and geometry counts are now identical on each revisit of a level. The perf table and the manual-style checks are done. Polish pass 2 (review #3) fixed Crystal Depths, Rain City and Starfall. Remaining: pass 3 (open items in QA_LOG review #3: mountains, triplanar, cathedral materials, marble reflection, gardens, canyon walls, marble floor), and the High p99 frame-pacing issue.

## Now
Phase 7 (QA and polish). v0.5.0 is released with all 8 levels; the packaged E2E passes 23/23.

## Perf (2026-10-27, visible fullscreen 1512×982 pt @2x, uncapped, each level's golden replay)
| Level | High avg ms (fps) | High p95 / p99 | Medium avg ms (fps) | Medium p95 / p99 | Draws (High) | Tris (High) |
|---|---|---|---|---|---|---|
| dawn-atelier | 13.39 (75) | 15.50 / 31.10 | 10.17 (98) | 12.10 / 27.90 | 257 | 918k |
| golden-causeway | 12.66 (79) | 16.40 / 31.00 | 9.57 (105) | 11.80 / 26.70 | 247 | 1634k |
| red-canyon | 13.44 (74) | 16.30 / 31.60 | 10.23 (98) | 12.60 / 28.00 | 188 | 486k |
| floating-gardens | 13.20 (76) | 16.20 / 31.10 | 9.96 (100) | 12.70 / 27.50 | 293 | 1710k |
| clockwork-cathedral | 14.35 (70) | 19.50 / 32.00 | 11.05 (91) | 13.80 / 29.20 | 347 | 1625k |
| crystal-depths | 13.24 (76) | 15.70 / 31.80 | 10.85 (92) | 16.00 / 29.80 | 231 | 588k |
| rain-city | 13.49 (74) | 16.20 / 31.50 | 10.22 (98) | 12.80 / 28.10 | 197 | 602k |
| starfall | 12.94 (77) | 24.50 / 31.90 | 9.84 (102) | 18.40 / 29.20 | 261 | 712k |

Every level hits the same p99 of about 30 ms, independent of triangle count (305k–1.7M) and quality preset. That points to a frame-pacing artifact in the presentation path (an occasional missed vsync on the ProMotion display) rather than per-scene work. It is still unexplained (see QA_LOG). Averages meet High ≥ 60 fps; Medium averages 91–105 fps (target ≥ 100).

## Next steps
-3. Review #5 done (QA_LOG): real faceted crystals, Red Canyon blue sky + canyon floor, birds clear of the camera, Rain City distant skyline. Crystal Depths night sky backdrop. Cathedral floor lifted. Open: Starfall near ridges.
-2. User playtest fixes done (QA_LOG "User playtest fixes"). Open: cloud rework (temporal accumulation at higher resolution, within budget), Red Canyon dull grey sky, then review #5.
-1. Performance pass after the user's "10 fps" report (QA_LOG): cached async AO bake, dynamic resolution, FPS counter on by default, graphics panel (F2), and a fix for the reload bug that broke Quality changes. Measure gameplay with tools in the scratchpad style: per-second FPS in the packaged app, fullscreen, non-automation (DRS is off under ?level=).
0. Session 2026-10-27 (late morning), after user feedback: shadows fixed (sun vs sky fill rebalanced; keep ground ratio sunI·1.15·sin(elev) / (envI·0.8) ≥ 2), live marble reflections (PMREM refresh), Wet Steel default marble (save v3), Crystal Depths cavern, wet Rain City night, Starfall twilight. Pass 3 done (canyon walls, cathedral materials, mountains, garden trees/waterfalls/birds, triplanar rock). Then dense interactive grass and review #4 fixes (QA_LOG). Next: open items from review #4 (cloud-sea blotches/horizon, island rock skirts, Starfall planet limb, finish beacon, pendulum bobs, plaques, Rain City street lights/signs/streak rain), refresh the perf table (visible fullscreen, vsync), then tag v0.6.0. Perf note: measure vsynced; uncapped p95 is a pacing artifact (QA_LOG).
1. ✅ v0.5.0 is built and released, with E2E 23/23 (including the §12.5 checks: resize, restart spam, pause mid-air, respawn with a power-up, gamepad hot-plug, focus-loss pause).
1b. Session 2026-10-27 morning: leaks fixed (sky JPG, marble cube PMREM, InstancedMesh buffers, power-up icons), vaulted cathedral roof and rose window, lit edge chamfer (curvature mask in materials.ts). Packaged E2E 23/23.
2. Perf: run `node tools/perf.mjs --quality high --uncapped --visible --fullscreen` for all levels and record the table here. The colonnade spike clusters in level 2 are still unexplained (QA_LOG); the High p99 target is < 20 ms.
3. Art, open items from review #2: ✅ cathedral roof, rose window and windows-only light; ✅ lit edge chamfer; a Starfall sky (indigo gradient, stars, aurora, planet limb); triplanar mapping on spires (stretching); walnut grain and brass roughness; the marble's rim/Fresnel and inner glow; canyon wall strata in Red Canyon; waterfalls, trees and birds in Floating Gardens.
4. ✅ Soak done, no leaks left. To recheck: `node tools/soak.mjs --minutes 15`.
5. Manual-style checks (§12.5): window resize, fullscreen toggle, focus-loss auto-pause, gamepad hot-plug (`input.virtualPad`), rapid restart spam, pausing mid-air, respawning with a power-up active. Script them in tools/e2e.mjs.
6. Motion blur is not implemented. Its toggle is hidden from Settings; the `motionBlur` setting is kept in the save. There are no soft-particle depth fade and no shadowed particles yet.

## Tooling
- `npm run record` re-records golden replays with the autopilot (`PRISM_LEVEL=<id>` for one level). `tests/sim/replays.test.ts` (CI) asserts each one finishes with all gems, bit-identical.
- `node tools/menu-shots.mjs` captures the menus to shots/menus. `node tools/e2e.mjs [--dev]` now also plays the golden replay in the renderer and walks the menu → intro → pause → menu flow (15 checks).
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

## Decisions (phase 3)
- **Quality preset change reloads the page** (the render pipeline is rebuilt from scratch); other settings apply live.
- **Ghost = lockstep re-simulation** of the best replay on its own compiled copy of the level, so its movers and triggers never interact with the player's.
- **Test runs use a temp userData** (`PRISM_TEST=1` → `$TMPDIR/prism-roll-test`), so automation never touches the real save.
- **Launching with `?level=`** (automation) goes straight into play with no menu, intro, ghost or save writes.
- **Pedestal gaps in level 2 widened to 4-unit-deep pedestals.** The landing bounce (restitution 0.5) made 3-unit pedestals unreasonably hard.
- v0.2.0 was not tagged separately. v0.3.0 covers phases 2 and 3.

## Decisions (phases 4–5)
- **Particles are evaluated analytically in the vertex shader** (spawn state + velocity + gravity + drag), so the CPU only writes new spawns into ring buffers. A glow pool (additive) and a soft pool (alpha, lit by sun and ambient light).
- **Warm-up renders one real frame with every object forced visible and unculled.** compileAsync only compiles the canvas variant of each program, not the variant for the post chain's linear targets, and that caused a 100 ms hitch at the first gem.
- **Automated runs are muted** (`?mute=1` when PRISM_TEST=1). The autoplay policy allows audio without a gesture.
- **Golden replays must be clean** (no respawns). Waypoints with an explicit radius must be reached (no 'passed' shortcut).
- **Red Canyon walls are a close mountain ring** (distance 120). Close rings sample the noise off-origin (offset 4000), because the lattice origin is flat.

## Decisions (levels)
- **Autopilot timing for movers**: `at` (hold until the timer reaches t) and `ride` (no input while carried). Shuttle timings are computed from the path mover's formula: it rests at its start for world t ∈ [−0.28, 0.28] mod period, and timer = world − 2.4. `PRISM_TUNE=<id> npx vitest run tests/sim/tune.test.ts` greedily tunes `at: 0` waypoints.
- **Level design adjustments for the landing bounce** (restitution 0.5): stepping stones and pedestals are at least 4 deep, and boost landings have a parapet backstop.
- **Gravity sections always end on a gravity-surface floor facing up**, because gravity only changes on gravity surfaces.
- **Rain City windows**: a world-space window lattice shader on vertical faces (special 'windows').

## Decisions (phase 7)
- **Clockwork Cathedral golden replay re-recorded** after adding the roof: new geometry changes the BVH and contact order, so the bit-exact replay diverged. The new clean run is 20.29 s (was 20.27 s); the par times are unchanged.
- **Lit edge chamfer by curvature**: bevels are smooth-normal strips of radius 0.05–0.1, so `|fwidth(normal)| / |fwidth(pos)|` > ~5 isolates them from track profiles without new vertex attributes.

## Known bugs
- `manifest.json`: qwantani_dusk_2 and wasteland_clouds have a null skyScale (log of zero in the exposure pass). Fix in fetch-assets before using them.
