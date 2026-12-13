let staticReportDepth = 0;

/**
 * Returns true while executing inside a static HTML/PDF report render pass.
 */
export function isStaticReportMode(): boolean {
  return staticReportDepth > 0;
}

/**
 * Runs `fn` with static report mode enabled, safely restoring the previous
 * state even if `fn` throws.
 */
export function runInStaticReportMode<T>(fn: () => T): T {
  staticReportDepth += 1;
  try {
    return fn();
  } finally {
    staticReportDepth -= 1;
  }
}
