import { describe, expect, it } from 'vitest';
import { MAX_MODEL_BYTES, formatBytes, validateModelFile } from './ModelSource.js';

function glb(bytes = 1024, name = 'model.glb'): File {
  return new File([new Uint8Array(bytes)], name);
}

describe('validateModelFile', () => {
  it('accepts a .glb under the limit', () => {
    expect(validateModelFile(glb()).ok).toBe(true);
  });

  it('is case insensitive about the extension', () => {
    expect(validateModelFile(glb(1024, 'MODEL.GLB')).ok).toBe(true);
  });

  it('rejects .gltf and explains why', () => {
    const result = validateModelFile(glb(1024, 'scene.gltf'));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.message).toContain('.glb');
  });

  it('rejects an empty file', () => {
    expect(validateModelFile(glb(0)).ok).toBe(false);
  });

  it('rejects a file over the byte limit and quotes both sizes', () => {
    const result = validateModelFile(glb(MAX_MODEL_BYTES + 1));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toContain('80.0 MB');
      expect(result.message).toContain('optimize');
    }
  });

  it('honours a custom limit', () => {
    expect(validateModelFile(glb(2000), 1000).ok).toBe(false);
    expect(validateModelFile(glb(500), 1000).ok).toBe(true);
  });
});

describe('formatBytes', () => {
  it('picks a readable unit', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2 kB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});
