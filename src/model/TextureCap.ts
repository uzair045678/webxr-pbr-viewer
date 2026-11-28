import type * as THREE from 'three';

/** Should a texture be resized to fit `maxEdge`? Pure, so it is easy to test. */
export function shouldDownscale(width: number, height: number, maxEdge: number): boolean {
  return width > 0 && height > 0 && Math.max(width, height) > maxEdge;
}

/**
 * Resample an oversized texture through a canvas.
 *
 * Decoded RGBA8 is what eats VRAM: a 4096² texture is 64 MB (85 MB with mips) no matter how
 * small the JPEG was. Halving the edge quarters that. KTX2 textures are already GPU-compressed,
 * so they are left alone.
 */
export function capTexture(texture: THREE.Texture, maxEdge: number): boolean {
  if ((texture as THREE.Texture & { isCompressedTexture?: boolean }).isCompressedTexture) return false;

  const image = texture.image as { width?: number; height?: number } | null | undefined;
  const width = image?.width ?? 0;
  const height = image?.height ?? 0;
  if (!image || !shouldDownscale(width, height, maxEdge)) return false;

  const scale = maxEdge / Math.max(width, height);
  const targetWidth = Math.max(1, Math.round(width * scale));
  const targetHeight = Math.max(1, Math.round(height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (!context) return false;

  try {
    context.drawImage(image as CanvasImageSource, 0, 0, targetWidth, targetHeight);
  } catch {
    // Cross-origin images would taint the canvas; leave the texture as it is.
    return false;
  }

  texture.image = canvas;
  texture.needsUpdate = true;
  return true;
}
