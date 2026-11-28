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
  // WebGPURenderer renders both eyes in one pass when the device supports OVR_multiview2.
  // It feature-detects and falls back to a normal stereo pass, so this is safe to always ask for.
  const renderer = new WebGPURenderer({
    canvas,
    antialias: true,
    forceWebGL: options.forceWebGL,
    multiview: true,
  });
  await renderer.init();

  renderer.toneMapping = ACESFilmicToneMapping;

  const backend: BackendName = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
  return { renderer, backend };
}
