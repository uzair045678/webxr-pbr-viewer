export interface StatsSample {
  drawCalls: number;
  triangles: number;
}

export interface Stats {
  update(sample: StatsSample): void;
  dispose(): void;
}

const SAMPLE_MS = 500;

function formatCount(value: number): string {
  return value >= 1000 ? `${(value / 1000).toFixed(1)}k` : String(value);
}

/**
 * Hand-rolled FPS/frame-time overlay: no stats.js dependency, two text nodes updated twice
 * a second. Counting every frame would force a layout per frame, which is its own bug.
 */
export function createStats(host: HTMLElement): Stats {
  const element = document.createElement('div');
  element.className = 'stats';

  const timing = document.createElement('div');
  const geometry = document.createElement('div');
  element.append(timing, geometry);
  host.append(element);

  let frames = 0;
  let elapsed = 0;
  let last = performance.now();

  return {
    update(sample) {
      const now = performance.now();
      const delta = now - last;
      last = now;

      frames++;
      elapsed += delta;
      if (elapsed < SAMPLE_MS) return;

      const fps = (frames * 1000) / elapsed;
      timing.textContent = `${fps.toFixed(0)} fps · ${(elapsed / frames).toFixed(1)} ms`;
      geometry.textContent = `${sample.drawCalls} draws · ${formatCount(sample.triangles)} tris`;

      frames = 0;
      elapsed = 0;
    },
    dispose() {
      element.remove();
    },
  };
}
