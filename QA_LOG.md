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

## 2026-10-27 — Phase 4 VFX pass and perf investigation
VFX shots (`node tools/vfx-shots.mjs`): rolling dust, jump puff, landing ring + sparks, gem burst, checkpoint pillar, finish confetti and respawn all render and read. Fixes after the first look: rolling dust was too faint (alpha ×1.6, size ×1.4), and lit puffs were too dark (sun term ×2.4).

The perf runner now plays the golden replay through the whole course; earlier numbers came from the end of a fall-and-respawn loop. Its stats window also grew from 600 frames to 6000. Findings:
- **100 ms hitch at the first gem pickup.** An opaque MeshBasicMaterial program was first compiled in the post chain's linear target (compileAsync compiles the canvas variant). Fix: after compileAsync, render one real frame with every object forced visible and unculled. `renderer.info.programs` no longer grows during play. ✅
- **N8AO at half-res on High**: 8 samples / 4 denoise samples (was 16/8). God rays 40 samples (was 60). High resScale 0.78→0.68, cloud steps 36→30.
- **Unresolved: 28–35 ms frame clusters around the colonnade, while moving only.** They reproduce at every quality preset and resolution, with AO, god rays, clouds, CSM, the reflection cube, VFX or the HUD each switched off. The same spot frozen renders at 13.75 ms. A CDP profile shows the time blocked inside GL calls (GPU backpressure). The cause is still open; tools for the next pass: `tools/ab.mjs`, `tools/profile.mjs`, and spike logging (`spikeLog`, ms@tick with in-loop CPU ms).
Fullscreen visible (1512×982 pt @2x): High avg 13.0 ms (77 fps), p95 17.6, p99 32; Medium avg 9.8 ms (102 fps), p99 28.

## 2026-10-27 — Art-director review #2 (subagent, all 8 levels), polish pass 1
A fresh-context reviewer looked at gameplay and scenic sheets for every level. Ranked cross-level findings, and what was done:
1. **Same backdrop everywhere** (open sky over a cloud sea): partly by design ("courses floating above the clouds"). Canyon and cavern use close rock rings. Open: a cathedral roof and interior, a curved planet limb for Starfall.
2. **Chase camera too low and close**: raised to height 0.85, distance 4.9, default pitch 0.4, so it frames more of the path ahead. ✅
3. **Weak key light, strong fill**: IBL ×0.8 globally, sun ×1.15. ✅
4. **Texture scale and projection** (stretching on chutes and island undersides): open (triplanar on spires).
5. **No bevel highlight on edges**: open (lit chamfer / edge mask).
6. **Washed-out haze**: some levels' haze was thinned while authoring them. Open: sun-angle fog colour.
7. **Matte materials**: wet steel is now dark and glossy. ✅ Open: walnut grain, brass roughness.
8. **Signs and marble**: plaques were restyled earlier (dark stone, gold lettering). Open: the marble's rim and Fresnel.
Per level: Floating Gardens now has wind-swept instanced grass on every grass-topped block (density × quality.foliage) ✅. Crystal Depths' "Tron grid" is now sparse, thin engraved channels with flowing pulses ✅ (the grid had a shader bug that lit the whole face). Rain City rain is denser, larger and closer to the camera ✅.

## 2026-10-27 — Soak / leaks
`node tools/soak.mjs --minutes N` cycles all 8 levels with restarts and logs JS heap plus GPU resource counts. The first run grew by 18 geometries and 58 textures per level load. Fixed: the CSM addon left cascade shadow maps alive; the post chain was rebuilt per level (now built once and re-themed); marble inner meshes, plaque textures, mountain texture clones, GLTF props and sky noise were never disposed. Now: setupTheme is leak-free, and a level load leaves 2 textures (open, small). The JS heap stays flat.

## 2026-10-27 — Fuzz
`tests/sim/fuzz-levels.test.ts`: seeded random input on every level, checking for exceptions, non-finite state and escapes past the bounds without a respawn. CI runs 300 s per level (about 6 s total). The full 10,000 s per level (`PRISM_FUZZ_FULL=1`) passed in 95 s.

