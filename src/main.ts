import { XRViewer, type ProductManifest } from './api/XRViewer.js';
import { PRODUCT } from './product/ProductSpec.js';
import { VARIANTS } from './product/Variants.js';

const canvas = document.querySelector<HTMLCanvasElement>('#app');
if (!canvas) throw new Error('canvas #app not found');

const DEMO_PRODUCT: ProductManifest = {
  // BASE_URL keeps the asset path correct under a GitHub Pages sub-path.
  modelUrl: `${import.meta.env.BASE_URL}models/DamagedHelmet.glb`,
  spec: PRODUCT,
  variants: VARIANTS,
};

const forceWebGL = new URLSearchParams(location.search).get('backend') === 'webgl';

const viewer = await XRViewer.create({ canvas, forceWebGL });
await viewer.load(DEMO_PRODUCT);
