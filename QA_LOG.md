# QA log

Polish passes, screenshot critiques and subagent reviews.

## 2026-10-26 — Physics adversary (subagent, end of phase 1)
A fresh-context subagent wrote 20 adversarial tests (`tests/sim/adversary.test.ts`); 6 failed initially:
1. **Fan of 1024 slivers**: broad-phase candidate cap (512) silently dropped the triangles under the marble → raised caps (4096 candidates, 64 contacts).
2. **Fast piston at 100 u/s passed through a resting marble**: substeps only considered the marble's own speed → substep count and contact range now include the speed of nearby mover surfaces.
3. **Ghost hits passing corners/ledges at 40–60 u/s**: speculative edge contacts constrained motion even when the straight path cleared the edge → edge/vertex speculative contacts only act if the swept centre path comes within r of the contact point.
4. **20° V-groove never settled** (Gauss-Seidel with nearly opposing normals) → 48 iterations when ≥2 contacts + multi-contact equilibrium settle.
5. **Jump off moving platforms ignored platform velocity** → jump impulse is relative to the averaged surface velocity.
6. **Gravity flip-flop in a concave corner between two gravity surfaces** (2 events per substep) → gravity follows only the touching gravity surface best aligned with the current up (hysteresis), event threshold 2°.
All 56 physics tests pass after the fixes.