## 2026-10-27 — 15-minute soak, remaining leaks
`node tools/soak.mjs --minutes 15` (≈100 level loads): JS heap flat at 93 MB, programs flat, but textures grew by 2 per load and geometries by about 0.5 per load. A GL probe (wrapping `createTexture`/`deleteTexture` and recording creation stacks and dimensions per load) found the two textures:
1. **The HDRI sky JPG (6144×1741).** `disposeLevelAssets()` freed it, but the old sky still drew one frame before the new theme replaced it, so three re-uploaded it into a GL texture nobody freed. Fix: `Sky.dispose()` also disposes its backdrop texture.
2. **The PMREM three derives from the marble's reflection cube** (`WebGLCubeUVMaps`). It is freed only by the *texture's* dispose event, and `WebGLCubeRenderTarget.dispose()` doesn't fire that. Fix: `MarbleView.dispose()` also disposes `cubeRT.texture`.
Also: the unused `env.hdr` was still downloaded and decoded on every level load (IBL comes from our own sky capture). It is no longer loaded.

## 2026-10-27 — Art-director review #3 (subagent, all 8 levels), polish pass 2
A fresh-context reviewer looked at all 61 High shots. Verdicts: Golden Causeway passes the store-page bar. Dawn Atelier, Floating Gardens and Clockwork Cathedral are "almost". Red Canyon, Crystal Depths, Rain City and Starfall are "no", and the last three still read as tech demos. Ranked findings, and what was done:
1. **Crystal Depths isn't a cavern** (open sky, blown-out sun, a visibly tiled cloud plane). Done: a roof of overlapping slate rock masses with stalactites, no cloud sea, denser dark-violet fog, the key light moved behind the player (its in-scatter glowed straight ahead). ✅
2. **Rain City: no rain, nothing wet.** Done: rain density ×2.3 with longer, brighter streaks; basalt is wet (wider puddles, roughness ×0.6) and puddles pick up a streaked warm/cool city glow at grazing angles (fake reflection); a real night sky. ✅ Open: neon signs, building detail (ledges, tanks, antennas), steam vents.
3. **Starfall shows no night sky** (washed out on the overcast HDRI). Done: the night HDRI, sky ×0.38, aurora 1.0, a low dusk key light. ✅ Open: a curved planet limb on the horizon.
   *Root cause for 2 and 3:* the sky decode normalizes every HDRI to a similar brightness, so night skies need `envIntensity` around 0.2–0.4.
