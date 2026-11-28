import { XRViewer, type ProductManifest } from './api/XRViewer.js';
import { validateModelFile } from './model/ModelSource.js';
import { PRODUCT } from './product/ProductSpec.js';
import { VARIANTS } from './product/Variants.js';
import { createSourceBar } from './ui/SourceBar.js';

const canvas = document.querySelector<HTMLCanvasElement>('#app');
if (!canvas) throw new Error('canvas #app not found');

const forceWebGL = new URLSearchParams(location.search).get('backend') === 'webgl';
const viewer = await XRViewer.create({ canvas, forceWebGL });

const DEMO_PRODUCT: ProductManifest = {
  // BASE_URL keeps the asset path correct under a GitHub Pages sub-path.
  modelUrl: `${import.meta.env.BASE_URL}models/DamagedHelmet.glb`,
  spec: PRODUCT,
  variants: VARIANTS,
};

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

const bar = createSourceBar(document.body, {
  onFile: (file) => void loadFile(file),
  onHeight: (metres) => viewer.setRealHeight(metres),
});

async function loadFile(file: File): Promise<void> {
  const check = validateModelFile(file);
  if (!check.ok) {
    bar.setError(check.message);
    return;
  }

  bar.setError(null);
  bar.setProgress(0);
  bar.setStatus(`Loading ${file.name}…`);

  const url = URL.createObjectURL(file);
  try {
    // No spec: a dropped model is not a product with a SKU and dimensions.
    const result = await viewer.loadModel(
      { modelUrl: url, spec: null, variants: VARIANTS },
      { onProgress: bar.setProgress, bytes: file.size },
    );

    bar.setNativeHeight(viewer.nativeHeight);
    const notes = [`${file.name} · ${viewer.nativeHeight.toFixed(2)} m as authored`];
    notes.push(...result.warnings);
    if (result.cappedTextures > 0) {
      notes.push(`${result.cappedTextures} texture(s) resized before upload`);
    }
    bar.setStatus(notes.join(' · '));
  } catch (error) {
    // loadModel fetches before it clears, so the previous model is still on screen.
    bar.setError(`Could not load "${file.name}": ${describe(error)}`);
    bar.setStatus('Still showing the previous model.');
  } finally {
    URL.revokeObjectURL(url);
    bar.setProgress(null);
  }
}

await viewer.loadModel(DEMO_PRODUCT);
bar.setNativeHeight(viewer.nativeHeight);
bar.setStatus('Demo helmet — drop a .glb to load your own');
