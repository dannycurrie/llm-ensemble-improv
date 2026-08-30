/**
 * Register safety. Reactive interval-following rules ("answer a fifth higher")
 * will otherwise transpose the ensemble out of audible range within seconds.
 *
 * Fold, don't clip: octave-shift by ±12 until the pitch sits inside [lo, hi].
 * Folding preserves pitch class, so a runaway "+7" chain bounces around a
 * register instead of flat-lining at the boundary.
 */
export function clampPitch(midi: number, [lo, hi]: [number, number]): number {
  if (!Number.isFinite(midi)) return lo;
  let p = Math.round(midi);
  if (hi - lo < 12) {
    // Range too narrow to fold cleanly — just clamp.
    return Math.max(lo, Math.min(hi, p));
  }
  while (p < lo) p += 12;
  while (p > hi) p -= 12;
  return p;
}

export const GLOBAL_RANGE: [number, number] = [36, 84]; // C2..C6
