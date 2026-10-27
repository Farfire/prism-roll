# PRISM ROLL — progress log

Resuming? Read this file, run `git log --oneline | head -20`, run `npm run test:ci`, then continue at **Next steps**.

## Phases
- ✅ 0. Scaffold (Vite + TS strict + Vitest + Electron + electron-builder)
- ✅ 1. Physics core + tests (`src/physics`, `tests/unit`, `tests/sim`)
- ✅ 2. Vertical slice (Golden Causeway at full quality) + first `.app`. The art-director review is addressed (QA_LOG). Open from it: volumetric cloud towers, god rays, life.
- ✅ 3. Gameplay loop: menus (main/level select/marbles/settings/pause/finish), save v2 with migration, medals, skin unlocks, ghosts, intro flyover, replays. Autopilot plus golden replay for level 2. Packaged E2E 15/15. v0.3.0.
- ✅ 4. VFX + audio. GPU particles (`src/render/particles.ts`, analytic motion, ring buffers) and the VFX director (`src/render/vfx.ts`). Procedural Web Audio (`src/audio/audio.ts`): rolling loop, one-shots, generative score per mood, ambience, spatial one-shots, ducking. Not done: soft-particle depth fade, particles receiving shadows, motion blur.
- ⏳ 5. Levels: 3 of 8 done, each with a clean golden replay and par times: 1 Dawn Atelier, 2 Golden Causeway, 3 Red Canyon. Remaining: 4 Floating Gardens, 5 Clockwork Cathedral, 6 Crystal Depths, 7 Rain City, 8 Starfall.
- ✅ 6. Packaging: icon (`build/icon.icns` from the marble shot), README.md and LICENSES.md done. The E2E verifies offline (no non-local requests).
- ❌ 7. QA + polish passes, perf, soak

## Now
v0.4.0 has 3 levels, the full menus and loop, VFX and audio. Next: more levels (4 → 8).
Perf (visible fullscreen 1512×982 pt @2x, golden replay of level 2): High avg 13.0 ms (77 fps) p95 17.6 p99 32. Medium avg 9.8 ms (102 fps) p99 28. The p99 comes from unexplained 28–35 ms clusters around the colonnade, while moving only (QA_LOG 2026-10-27 has the investigation; tools: `tools/ab.mjs`, `tools/profile.mjs`, `spikeLog`).

## Next steps
1. **Levels 4–8.** Copy the pattern of `src/levels/l3-red-canyon.ts`: pieces, movers, theme, autopilot waypoints and shots. Then `PRISM_LEVEL=<id> PRISM_TRACE=1 npm run record` until the run is clean (no respawns). Set par from the time (×1.02/1.15/1.4), add the level to `src/levels/index.ts` and `tools/levels.json`, write a thumbnail with `sips -Z 640 -s format jpeg shots/high/<id>--<shot>.png --out public/thumbs/<id>.jpg`, and review the screenshots.
   - Mechanics still unused in levels: rotate/path/piston/trapdoor/collapse movers, fans, bumpers, ice, bouncy, gravity surfaces, all four power-ups (Feather Fall, Super Jump, Super Speed, Time Freeze).
   - Autopilot tips: waypoints with an explicit `r` must be reached (use them for gems), `jump: true` + `speed` for gaps, `wait` to time movers.
   - Theme tips: HDRI skyScale varies a lot (sunrise 0.26, so set envIntensity ≈ 4). A mountain ring closer than 800 units makes canyon walls.
2. Perf: resolve the colonnade spike clusters (p99 target < 20 ms on High).
3. Art: volumetric cloud towers near the course, birds, cloud-buried mountain bases, the overview horizon seam. The glass marble still reads greyish up close.
4. Phase 7: 3 visual polish passes with the art-director subagent across all levels, a 15-minute soak (restarts and level switches, heap stable), and checks for resize, focus loss, gamepad hot-plug and restart spam.
5. Motion blur is not implemented. Its toggle is hidden from Settings; the `motionBlur` setting is kept in the save.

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

## Known bugs
- `manifest.json`: qwantani_dusk_2 and wasteland_clouds have a null skyScale (log of zero in the exposure pass). Fix in fetch-assets before using them.
