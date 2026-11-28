import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type * as THREE from 'three';
import type { WebGPURenderer } from 'three/webgpu';

/** Decoder WASM copied from three's examples into public/ so it ships with the site. */
const DECODER_PATH = `${import.meta.env.BASE_URL}decoders/`;

/**
 * One loader that can read the three common compressed glTF flavours:
 * Draco (geometry), meshopt (geometry) and KTX2/Basis (GPU-compressed textures).
 *
 * Decoding runs in Web Workers, so a 20 MB model never blocks the render loop.
 */
export function createGltfLoader(renderer: WebGPURenderer): GLTFLoader {
  const loader = new GLTFLoader();

  const draco = new DRACOLoader().setDecoderPath(`${DECODER_PATH}draco/`);
  draco.setWorkerLimit(Math.max(1, Math.min(4, navigator.hardwareConcurrency ?? 4)));
  loader.setDRACOLoader(draco);

  loader.setMeshoptDecoder(MeshoptDecoder);

  // KTX2Loader reads GPU features off the renderer; it understands the WebGPU backend.
  const ktx2 = new KTX2Loader().setTranscoderPath(`${DECODER_PATH}basis/`);
  ktx2.detectSupport(renderer as unknown as THREE.WebGLRenderer);
  loader.setKTX2Loader(ktx2);

  return loader;
}
