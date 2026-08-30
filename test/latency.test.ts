// Underrun + recovery, paced in REAL time (mock latency and the clock share a
// timebase, like the real app). Scenario A: latency < buffer -> steady.
// Scenario B: latency > buffer -> goes silent, then recovers.
import { EventLog } from "../src/eventLog.ts";
import { Agent } from "../src/agent.ts";
import { makeMockDecision } from "../src/mockAgent.ts";
import type { AgentConfig } from "../src/types.ts";

// A continuous player: routine timer is effectively always ready, so the
// decision fires as soon as the buffer drops below the ahead-target. This
// isolates the latency-decoupling property from cadence/rest design.
const CONTINUOUS: AgentConfig = {
  id: "cont",
  synth: { oscillator: "sine", detune: 0, filterHz: 2000, gain: 0.4 },
  personality: "continuous",
  routineIntervalSec: [0.4, 1.0],
  pitchRange: [48, 72],
  rules: [],
};

async function scenario(name: string, latencyMs: number, seconds: number) {
  const log = new EventLog();
  const now = () => performance.now() / 1000;
  const agent = new Agent({
    config: CONTINUOUS,
    voice: { play() {}, dispose() {} },
    log,
    decide: makeMockDecision({ latencyMs }),
    startOffsetSec: 0,
  });

  let notes = 0;
  let samples = 0;
  let silentSamples = 0;
  let decisionsHalfway = 0;
  const start = now();
  const end = start + seconds;
  while (now() < end) {
    agent.poll(now());
    for (const ev of agent.drainDue(now() + 0.1)) if (ev.type === "note") notes++;
    const s = agent.status(now());
    samples++;
    if (s.silent) silentSamples++;
    if (now() - start >= seconds / 2 && decisionsHalfway === 0) decisionsHalfway = s.decisions;
    await new Promise((r) => setTimeout(r, 25));
  }
  const s = agent.status(now());
  console.log(
    `${name}: latency=${latencyMs}ms decisions=${s.decisions} ` +
      `(${decisionsHalfway} by halfway) notes=${notes} ` +
      `gaps=${s.gaps} silent=${((silentSamples / samples) * 100).toFixed(0)}%`,
  );
  return { decisions: s.decisions, decisionsHalfway, notes, gaps: s.gaps };
}

// A: latency (1.2s) < buffer target (3.5s) -> decisions beat the buffer, ~no underruns.
const a = await scenario("A steady", 1200, 24);
// B: latency (6s) > everything -> audible gaps EXPECTED, but the loop must keep
//    making progress (decisions keep completing, second half like the first) and
//    never deadlock.
const b = await scenario("B slow  ", 6000, 36);

const ok =
  a.decisions >= 3 && a.notes > 8 && a.gaps <= 2 &&
  b.decisions >= 3 && b.decisions > b.decisionsHalfway && b.notes > 6;
console.log(ok ? "LATENCY-DECOUPLING OK" : "FAIL");
