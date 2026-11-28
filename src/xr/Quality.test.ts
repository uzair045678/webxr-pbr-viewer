import { describe, expect, it } from 'vitest';
import {
  DEFAULT_THRESHOLDS,
  QUALITY_ORDER,
  initialQuality,
  settingsFor,
  voteQuality,
  type QualityVote,
} from './Quality.js';

function feed(start: QualityVote, frameMs: number, samples: number): QualityVote {
  let state = start;
  for (let i = 0; i < samples; i++) state = voteQuality(state, frameMs);
  return state;
}

describe('voteQuality', () => {
  it('leaves a healthy frame time alone', () => {
    const state = feed({ level: 'balanced', streak: 0 }, 16, 50);
    expect(state.level).toBe('balanced');
    expect(state.streak).toBe(0);
  });

  it('steps down only after the full streak', () => {
    const almost = feed({ level: 'high', streak: 0 }, 25, DEFAULT_THRESHOLDS.samples - 1);
    expect(almost.level).toBe('high');

    const stepped = feed(almost, 25, 1);
    expect(stepped.level).toBe('balanced');
    expect(stepped.streak).toBe(0);
  });

  it('ignores a single slow frame in an otherwise fast run', () => {
    let state: QualityVote = { level: 'high', streak: 0 };
    state = feed(state, 30, 3);
    state = feed(state, 8, 1);
    expect(state.level).toBe('high');
  });

  it('steps back up when there is headroom', () => {
    const state = feed({ level: 'low', streak: 0 }, 8, DEFAULT_THRESHOLDS.samples);
    expect(state.level).toBe('balanced');
  });

  it('never leaves the range', () => {
    expect(feed({ level: 'low', streak: 0 }, 100, 20).level).toBe('low');
    expect(feed({ level: 'high', streak: 0 }, 1, 20).level).toBe('high');
  });

  it('does not flip on a frame time between the thresholds', () => {
    const state = feed({ level: 'balanced', streak: 0 }, 16, 100);
    expect(state.level).toBe('balanced');
  });
});

describe('initialQuality', () => {
  it('gives WebGPU the high tier and WebGL2 the balanced one', () => {
    expect(initialQuality('WebGPU', 8)).toBe('high');
    expect(initialQuality('WebGL2', 8)).toBe('balanced');
  });

  it('downgrades a low-memory device', () => {
    expect(initialQuality('WebGPU', 4)).toBe('balanced');
    expect(initialQuality('WebGPU', 2)).toBe('balanced');
  });
});

describe('settingsFor', () => {
  it('scales every knob with the tier', () => {
    const low = settingsFor('low', 3);
    const balanced = settingsFor('balanced', 3);
    const high = settingsFor('high', 3);

    const ratio = (s: { pixelRatio: number }) => s.pixelRatio;
    const edge = (s: { textureEdge: number }) => s.textureEdge;
    const frame = (s: { arFrameScale: number }) => s.arFrameScale;

    expect(ratio(low)).toBeLessThan(ratio(balanced));
    expect(ratio(balanced)).toBeLessThan(ratio(high));
    expect(edge(low)).toBeLessThan(edge(balanced));
    expect(edge(balanced)).toBeLessThan(edge(high));
    expect(frame(low)).toBeLessThan(frame(high));
  });

  it('caps the pixel ratio instead of following a 3x phone screen', () => {
    expect(settingsFor('high', 3).pixelRatio).toBe(2);
    expect(settingsFor('balanced', 3).pixelRatio).toBe(1.5);
  });

  it('is ordered low < balanced < high', () => {
    expect(QUALITY_ORDER).toEqual(['low', 'balanced', 'high']);
  });
});
