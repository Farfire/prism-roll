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

## 2026-10-27 — Art-director review #1 (subagent, phase 2 gate)
Fresh-context reviewer, given §6 and the 7 Golden Causeway shots. Top findings, and what was done:
1. **One beige band, no warm/cool split** → LUT now has split toning (cool teal shadows, amber highlights), contrast 1.2, IBL 0.82. ✅
2. **Marble reads as an opaque gumball** → cat's-eye is now 3 thin vanes (r·0.66, width ×0.2) in clear glass, env reflections ×1.6. ✅
3. **Flat cardboard mountains** → a second, nearer and darker ridge ring in front of the far range, haze density −30%. ✅ (partial: still no cloud-buried bases)
4. **Flat smeared cloud plane / horizon seam in overview** → open.
5. **Matchstick stilts under the beam** → removed; the narrowing path and beam use a keel underside. ✅
6. **Checkpoint/finish look like debug markers** → checkpoints are inlaid brass rings with an emissive groove; the finish beam is 140 u tall and brighter when dormant (visible from the start). ✅
7. **Big platforms are empty boxes, grain reads as wood** → staggered 1.6 u slab joints with AA grout and per-slab tint, travertine tile 3.2→2.0, slab sides darkened 22%. ✅
8. **Placeholder cube pendulums** → turned brass lathe bob with a hot-orange danger band (collision is a hidden box of similar size), thicker shaft. ✅
9. **No god rays / no life** → open (phase 4 particles: motes, birds).
10. **Gem flare streak, caustic large and shapeless** → halo ×0.5, gems ×1.2 larger, ground pool brighter; caustic now a tight ellipse inside the shadow; contact shadow darker. ✅
Also fixed in passing: per-frame `THREE.Color` allocations in `Items.update`.
