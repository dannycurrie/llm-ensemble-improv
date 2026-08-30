import type { RuleAction } from "../types.ts";
import { clampPitch } from "../registerSafety.ts";

/**
 * Deterministic part of a reactive response: the interval arithmetic.
 * Returns the MIDI pitch the agent's response should be centred on, or null
 * when the action isn't a fixed transposition (the LLM handles it freely).
 */
export function transposeTarget(
  triggerPitch: number | null,
  action: RuleAction,
  range: [number, number],
): number | null {
  if (action.kind !== "transpose" || triggerPitch === null) return null;
  return clampPitch(triggerPitch + action.semitones, range);
}
