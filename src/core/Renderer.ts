import { ACESFilmicToneMapping } from 'three';
import { WebGPURenderer } from 'three/webgpu';

export type BackendName = 'WebGPU' | 'WebGL2';

export interface RendererHandle {
  renderer: WebGPURenderer;
  backend: BackendName;
}

export interface RendererOptions {
  forceWebGL?: boolean;
}

export async function createRenderer(
  canvas: HTMLCanvasElement,
  options: RendererOptions = {},
): Promise<RendererHandle> {
  // WebGPURenderer swaps in its WebGL2 backend by itself when WebGPU is unavailable.
  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL: options.forceWebGL,
  });
  await renderer.init();

  renderer.toneMapping = ACESFilmicToneMapping;

  const backend: BackendName = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  return { renderer, backend };
}
