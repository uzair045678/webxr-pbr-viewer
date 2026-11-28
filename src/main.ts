import { XRViewer, type ProductManifest } from './api/XRViewer.js';
import { validateModelFile } from './model/ModelSource.js';
import { PRODUCT } from './product/ProductSpec.js';
import { VARIANTS } from './product/Variants.js';
import { createArPrompt, type ArPrompt } from './ui/ArPrompt.js';
import type { SharePanel, ShareSource } from './ui/SharePanel.js';
import { createSourceBar } from './ui/SourceBar.js';
import { isARSupported } from './xr/ARSupport.js';

const canvas = document.querySelector<HTMLCanvasElement>('#app');
if (!canvas) throw new Error('canvas #app not found');

/**
 * A startup failure used to leave a blank page with the reason only in the console.
 * Show it, so a crash is visible on the device instead of looking like a broken link.
 */
function showFatal(message: string): void {
  if (document.querySelector('.fatal')) return;
  const card = document.createElement('pre');
  card.className = 'fatal';
  card.textContent = `The viewer failed to start.\n\n${message}\n\n${location.href}`;
  document.body.append(card);
}

window.addEventListener('error', (event) => showFatal(event.message));
window.addEventListener('unhandledrejection', (event) =>
  showFatal(event.reason instanceof Error ? event.reason.message : String(event.reason)),
);

const DEV = import.meta.env.DEV;
const params = new URLSearchParams(location.search);
const forceWebGL = params.get('backend') === 'webgl';

// The phone gets the minimal screen; ?ui=ar previews it on a desktop.
const arFirst = (await isARSupported()) || params.get('ui') === 'ar';

const viewer = await XRViewer.create({
  canvas,
  // WebGPU XR sessions require the "webgpu" session feature, which phones don't reliably
  // grant — three's XRManager then refuses to bind the session. The AR screen therefore uses
  // the WebGL2 backend, where the XR path has no extra requirements. Desktops keep WebGPU.
  forceWebGL: forceWebGL || arFirst,
  chrome: arFirst ? 'ar' : 'full',
  onARStateChange: (active) => {
    if (!arFirst) return;
    arPrompt?.setSessionActive(active);
  },
});

const DEMO_PRODUCT: ProductManifest = {
  // BASE_URL keeps the asset path correct under a GitHub Pages sub-path.
  modelUrl: `${import.meta.env.BASE_URL}models/DamagedHelmet.glb`,
  spec: PRODUCT,
  variants: VARIANTS,
};

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

// Bytes of whatever is on screen, so "Share for AR" can re-upload it without asking again.
let shareSource: ShareSource | null = null;
let currentModel = 'Damaged Helmet';
let arPrompt: ArPrompt | null = null;
let bar: ReturnType<typeof createSourceBar> | null = null;
let sharePanel: SharePanel | null = null;

// Always available: in dev it uploads the model, in production it shows this page's own URL.
async function loadSharePanel(): Promise<SharePanel> {
  const { createSharePanel } = await import('./ui/SharePanel.js');
  return createSharePanel(document.body, {
    upload: DEV,
    getSource: () => getShareSource(),
  });
}

/** Falls back to the demo model's bytes, fetched once and cached. */
async function getShareSource(): Promise<ShareSource | null> {
  if (shareSource) return shareSource;
  shareSource = await fetchDemoSource();
  return shareSource;
}

async function fetchDemoSource(): Promise<ShareSource | null> {
  try {
    // Already downloaded by the viewer, so this comes from the browser cache.
    const response = await fetch(DEMO_PRODUCT.modelUrl);
    if (!response.ok) return null;
    return { bytes: await response.blob(), name: 'DamagedHelmet.glb' };
  } catch {
    return null;
  }
}

