import type { DecisionContext, DecisionFn, PhraseResponse, SymbolicEvent } from "./types.ts";

// ---------------------------------------------------------------------------
// Prompt construction (shared by the real LLM path).
// ---------------------------------------------------------------------------

function renderEvent(e: SymbolicEvent, selfId: string): string {
  const who = e.agentId === selfId ? "you" : e.agentId;
  if (e.type === "rest") return `  t=${e.scheduledTime.toFixed(2)} ${who} rest ${e.duration.toFixed(2)}s`;
  return `  t=${e.scheduledTime.toFixed(2)} ${who} note midi=${e.pitch} dur=${e.duration.toFixed(2)}s vel=${e.velocity.toFixed(2)}`;
}

function buildSystem(ctx: DecisionContext): string {
  const { config } = ctx;
  const [lo, hi] = config.pitchRange;
  return [
    `You are "${config.id}", one instrument in a live free-improvisation ensemble.`,
    ``,
    `STYLE:`,
    config.personality,
    ``,
    `You will be shown a short slice of the shared event log (what everyone just`,
    `played). Respond with your next SHORT phrase — roughly 2 to 6 events, about`,
    `2 to 5 seconds of music. Not every phrase needs notes: rests, silence, and`,
    `deliberate contrast with the others are all valid and encouraged. Do not`,
    `simply mirror what you hear.`,
    ``,
    `Pitches are MIDI numbers; keep them roughly within ${lo}-${hi}.`,
    `Durations and gaps are in seconds.`,
  ].join("\n");
}

function buildUser(ctx: DecisionContext): string {
  const lines: string[] = [];
  if (ctx.window.length === 0) {
    lines.push("The ensemble is silent. Begin.");
  } else {
    lines.push("Recent events:");
    for (const e of ctx.window) lines.push(renderEvent(e, ctx.config.id));
  }
  if (ctx.trigger) {
    const t = ctx.trigger.event;
    lines.push("");
    lines.push(
      `TRIGGER: ${ctx.trigger.rule.label}. ` +
        `${t.agentId} just played midi=${t.pitch}. ` +
        (ctx.trigger.rule.action.kind === "transpose"
          ? `Your response should center on midi=${ctx.trigger.event.pitch}` +
            ` (already transposed for you) — decide how to phrase it.`
          : `Hint: ${ctx.trigger.rule.action.hint}`),
    );
  }
  lines.push("");
  lines.push("Give your next phrase.");
  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Real decision — calls the key-holding proxy at /api/phrase.
// ---------------------------------------------------------------------------

export function makeRealDecision(endpoint = "/api/phrase"): DecisionFn {
  return async (ctx: DecisionContext): Promise<PhraseResponse> => {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        system: buildSystem(ctx),
        user: buildUser(ctx),
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      console.error(await res.text());
      throw new Error(`phrase proxy ${res.status}`);
    }
    const data = (await res.json()) as PhraseResponse;
    if (!data || !Array.isArray(data.events)) throw new Error("malformed phrase response");
    return data;
  };
}
