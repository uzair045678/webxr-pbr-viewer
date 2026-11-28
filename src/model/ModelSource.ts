export const MAX_MODEL_BYTES = 80 * 1024 * 1024;

export type FileCheck = { ok: true } | { ok: false; message: string };

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} kB`;
  return `${bytes} B`;
}

/**
 * Check a dropped/picked file before handing it to the loader.
 *
 * `.gltf` is rejected on purpose: it references .bin and textures by relative path, which
 * needs multi-file input and URL rewriting. `.glb` is self-contained.
 */
export function validateModelFile(file: File, maxBytes = MAX_MODEL_BYTES): FileCheck {
  if (!file.name.toLowerCase().endsWith('.glb')) {
    return {
      ok: false,
      message: `"${file.name}" is not a .glb. Export the model as binary glTF first — .gltf with separate .bin and textures is not supported.`,
    };
  }
  if (file.size === 0) {
    return { ok: false, message: `"${file.name}" is empty.` };
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      message: `"${file.name}" is ${formatBytes(file.size)}; the limit is ${formatBytes(maxBytes)}. Run "npm run optimize -- <file.glb>" to compress it.`,
    };
  }
  return { ok: true };
}
