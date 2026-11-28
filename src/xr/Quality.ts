export type QualityLevel = 'low' | 'balanced' | 'high';

export const QUALITY_ORDER: readonly QualityLevel[] = ['low', 'balanced', 'high'];

export interface QualityVote {
  level: QualityLevel;
  /** How many consecutive samples have pointed the same way. */
  streak: number;
}

export interface QualityThresholds {
  /** Above this frame time the viewer steps down. 20 ms = 50 fps. */
  down: number;
  /** Below this it steps up. 12 ms = 83 fps, leaving headroom for the step's own cost. */
  up: number;
  /** Samples needed before a change, so a camera sweep doesn't flip the tier. */
  samples: number;
}

export const DEFAULT_THRESHOLDS: QualityThresholds = {
  down: 20,
  up: 12,
  samples: 6,
};

/**
 * One sample of the quality controller.
 *
 * Pure and stateless: the caller keeps the returned streak, which is what makes this
 * predictable and testable. Asymmetric thresholds plus a streak requirement are the
 * hysteresis — without them a scene sitting at 20 ms oscillates every frame.
 */
export function voteQuality(
  state: QualityVote,
  frameMs: number,
  thresholds: QualityThresholds = DEFAULT_THRESHOLDS,
): QualityVote {
  const index = QUALITY_ORDER.indexOf(state.level);
  const wantsUp = frameMs < thresholds.up;
  const wantsDown = frameMs > thresholds.down;

  if (!wantsUp && !wantsDown) return { level: state.level, streak: 0 };
  if (wantsUp && index === QUALITY_ORDER.length - 1) return { level: state.level, streak: 0 };
  if (wantsDown && index === 0) return { level: state.level, streak: 0 };

  const streak = state.streak + 1;
  if (streak < thresholds.samples) return { level: state.level, streak };

  return { level: QUALITY_ORDER[index + (wantsUp ? 1 : -1)]!, streak: 0 };
}

/**
 * Starting tier. WebGL2 is the fallback path precisely on weaker hardware, and a phone that
 * reports 4 GB of RAM is not going to enjoy a 4096 px texture set.
 */
export function initialQuality(
  backend: 'WebGPU' | 'WebGL2',
  deviceMemory?: number,
): QualityLevel {
  if (backend === 'WebGL2') return 'balanced';
  if (deviceMemory !== undefined && deviceMemory <= 4) return 'balanced';
  return 'high';
}

export interface QualitySettings {
  pixelRatio: number;
  textureEdge: number;
  /** XR framebuffer scale, applied before a session starts. */
  arFrameScale: number;
  /** Requested XR frame rate; undefined leaves the device default. */
  arFrameRate?: number;
}

export function settingsFor(level: QualityLevel, devicePixelRatio: number): QualitySettings {
  switch (level) {
    case 'low':
      return { pixelRatio: 1, textureEdge: 1024, arFrameScale: 0.7, arFrameRate: 60 };
    case 'balanced':
      return {
        pixelRatio: Math.min(devicePixelRatio, 1.5),
        textureEdge: 2048,
        arFrameScale: 0.85,
        arFrameRate: 60,
      };
    case 'high':
      return {
        pixelRatio: Math.min(devicePixelRatio, 2),
        textureEdge: 4096,
        arFrameScale: 1,
      };
  }
}
