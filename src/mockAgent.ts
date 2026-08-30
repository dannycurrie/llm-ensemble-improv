import type { DecisionContext, DecisionFn, PhraseResponse, PhraseStep } from "./types.ts";

/** Small deterministic PRNG (mulberry32) so mock runs are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export interface MockOptions {
  /** Artificial "inference latency" in ms, to exercise buffer under-runs. */
  latencyMs?: number;
  /** Per-agent seed offset; combined with agent id + a call counter. */
  seed?: number;
}

/**
 * A stand-in for the LLM decision. Produces plausible short phrases with no
 * network call, deterministically. Lets the scheduler / queues / trigger
 * system / UI be built and tested for free and reproducibly.
 */
export function makeMockDecision(opts: MockOptions = {}): DecisionFn {
  const latencyMs = opts.latencyMs ?? 350;
  let calls = 0;

  return async (ctx: DecisionContext): Promise<PhraseResponse> => {
    const n = calls++;
    const rng = mulberry32(hashStr(ctx.config.id) ^ (opts.seed ?? 0) ^ n);
    const [lo, hi] = ctx.config.pitchRange;

    // If triggered, center the phrase near the (already transposed) target.
    const center = ctx.trigger
      ? (ctx.trigger.event.pitch ?? (lo + hi) / 2)
      : lo + rng() * (hi - lo);

    const steps: PhraseStep[] = [];
    const count = ctx.trigger ? 2 + Math.floor(rng() * 2) : 2 + Math.floor(rng() * 4);
    for (let i = 0; i < count; i++) {
      if (rng() < 0.18) {
        steps.push({ type: "rest", duration: 0.2 + rng() * 0.6 });
        continue;
      }
      const spread = ctx.trigger ? 4 : 9;
      const pitch = Math.round(center + (rng() - 0.5) * 2 * spread);
      steps.push({
        type: "note",
        pitch,
        duration: 0.25 + rng() * 0.9,
        velocity: 0.4 + rng() * 0.4,
        gapAfter: rng() < 0.3 ? rng() * 0.5 : 0,
      });
    }

    if (latencyMs > 0) await new Promise((r) => setTimeout(r, latencyMs));

    return {
      intent: ctx.trigger ? `react:${ctx.trigger.rule.id}` : `mock#${n}`,
      events: steps,
    };
  };
}
