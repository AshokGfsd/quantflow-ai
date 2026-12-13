// Pure rules for a press-and-hold confirmation, so they can be tested without a browser.
export const HOLD_MS = 1200;
export function holdProgress(elapsedMs, durationMs = HOLD_MS) {
  if (!Number.isFinite(elapsedMs) || elapsedMs <= 0) return 0;
  return Math.min(1, elapsedMs / durationMs);
}
export function holdDone(elapsedMs, durationMs = HOLD_MS) { return holdProgress(elapsedMs, durationMs) >= 1; }
// Keys that start a hold. Repeats from a held key must not restart it.
export function isHoldKey(e) { return (e.key === ' ' || e.key === 'Enter') && !e.repeat; }