4. **Faceted low-poly background mountains**: open.
5. **Stretched textures on rock undersides**: open (triplanar).
6. **Cathedral materials** (brick walls, flat walnut, cardboard gear): open.
7. **The marble reflects the same blobs everywhere**: open (check the cube camera's layers and envMap intensity).
8. **Floating Gardens lacks lushness** (no trees, waterfalls or birds): open.
9. **Red Canyon has no enclosing canyon**: open.
10. **Marble floors read as wood grain**: open (a different marble texture, per-tile rotation).

## 2026-10-27 — Shadows and the hero marble (user feedback: "shadows look almost nonexistent", "the ball doesn't look real")
- **Root cause of weak shadows: the sky fill outshone the sun.** The direct-to-ambient ratio on horizontal ground (sunIntensity·1.15·sin(elev) / envIntensity·0.8) was 0.19 on Dawn Atelier (sky fill 4.2 against a 9° sun), about 1.1 on Red Canyon and 1.9 on Floating Gardens. Shadows only remove the direct share, so they all but vanished. Rebalanced to ≥ 2–3: Dawn sun 15°/6.0 with sky 1.1 and exposure 1.15; Red Canyon sun 5.2 with sky 0.95; Gardens sky 0.9; Golden Causeway sky 0.62. **Rule for new levels: keep that ratio ≥ 2 (day).**
- **Floating Gardens was front-lit** (sun behind the chase camera, so shadows hid behind objects). The sun now rakes from the side (azimuth 62°, 24°, warmer).
- **Marble contact shadow**: a tighter core (falloff power 2.6), 3.4 r wide, opacity up to 0.95, so the touch point reads near-black like a real ball.
- **Reflections were never live**: three re-filters a render-target cube used as an envMap only when `texture.needsPMREMUpdate` is set, so every reflective skin sampled the cube as it was at load. That explains review #3's "same blobs everywhere". Now refreshed every 3 frames.
- **New default skin, Wet Steel**: metal with satin roughness under a sharp wet clearcoat with a procedural droplet clearcoat normal map; engraved grooves keep rolling readable. Save v3 moves saves still on the old default (Cat's-Eye) to it. Cat's-Eye stays unlocked.
- Perf after these changes (hidden window 1512×982, Golden Causeway replay, uncapped): High 11.5 ms avg (87 fps), Medium 8.4 ms (119 fps), Low 2.9 ms. No regression.

## 2026-10-27 — Polish pass 3 (review #3 open items)
- **Red Canyon**: new `canyon` scenery: stratified cliff walls swept along the course, with eroded faces, strata ledges, a rim and a plateau beyond. The walls cast shadows and never fold back across the path on tight turns. The course uses natural sandstone instead of brick. Bug found on the way: the right-hand wall's winding was inverted (backface-culled), which made it look like an overhead band.
- **Clockwork Cathedral**: veined stone walls instead of brick; a finer, warmer walnut; polished gear brass. Hazards glow only in their stripes (the bodies were reading as orange plastic).
- **Mountains**: denser rings, noise octaves capped at the mesh resolution (the jagged facets were aliasing), slope shading, and a third far range for aerial depth.
- **Floating Gardens**: blossoming trees (curved trunks, branches, crowns of alpha-tested blossom cards with outward normals, cut-out shadows, wind), waterfalls (an animated streaked sheet that dissolves into the clouds) and a circling flock of birds. All render-only, so physics and replays are untouched.
- **Triplanar mapping** for rock and mossRock removes the zig-zag UV seams on sculpted undersides.
- Perf, Floating Gardens (the heaviest level now): High 12.0 ms avg (83 fps), Medium 8.8 ms (114 fps).

## 2026-10-27 — Grass (user feedback) and art-director review #4
**Grass** ("not dense, doesn't react to the ball"): 6-blade curved clumps at about 4.4× the old blade count on High (0.8 foliage), patchy height and tint fields, dark roots. Blades bend away from the marble and flatten around it, with a reach that grows with speed (`shared.uMarble`). Lambert shading, distance fade (24–40 u), and kept off the reflection cube's layer. Under vsync, fullscreen High, Floating Gardens: 73 fps without grass, 68 with.
**Perf investigation**: the uncapped p95 jump (16 → 30 ms) since the steel ball is a pacing artifact. Average cost is the same for every skin (the glass ball's transmission pass happens to even out the uncapped pipeline). Vsynced, steel and glass measure the same. Vsynced, today's art additions other than grass cost nothing measurable. `tools/perf.mjs` gained `--hide name,…` and `--skin id` for these A/B tests. The marble reflection now re-filters 4×/s.
**Review #4** (fresh subagent, 62 shots): Golden Causeway passes; Dawn, Canyon and Gardens are "almost"; Cathedral, Crystal, Rain City and Starfall are "no". Fixed:
- Red Canyon: the new walls were shading the whole course. Now the sun is at 36° along the canyon, the walls are lower (top 20) with the wider side facing the sun, and the course sits in raking light with crisp wall and chute shadows. ✅
- Cathedral read as an outdoor colonnade: no cloud sea below, dark warm fog (density 0.0045). It's now a dark interior lit through its windows. ✅
- Rain City crushed to black: exposure 0.72 → 1.05, sky fill 0.32, no cloud sea under the city. ✅ (Open: street lights, signs, skyline cards instead of mountains.)
- Marble seams read as a beach ball: dark grooves replaced by one faint machined band. ✅
- Gravity surfaces looked like Tron: light-veined polished stone, dimmer channels, faint cold light in the veins so shaded walls still read. ✅
- Crystals looked like opaque candy: a fake-translucency shader (dark body, glow at grazing angles, glossy). Partial. ✅
- Starfall mountains desaturated. ✅
Open from review #4: cloud-sea blotches and a hard horizon, island slab-on-spike transitions (rock skirts, roots), a planet limb for Starfall, a finish beacon cone, closed pendulum bobs, plaque styling, Rain City streak rain and street lights.

## 2026-10-27 — "Very slow, like 10 fps" (user report)
Reproduced in the packaged app (fullscreen, per-second FPS from launch). The slow part was **loading**: 1–12 fps for 2–3 s around a 3–4 s frozen frame. Golden Causeway spent about 4 s of its 5.3 s load in the main-thread AO bake. Gameplay itself was 66–80 fps fullscreen High, with periodic 20–29 ms frames.
Fixes:
- **AO bake**: chunked, yielding through MessageChannel (setTimeout's 4 ms clamp cost 25%), exact numeric weld keys instead of strings, and results cached in IndexedDB. Cached loads take about 1.2 s (GC was 5.3 s). The first-ever load no longer freezes the screen.
- **Dynamic resolution** (Settings, default on): steers the render scale between 50% and 100% to hold the frame-cap target (60 by default). Fullscreen High, Floating Gardens: 72–106 fps at 82% scale. Ultra, Golden Causeway: 58–74 fps at 50%.
- **FPS counter on by default** (save v4), showing fps and frame ms.
- **Graphics panel (F2, or "Graphics panel" in the pause menu)**: docked right while the game keeps running. Live fps, avg/1%-low ms, render size, draws/tris, frame-time graph; presets; frame cap 30/60/120/max; dynamic resolution; a resolution slider; live switches for shadows, AO, god rays, bloom, clouds, marble reflections, grass, trees/waterfalls/birds, SMAA, grain/lens.
- **Bug found**: the window's navigation guard also blocked `location.reload()`, so changing **Quality** in Settings never took effect until a restart. The guard now allows reloading the app's own page. Preset changes reload straight back into the same level with the panel open.
- E2E 27/27 (new: the panel opens without pausing, switches apply live, a preset change reloads into the level).

## 2026-10-27 — User playtest fixes
Reported by the user after playing; each one now has a test, and the "similar issues" sweep is the new content audit (`tests/unit/audit.test.ts`).
- **Ball reflected only the sky.** Root cause: three's CubeCamera orients its six face cameras only inside `update()`. We render faces manually (the marble reflection, and the sky capture for IBL), so every face looked the same way. Fixed in both places. This also made **all ambient lighting directional** (bright sky above, cloud sea below), which had been flat in every level. Grass is too heavy for the reflection pass, so the reflection camera sees a reflection-only lawn stand-in (layer 4).
- **Reflection lagged 0.5–1 s.** 2 faces per frame on High plus a PMREM re-filter per full cycle: at most 3 frames behind. Measured cost: none (15.0 ms with or without).
- **Gem buried in Red Canyon** (0.10 from the surface), plus two wall gems in Crystal Depths and Starfall at 0.20–0.25: moved out along the surface normal. The audit asserts ≥ 0.32 clearance for every gem.
- **Boost arrows pointed the wrong way**: block pads used world XZ UVs, so the chevrons always pointed +Z. Pad top UVs now run along the push. The audit checks the push against the direction of travel.
- **Trees had no collision**: trees, rock props and lamp posts get hidden colliders from the compiler. Lamp placement moved into the compiler so physics and visuals match. The audit checks every one.
- **Garden stepping stones too hard**: 5×5 stones, 1.5 u gaps, gentler rises. Replay re-recorded at 24.20 s; par times updated.
- **Controls too sensitive**: keyboard steering ramps in over about 0.2 s, like a stick, with a "Steering response" setting. The default mouse sensitivity is 0.75 (save v5 migrates the old default).
- **Locked levels**: an "Unlock all courses" button in level select.
- **Sharp mountain ridges**: soft-abs ridged noise (rounded crests).
- **Clouds**: multiple-scattering approximation (no black cores), billowy tops, a softer horizon. Partial: still soft at 22% resolution. Higher resolution cost too much (61 fps); a temporal-accumulation rework is queued.
E2E 29/29 (new: unlock all, steering ramp). Headless 120 passed.

## 2026-10-27 — Cloud rework
Measured with forced GPU sync, looking down over the cloud sea: clouds cost 2.4 ms (full frame 10.8 vs 8.4 ms off). The softness wasn't resolution: 22% → 40% looked the same.
- **Cheaper march**: the coarse shape (2 fetches) decides empty space, which is strided at 1.6× with no detail fetch; the light march uses 3 single-fetch samples instead of 4 full density samples (12 → 3 fetches per lit sample). Same settings: 2.4 → 0.9 ms.
- **The savings went to looks**: a mid-frequency billow octave (cauliflower lumps), a steeper edge ramp (crisp silhouettes), stronger sun extinction with multi-scatter octaves (lit tops, shaded flanks, no black cores), darker bases; resolution 40% High / 28% Medium / 50% Ultra.
- Net: 2.7 ms on High, about the old cost, with distinct heaped cumulus. Fullscreen play with dynamic resolution: Golden Causeway 74–92 fps, Floating Gardens 85–105 fps.

## 2026-10-28 — Review #5
62 fresh shots of all eight levels (High, 1280×720, `shots/review5`; after-fix shots in `shots/review5b`). Ranked findings and fixes:
1. **Crystal Depths crystals read as matte pastel plastic** (rounded boxes, glow saturating every face). New `crystal` piece: an irregular hexagonal prism with a pointed termination, flat-shaded, solid. The shader now lights each facet to its own depth, with a rim glow; base glow lowered (amethyst 2.4 → 1.1, quartz 1.8 → 0.8) so facets range from deep violet to bright. Golden replay re-recorded (18.25 s, unchanged; par kept). ✅
2. **Red Canyon: grey sky, no canyon floor** (the void under the course was flat haze). New theme `skyTint` grades the sky toward the zenith (blue over the hazy HDRI, also in the IBL). New canyon `floor`: a rippled bed with talus at the wall feet and a darker meandering dry riverbed. ✅
3. **Floating Gardens: a bird flying past the camera filled the screen** as a flat black polygon. Birds shrink away within 8–20 m of the camera. ✅
4. **Rain City: purple mountains behind a city.** New scenery `skyline`: 200 distant towers (one merged mesh) with coarse lit-window lattices that sink into the rain haze with distance. The black blob beside the start camera was an unlit metal water tank: moved ahead onto the roof, concrete finish. ✅
5. **Crystal Depths: a flat lavender disc behind the cavern walls** (the HDRI's below-horizon haze, seen through gaps from high cameras). `skyTint` now grades the whole visible backdrop (a deep night blue here), but not the IBL capture, so the course's light is unchanged (a first try that also tinted the IBL crushed the floor to black). ✅
Open: Starfall's near mountain ring reads as flat dark cut-outs (more haze tried: no visible gain, reverted).
6. **Clockwork Cathedral floor near-black in shade** (cold purple shadows). Fill 0.6 → 0.85 (ground key/fill ratio 3.4, above the 2.0 rule) and warmer, less crushed shadow grading: the walnut now reads with its grain while the window shafts still lead. ✅
Perf (uncapped, full resolution, golden replay, 15 s): Red Canyon 13.21 → 13.29 ms, Rain City 12.53 → 12.37 ms (noise), Crystal Depths 12.48 ms. Headless 120 passed, E2E 29/29.
