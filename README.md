# webxr-pbr-viewer

A product viewer for the web: PBR shading written by hand in TSL, runs on WebGPU with a
WebGL2 fallback, and places the product on a real surface in AR at true scale.

Built as a learning project, but structured like a library: `main.ts` is a five-line
bootstrap on top of the typed `XRViewer` API.

## Stack

Vite · strict TypeScript · three.js (node/WebGPU build) · Vitest · Playwright.
No UI framework, no backend, no state library.

## Run

```bash
npm install
npm run dev              # http://localhost:5173
npm run dev -- --host    # expose on the LAN (needed to open it on a phone)
```

`?backend=webgl` forces the WebGL2 backend, so the fallback path can be tested on a
machine that has WebGPU.

## Test

```bash
npm run typecheck        # tsc --noEmit
npm test                 # Vitest: framing math, scene-graph traversal
npm run test:e2e         # Playwright against a dev server on :4173
```

## Deploy

`.github/workflows/deploy.yml` publishes `dist/` to GitHub Pages on every push to `main`.
The project must live under a sub-path there, so `vite.config.ts` reads `BASE_PATH`:

```bash
BASE_PATH=/webxr-pbr-viewer/ npm run build
```

## Layout

```
src/api/XRViewer.ts        public API: create, load, setVariant, startAR, dispose
src/core/Renderer.ts       WebGPURenderer + backend detection
src/core/PBR.ts            metal-rough BRDF in TSL (GGX, Smith, Schlick) + procedural IBL
src/scene/Framing.ts       FOV-aware camera framing (pure, unit tested)
src/scene/SceneGraph.ts    mesh traversal, material swap, root-local bounds
src/product/               ProductSpec, Variants, SpecPanel
src/ui/                    HUD, stats overlay (no stats.js)
src/xr/ARSession.ts        raw WebXR: reference spaces, hit-test, select, teardown
```

## Known limits

- **AR is verified on desktop only.** Session negotiation, the capability gate and the
  spec panel are exercised by Playwright; hit-test placement has never run on a phone.
  `immersive-ar` needs HTTPS, except on `localhost` — use USB port forwarding.
- The IBL is a procedural sky approximation, not a prefiltered environment map.
- Anchors are requested but not used, so placement can drift as you walk.
- The bundle is one ~900 kB chunk (mostly three.js).

## Assets

`public/models/DamagedHelmet.glb` is the Khronos glTF sample asset (CC BY 4.0,
Microsoft / Khronos Group).
