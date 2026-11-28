export interface ModelStats {
  /** Bytes on the wire, when the host knows them (a picked File does). */
  bytes: number;
  triangles: number;
  /** Longest edge of the biggest texture, in pixels. */
  maxTextureEdge: number;
}

export interface BudgetLimits {
  bytes: number;
  triangles: number;
  textureEdge: number;
}

export const DEFAULT_LIMITS: BudgetLimits = {
  bytes: 80 * 1024 * 1024,
  triangles: 1_500_000,
  textureEdge: 4096,
};

export interface BudgetReport {
  level: 'ok' | 'warn';
  issues: string[];
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Decide whether a decoded model is within what a phone GPU can reasonably hold.
 *
 * These are budgets, not hard caps: a 3.7 MB file can still be a 400 MB GPU allocation once
 * its textures are decoded, which is why triangles and texture edges matter as much as bytes.
 */
export function checkBudget(stats: ModelStats, limits: BudgetLimits = DEFAULT_LIMITS): BudgetReport {
  const issues: string[] = [];

  if (stats.bytes > limits.bytes) {
    issues.push(`file is ${megabytes(stats.bytes)} (budget ${megabytes(limits.bytes)})`);
  }
  if (stats.triangles > limits.triangles) {
    issues.push(`${Math.round(stats.triangles / 1000)}k triangles (budget ${limits.triangles / 1000}k)`);
  }
  if (stats.maxTextureEdge > limits.textureEdge) {
    issues.push(`largest texture is ${stats.maxTextureEdge}px (budget ${limits.textureEdge}px)`);
  }

  return { level: issues.length > 0 ? 'warn' : 'ok', issues };
}
