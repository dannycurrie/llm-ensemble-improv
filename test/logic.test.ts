// Headless logic smoke test: no Tone, no browser. Fake clock + fake voice.
import { EventLog } from "../src/eventLog.ts";
import { Agent } from "../src/agent.ts";
import { RuleWatcher } from "../src/rules/watcher.ts";
import { makeMockDecision } from "../src/mockAgent.ts";
import { AGENTS } from "../src/config/agents.ts";

let clock = 1000;
const now = () => clock;

const log = new EventLog();
const fakeVoice = () => ({ play() {}, dispose() {} });
const decide = makeMockDecision({ latencyMs: 0 });

const agents = AGENTS.map(
  (config, i) =>
    new Agent({ config, voice: fakeVoice(), log, decide, startOffsetSec: i * 0.5 }),
);

new RuleWatcher(agents, log, now).start();

for (let step = 0; step < 800; step++) {
  clock += 0.05;
  for (const a of agents) a.poll(now());
  const horizon = now() + 0.1;
  for (const a of agents) a.drainDue(horizon);
  await new Promise((r) => setTimeout(r, 0));
}

const all = log.all();
const byAgent: Record<string, number> = {};
const byOrigin: Record<string, number> = {};
for (const e of all) {
  byAgent[e.agentId] = (byAgent[e.agentId] ?? 0) + 1;
  byOrigin[e.origin] = (byOrigin[e.origin] ?? 0) + 1;
}
console.log("total events:", all.length);
console.log("by agent:", byAgent);
console.log("by origin:", byOrigin);

const w = log.windowed(now(), 12, 40);
console.log(
  "window size (<=40):",
  w.length,
  "span:",
  (w.at(-1)!.scheduledTime - w[0].scheduledTime).toFixed(1) + "s",
);

const oob = all.filter((e) => e.pitch !== null && (e.pitch < 36 || e.pitch > 84));
console.log("out-of-range pitches:", oob.length);
console.log("triggered events:", byOrigin["triggered"] ?? 0);

const firstTrig = all.find((e) => e.origin === "triggered" && e.pitch !== null);
if (firstTrig) console.log("sample triggered note midi:", firstTrig.pitch, "by", firstTrig.agentId);

console.log(
  oob.length === 0 && all.length > 20 && (byOrigin["triggered"] ?? 0) > 0
    ? "SMOKE OK"
    : "SMOKE FAIL",
);
