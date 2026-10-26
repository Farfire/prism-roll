# PRISM ROLL — progress log

Resuming? Read this file, run `git log --oneline | head -20`, run `npm run test:ci`, then continue at **Next steps**.

## Phases
- ✅ 0. Scaffold (Vite + TS strict + Vitest + Electron + electron-builder)
- ✅ 1. Physics core + tests (`src/physics`, `tests/unit`, `tests/sim`)
- ⏳ 2. Vertical slice (Golden Causeway at full quality) + first `.app`
- ❌ 3. Gameplay loop (gems, timer, finish, checkpoints, power-ups, menus, save, replays, ghosts)
- ❌ 4. VFX + audio
- ❌ 5. Remaining 7 levels, autopilot, golden replays
- ❌ 6. Packaging polish (.dmg, icon, offline check)
- ❌ 7. QA + polish passes, perf, soak

## Now
Phase 2: render pipeline.

## Next steps
1. Physics adversary subagent (writes tests/sim/adversary.test.ts) — fix anything it breaks.
2. Render pipeline: scene, sky/HDRI, CSM, post (AgX, N8AO, bloom, SMAA, LUT, grain), marble material.
3. Level format + builders (track sweeps, blocks), Golden Causeway level.
4. Electron shell + package.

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

## Known bugs
- none yet
