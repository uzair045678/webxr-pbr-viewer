# webxr-pbr-viewer

A product viewer for the web: PBR shading written by hand in TSL, runs on WebGPU with a
WebGL2 fallback, loads any `.glb` you drop on it, and places it on a real surface in AR at
true scale.

Built as a learning project, but structured like a library: `main.ts` is a bootstrap on top
of the typed `XRViewer` API.

**Live:** https://uzair045678.github.io/webxr-pbr-viewer/ — a PC gets the 3D viewer; a phone
gets the same page plus the **Enter AR** button, because Pages is HTTPS and WebXR needs a
secure context. The model bar's **QR code** button hands the address to the phone.

Deploying? Every push to `main` runs the CI suite and publishes `dist/` to GitHub Pages.

## Stack

Vite · strict TypeScript · three.js (node/WebGPU build) · Vitest · Playwright.
No UI framework, no backend, no state library.

## Run

```bash
npm install
npm run dev              # http://localhost:5173
npm run dev -- --host    # expose on the LAN (needed to open it on a phone)
```

`?backend=webgl` forces the WebGL2 backend, so the fallback path can be tested on a machine
that has WebGPU.

Drop a `.glb` on the page or use the picker. `.gltf` with external `.bin`/textures is
rejected on purpose: it needs multi-file input and path rewriting.

## Test AR on a phone

The model is on your PC, but AR needs a phone — and WebXR only runs in a **secure context**
(`https://`, or `localhost`). A plain `http://192.168.x.x` page will silently have no AR
button at all.

```bash
npm run dev                                   # terminal 1
cloudflared tunnel --url http://localhost:5173  # terminal 2, note the https://…trycloudflare.com URL
```

1. Open http://localhost:5173 on the PC and drop your `.glb` on the page (or pick it).
2. Click **Share for AR**, paste the tunnel URL, click **Share**.
3. The popup shows the link and a QR code of it — scan it with Chrome on Android
   (not a camera app that opens another browser).
4. The phone loads that model. Set the real height, then tap **Enter AR**.

The QR carries only the page URL — a `.glb` is megabytes, a QR code is kilobytes. The model
travels PC → dev server → phone over the same origin.

No model picked yet? The demo helmet is shareable too, so you can test the whole AR path
before touching a file.

Caveats:

- `server.allowedHosts: true` in `vite.config.ts` is what lets the tunnel's `Host` header
  through; Vite rejects unknown hosts by default. It is dev-only, but while it runs any
  hostname can reach your dev server.
- **A quick tunnel is public.** Anyone with the URL can fetch the shared model. Don't use
  this with confidential assets.
- The tunnel hostname changes every run, so regenerate the QR each session.
- The shared model lives in server memory: restarting `npm run dev` clears it.
- No tunnel? USB port forwarding (`chrome://inspect` → Port forwarding → 5173) makes
  `localhost:5173` work on the phone, and the QR can encode `http://localhost:5173/`.

## Compress a model

```bash
npm run optimize -- model.glb out/model.optimized.glb
npm run optimize -- model.glb out/model.ktx2.glb --ktx2   # native gltfpack only
```

`-cc` (meshopt geometry compression) is always applied; the viewer decodes it at runtime.
`--ktx2` needs a gltfpack build with BasisU — the npm/WASM build does not have it, so texture
compression currently requires the native binary from
[meshoptimizer releases](https://github.com/zeux/meshoptimizer/releases).

Geometry compression barely helps texture-heavy files: BoomBox.glb went 10.12 MB → 9.97 MB
(2%). Textures, not triangles, are the weight — which is exactly why KTX2 matters.

## Test

```bash
npm run typecheck        # tsc --noEmit
npm test                 # Vitest: framing, scene graph, model validation, quality controller
npm run test:e2e         # Playwright against a dev server on :4173
```

## Deploy

`.github/workflows/deploy.yml` publishes `dist/` to GitHub Pages on every push to `main`.
Project Pages live under a sub-path, so `vite.config.ts` reads `BASE_PATH`:

```bash
BASE_PATH=/webxr-pbr-viewer/ npm run build
```

## Layout

```
src/api/XRViewer.ts        public API: create, loadModel, setVariant, setRealHeight, startAR
src/core/Renderer.ts       WebGPURenderer (multiview), WebGL2 backend, detection
src/core/PBR.ts            metal-rough BRDF in TSL (GGX, Smith, Schlick) + procedural IBL
src/model/                 file validation, decoder setup, budgets, texture capping
src/scene/Framing.ts       FOV-aware camera framing (pure, unit tested)
src/scene/SceneGraph.ts    mesh traversal, material grouping, root-local bounds
src/product/               ProductSpec, Variants, SpecPanel
src/ui/                    HUD, source bar, share panel, stats overlay (no stats.js)
src/xr/ARSession.ts        raw WebXR: reference spaces, hit-test, select, teardown
src/xr/Quality.ts          adaptive quality controller (pure, unit tested)
```

## Performance behaviour

- **Adaptive quality.** Frame time is sampled every frame; six consecutive samples over 20 ms
  step the tier down, six under 12 ms step it back up. Tiers change pixel ratio, texture
  budget and the XR framebuffer scale. Frame times are clamped at 250 ms so a load stall or a
  backgrounded tab cannot demote the tier permanently.
- **Lazy hit-testing.** AR stops raycasting against the room once the product is placed.
  "Move" puts the reticle back.
- **Multiview.** Requested from the renderer; three enables it only when `OVR_multiview2`
  exists, so it degrades to a normal stereo pass.
- **Texture budget.** Oversized textures are resampled through a canvas before upload
  (decoded RGBA8 is the real VRAM cost). KTX2 textures are skipped — they are already
  GPU-compressed.

## Known limits

- **AR is verified on desktop only.** Session negotiation, the capability gate and the spec
  panel are exercised by Playwright; hit-test placement has never run on a phone.
  `immersive-ar` needs HTTPS, except on `localhost` — use USB port forwarding.
- **Draco and KTX2 decoding are wired but not tested with a real compressed asset**;
  meshopt decoding is tested (see the BoomBox figure above).
- The IBL is a procedural sky approximation, not a prefiltered environment map.
- Anchors are requested but not used, so a placed model can drift as you walk.
- One ~930 kB chunk (mostly three.js).

## Assets

`public/models/DamagedHelmet.glb` is the Khronos glTF sample asset (CC BY 4.0,
Microsoft / Khronos Group). The Draco/meshopt/KTX2 decoders ship with three.js (MIT); the
bundler emits their WASM next to the app chunk, so they load under any base path.
