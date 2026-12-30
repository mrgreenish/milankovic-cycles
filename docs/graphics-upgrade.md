# Cinematic orbital graphics

The shared Tour/Lab scene now renders a textured Earth and animated Sun. The UI, keyboard controls, shared URLs, orbital calculations, parameter ranges, and instructional guides are unchanged. Camera angles remain familiar; overview distance now adapts to the panel aspect ratio so the orbit fits narrow desktop columns.

## Rendering

- Earth: one shader pass draws the surface, the clouds and the haze. It uses the satellite color map, packed terrain normals and ocean mask, a Sun reflection broken up by waves, and modern city lights with a glow around the big cities. Pixels skip the maps they cannot show: city lights by day, cloud shadows by night.
- Air: the same scattering formula colours the haze, the blue rim and the red band at sunset. The layer is drawn thicker than the real one so it can be seen.
- Weather: the clouds sit above the ground, with their own shadows and shading, slow differential drift and bounded noise distortion. This is illustrative weather, not a live feed or a climate simulation. Lightning now and then lights up thick cloud on the night side.
- Northern and southern lights: curtains around the magnetic poles, visible only where it is night.
- Sun: animated granulation, darker active regions, limb darkening, a wide corona with streamers, and lightweight prominence ribbons.
- Sky: about 90 bright stars in their real places, 2,600 invented faint ones and the Milky Way, all placed by `space/sky.ts`. The Milky Way never changes, so it is painted once into a 2048×366 texture; each frame only adds the finest detail. The sky stays as it is today when the clock runs; it does not follow the wobble of the axis.
- The sunlight map fades out the aurora and the drifting dust, because it is a chart.
- Local textures: a light set of plain images first, then sharper mipmapped KTX2 maps with WebP fallbacks. A per-renderer reference-counted cache shares maps, retains the current bundle during upgrades, and disposes replaced GPU resources. No third-party imagery requests occur in the browser.
- No full-screen postprocessing, shadow maps, volumetric raymarching, or new runtime dependencies. Panels over the scene use a dense colour instead of `backdrop-filter`, which would blur the canvas again for every frame. Animation updates shader uniforms and object transforms outside React rendering.

`space/StageCanvas.tsx` replaces the `<Canvas>` of React Three Fiber. It registers only the three.js classes the scene uses, so the rest stays out of the bundle. A new JSX element in the scene, such as `<torusGeometry>`, must be added to its `extend` call. `space/useWarmScene.ts` uploads the maps one per frame and compiles the shaders in the background before the scene is shown.

Source credits, geographic limitations, and the reproducible texture pipeline are documented in [the texture README](../public/textures/space/README.md).

## Adaptive quality and resilience

| Tier | Maximum DPR | Render cap | Sharpest surface maps | Decorative detail |
| --- | ---: | ---: | --- | --- |
| Low | 1 | 30 fps | 1K | Fewer sphere segments and stars; no prominences, cloud shadow, terrain relief, aurora, Milky Way or dust |
| Medium | 1.25 | 30 fps | 2K | Terrain relief, cloud shadow, aurora, one prominence |
| Balanced | 1.5 | 30 fps | 2K, with a 4K day map | Same picture as high |
| High | 1.5 | 60 fps, 30 when idle | 2K, with a 4K day map | More sphere segments, three prominences |

Every device first loads the 1K maps, 583 KB of plain images that need no decoder, and shows the scene with them. Sharper maps follow only when the globe is large enough to show the difference: 2K from 512 canvas pixels across and the 4K day map from 1,024. The visible half of the globe spans half of a map, so below 512 pixels a 1K map has a texel for every pixel. Phones, small laptops at normal density and the lab therefore stay on the light set.

Desktop-class devices start at high and the rest at medium. Two-second sampling windows downgrade after sustained pressure and upgrade only after sustained headroom, with warm-up periods and limited upward probes. Resolution remains consistent when controls or views change. Rendering pauses when the canvas is offscreen or the document is hidden; animation deltas are clamped on resume.

The existing poster stays visible until a textured frame has rendered. Reduced motion uses the poster. Unsupported WebGL, shader/context failure, or maps that never arrive also leave the poster and controls usable. Failure of a sharper bundle retains the working textures.

`space/download.ts` fetches the maps. A slow file may take as long as it needs: only 20 seconds without a single byte, on any of the maps, counts as a failure. The same file is then asked for again, three times in all, and the loader waits while the browser is offline. The larger WebP copy replaces a KTX2 file only when that file arrived but cannot be decoded. If the first set still fails, the poster stays and the scene tries again when the browser reports that the connection is back. Analytics counts these as `scene_download_failed` (`part`: `maps` or `code`), apart from `webgl_fallback` for devices that cannot draw the scene.

## Production measurements

### December 30, 2026: light maps first

Both production builds, starting from commit `f277a99`, ran at the same time in Chrome behind a local proxy that hands out the bytes at a fixed rate with 150 ms delay. The time runs from the first request to the first textured frame. Before, a file that took more than 12 seconds was dropped and asked for again as the larger WebP copy.