async function loadFile(file: File): Promise<void> {
  const check = validateModelFile(file);
  if (!check.ok) {
    bar?.setError(check.message);
    return;
  }

  bar?.setError(null);
  bar?.setProgress(0);
  bar?.setStatus(`Loading ${file.name}…`);

  const url = URL.createObjectURL(file);
  try {
    // No spec: a dropped model is not a product with a SKU and dimensions.
    const result = await viewer.loadModel(
      { modelUrl: url, spec: null, variants: VARIANTS },
      { onProgress: bar?.setProgress, bytes: file.size },
    );

    bar?.setNativeHeight(viewer.nativeHeight);
    shareSource = { bytes: file, name: file.name };
    currentModel = file.name;
    const notes = [`${file.name} · ${viewer.nativeHeight.toFixed(2)} m as authored`];
    notes.push(...result.warnings);
    if (result.cappedTextures > 0) {
      notes.push(`${result.cappedTextures} texture(s) resized before upload`);
    }
    bar?.setStatus(notes.join(' · '));
  } catch (error) {
    // loadModel fetches before it clears, so the previous model is still on screen.
    bar?.setError(`Could not load "${file.name}": ${describe(error)}`);
    bar?.setStatus('Still showing the previous model.');
  } finally {
    URL.revokeObjectURL(url);
    bar?.setProgress(null);
  }
}

interface SharedModel {
  manifest: ProductManifest;
  blob: Blob;
  name: string;
}

/**
 * Dev only. The PC shared a model with the dev server, so this page — which may be the
 * phone — loads that instead of the demo. Same origin, no id, no user-facing URL loading.
 */
async function fetchSharedModel(): Promise<SharedModel | null> {
  if (!DEV) return null;

  try {
    const response = await fetch('/__model', { cache: 'no-store' });
    if (!response.ok) return null;

    const blob = await response.blob();
    if (blob.size === 0) return null;

    // Trust boundary: anything else on this path (a dev-server HTML fallback, a proxy error
    // page) is not a model, and handing it to GLTFLoader produces a confusing parse error.
    if (!response.headers.get('content-type')?.startsWith('model/gltf-binary')) return null;
    const magic = new Uint8Array(await blob.slice(0, 4).arrayBuffer());
    const isGlb = magic[0] === 0x67 && magic[1] === 0x6c && magic[2] === 0x54 && magic[3] === 0x46;
    if (!isGlb) return null;

    return {
      manifest: { modelUrl: URL.createObjectURL(blob), spec: null, variants: VARIANTS },
      blob,
      name: safeDecode(response.headers.get('x-model-name') ?? 'shared.glb'),
    };
  } catch {
    return null;
  }
}

async function start(): Promise<void> {
  const shared = DEV ? await fetchSharedModel() : null;

  if (shared) {
    try {
      const result = await viewer.loadModel(shared.manifest, { bytes: shared.blob.size });
      bar?.setNativeHeight(viewer.nativeHeight);
      shareSource = { bytes: shared.blob, name: shared.name };
      currentModel = shared.name;
      const notes = [`${shared.name} · shared from the PC · ${viewer.nativeHeight.toFixed(2)} m`];
      notes.push(...result.warnings);
      bar?.setStatus(notes.join(' · '));
      return;
    } catch (error) {
      bar?.setError(`Shared model failed to load: ${describe(error)}`);
    } finally {
      URL.revokeObjectURL(shared.manifest.modelUrl);
    }
  }

  await viewer.loadModel(DEMO_PRODUCT);
  bar?.setNativeHeight(viewer.nativeHeight);
  bar?.setStatus('Demo helmet — drop a .glb to load your own');
}

if (arFirst) {
  // Phone: one card over the model. WebXR needs a tap, so this card cannot be skipped.
  arPrompt = createArPrompt(document.body, {
    onEnter: async () => {
      arPrompt?.setError(null);
      try {
        await viewer.startAR();
      } catch (error) {
        const message = describe(error);
        // A second tap can land while the first session is still opening; that is not a failure.
        if (!/already an active/i.test(message)) {
          arPrompt?.setError(`AR could not start: ${message}`);
        }
      }
    },
    // Puts the reticle back so the product can be placed somewhere else.
    onReposition: () => viewer.reposition(),
  });
} else {
  sharePanel = await loadSharePanel();
  bar = createSourceBar(document.body, {
    onFile: (file) => void loadFile(file),
    onHeight: (metres) => viewer.setRealHeight(metres),
    onShare: () => {
      // Both overlays at once would cover the model and each other.
      viewer.showSpecs(false);
      sharePanel?.open();
    },
    shareLabel: DEV ? 'Share for AR' : 'QR code',
  });
}

await start();

if (arPrompt) {
  arPrompt.setModel(currentModel);
  arPrompt.setSessionActive(false);
}
