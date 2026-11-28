// three ships no .d.ts for its WebGPU build, and @types/three only types the core module.
// shortcut: hand-declared surface for the parts we use; drop this once @types/three covers webgpu.
import type * as THREE from 'three';

declare module 'three/webgpu' {
  export * from 'three';

  export class WebGPURenderer extends THREE.WebGLRenderer {
    constructor(parameters?: {
      canvas?: HTMLCanvasElement;
      antialias?: boolean;
      forceWebGL?: boolean;
      multiview?: boolean;
    });
    readonly backend: { isWebGPUBackend?: boolean };
    init(): Promise<void>;
  }

  export class MeshBasicNodeMaterial extends THREE.MeshBasicMaterial {
    colorNode: unknown;
  }
}

declare module 'three/tsl';