| Situation | Before | After |
| --- | --- | --- |
| Phone size, 1 Mbps | Scene given up after 31 s | 12.3 s |
| 1440×820 at double density, 1.6 Mbps | 15.6 s | 8.7 s, sharper maps after 18 s |
| Phone size, 0.4 Mbps | Not measured | 29 s |
| Phone size, 1 Mbps, line dead from 8 to 30 s | Not measured | 36 s, without a reload |

A globe that gets the sharper maps downloads the light set as well, about 0.5 MB more than before. Replacing the maps in the visible scene cost no frame longer than 17 ms on an Apple M1 Pro. Screen sizes were emulated; no physical phone was measured.

### December 23, 2026: before and after the realism update

Both production builds ran in turn in the same Chrome with ANGLE Metal, starting from commit `0d117c8`. GPU time is a `EXT_disjoint_timer_query` reading at 2560×1440, high tier. It is the fastest tenth of the frames, the best of three rounds, because the GPU changes its clock speed and the median moves with it.

| Measure | Before | After |
| --- | ---: | ---: |
| Scene JavaScript, gzipped | 284 KB | 237 KB |
| GPU time per frame, title view | 0.87 ms | 0.96 ms |
| GPU time per frame, clock | 0.55 ms | 0.68 ms |
| GPU time per frame, 412×915 phone emulation, medium tier | 0.17 ms | 0.25 ms |
| CPU of the browser's GPU process, clock playing | 20.0% | 15.0% |
| Main thread, clock playing | 17.2% | 18.9% |

The richer scene costs about 0.1 ms more GPU time per frame, out of 16.7 ms at 60 fps. The main-thread difference is within the noise of the runs. No physical phone was measured.

### September 5, 2026

Captured September 5, 2026 against `next start`, Chrome 152.0.7977.76, ANGLE Metal, Apple M1 Pro, Darwin 25.6.0. Each view warmed up for 16 seconds and then ran for 30 seconds, sampled in fifteen two-second windows. Other graphics test sessions were closed during profiling.

| View / CSS viewport | Tier | Canvas pixels | Average fps | Observed fps range | Draw calls | Triangles |
| --- | --- | --- | ---: | --- | ---: | ---: |
| Overview / 1440×1000 | High | 907×1305 | 60.0 | 60.0–60.0 | 13 | 32,078 |
| Earth close-up / 1440×1000 | High | 907×1305 | 60.0 | 60.0–60.0 | 11 | 28,988 |
| Earth close-up / 390×844 | High | 558×503 | 60.0 | 60.0–60.0 | 11 | 28,988 |
| Earth close-up / 390×844 | Forced low | 372×335 | 30.03 | 29.8–30.3 | 11 | 6,476 |

All views settled at five live GPU textures. Average CPU render-submission time was 0.69–1.02 ms; this is **not** a GPU timer measurement. No shader, page, or console errors were captured.

Initial compressed scene imagery, noise, and decoder transferred 1,839,289 bytes (1.84 MB of encoded response bodies). The optional 4K day map adds 671,499 bytes. These figures exclude application JavaScript, fonts, HTML, and HTTP headers. All shipped texture variants, fallbacks, and decoder files occupy about 6 MB on disk; a browser does not request every tier at startup.

Mobile-sized measurements above use the same M1 Pro GPU, not physical phone hardware. WebKit iPhone emulation verifies rendering and behavior, but a real low-end phone thermal/battery benchmark remains unmeasured. FPS figures are capped frame-submission cadence over this short run, not a claim about every device or worst-case GPU latency.

## Verification and reproduction

```sh
npm run check
# In another terminal after the production build:
npm run start -- --hostname 127.0.0.1 --port 3000
npx playwright test e2e/graphics.spec.ts --workers=1
npm run graphics:profile
```

`npm run check` passes lint, TypeScript, all 17 unit tests, and the production build. All 16 graphics tests pass across desktop Chrome and mobile WebKit. They cover all focuses and parameter extremes, both scale modes, reset, format fallback, total/slow asset failure, context loss, reduced-motion changes, offscreen pause/resume, GPU texture replacement, and DPR retention after control changes. All four Tour focuses were also checked at 1440px and 390px widths: each rendered successfully with no page errors.

The existing application suite passes 23 of 26 checks against the production build. Three checks fail outside the changed graphics path:

- Mobile `/sources` accessibility: the horizontally scrollable `.source-table-wrap` is not keyboard-focusable (`scrollable-region-focusable`).
- Malformed Lab URLs fail to normalize to `/lab` in both browsers. Parameter values reset correctly, but the address remains malformed. This reproduces with reduced motion and no WebGL renderer, with no page or network errors.

The Lab URL logic, sources page, and their CSS were not changed by this graphics work. These failures are recorded rather than treating the broader suite as passing.

`graphics:profile` writes screenshots for all four Lab views at desktop/mobile widths and raw measurements to the git-ignored `artifacts/graphics/` directory. Decorative animation is frozen for screenshots only; performance measurements use real animation. The local `comparison.md` includes an untouched baseline capture from `358c831` and the upgraded view. On non-macOS CI, software WebGL is used for correctness checks only; its performance is not representative of hardware rendering.
