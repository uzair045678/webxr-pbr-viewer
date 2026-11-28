import { describe, expect, it } from 'vitest';
import { DEFAULT_LIMITS, checkBudget } from './ModelBudget.js';
import { shouldDownscale } from './TextureCap.js';

describe('checkBudget', () => {
  it('passes a small model', () => {
    const report = checkBudget({ bytes: 3_700_000, triangles: 15_000, maxTextureEdge: 2048 });
    expect(report.level).toBe('ok');
    expect(report.issues).toEqual([]);
  });

  it('reports every exceeded budget, not just the first', () => {
    const report = checkBudget({
      bytes: 120 * 1024 * 1024,
      triangles: 3_000_000,
      maxTextureEdge: 8192,
    });

    expect(report.level).toBe('warn');
    expect(report.issues).toHaveLength(3);
    expect(report.issues.join(' ')).toContain('MB');
    expect(report.issues.join(' ')).toContain('triangles');
    expect(report.issues.join(' ')).toContain('8192px');
  });

  it('does not complain when bytes are unknown', () => {
    const report = checkBudget({ bytes: 0, triangles: 1000, maxTextureEdge: 512 });
    expect(report.level).toBe('ok');
  });

  it('respects custom limits', () => {
    const report = checkBudget(
      { bytes: 0, triangles: 50_000, maxTextureEdge: 1024 },
      { ...DEFAULT_LIMITS, triangles: 10_000 },
    );
    expect(report.level).toBe('warn');
  });
});

describe('shouldDownscale', () => {
  it('is false at or under the cap', () => {
    expect(shouldDownscale(2048, 2048, 2048)).toBe(false);
    expect(shouldDownscale(1024, 512, 2048)).toBe(false);
  });

  it('uses the longest edge, so a panorama is caught', () => {
    expect(shouldDownscale(4096, 256, 2048)).toBe(true);
  });

  it('ignores images with no dimensions yet', () => {
    expect(shouldDownscale(0, 0, 2048)).toBe(false);
  });
});
