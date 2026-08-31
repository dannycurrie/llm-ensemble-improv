import { startAudio, now } from "./audio.ts";
import { createVoice } from "./synth.ts";
import { EventLog } from "./eventLog.ts";
import { Scheduler } from "./scheduler.ts";
import { Agent } from "./agent.ts";
import { RuleWatcher } from "./rules/watcher.ts";
import { DebugView } from "./ui/debugView.ts";
import { AgentEditor } from "./ui/agentEditor.ts";
import { validateAgents } from "./configStore.ts";
import { makeMockDecision } from "./mockAgent.ts";
import { makeRealDecision } from "./llmClient.ts";
import type { AgentConfig } from "./types.ts";

const BRAIN_TICK_MS = 150;
const RENDER_MS = 120;

const startBtn = document.querySelector<HTMLButtonElement>("#start")!;
const stopBtn = document.querySelector<HTMLButtonElement>("#stop")!;
const useReal = document.querySelector<HTMLInputElement>("#useReal")!;
const statusEl = document.querySelector<HTMLSpanElement>("#status")!;
const debugRoot = document.querySelector<HTMLDivElement>("#debug")!;
const editorRoot = document.querySelector<HTMLDivElement>("#editor")!;

const editor = new AgentEditor(editorRoot, () => {
  if (!session) statusEl.textContent = "idle — edits apply on Start";
});

interface Session {
  stop(): void;
}

function startSession(real: boolean, configs: AgentConfig[]): Session {
  const log = new EventLog();
  const scheduler = new Scheduler();
  const decide = real ? makeRealDecision() : makeMockDecision({ latencyMs: 400 });

  const agents = configs.map(
    (config, i) =>
      new Agent({
        config,
        voice: createVoice(config.synth),
        log,
        decide,
        startOffsetSec: i * 0.8 + Math.random() * 0.4, // stagger first decisions
      }),
  );
  for (const a of agents) scheduler.add(a);

  const watcher = new RuleWatcher(agents, log, now);
  const unsubscribe = watcher.start();
  const view = new DebugView(debugRoot, agents, log, now);

  scheduler.start();
  const brain = setInterval(() => {
    const t = now();
    for (const a of agents) a.poll(t);
  }, BRAIN_TICK_MS);
  const render = setInterval(() => view.render(), RENDER_MS);

  statusEl.textContent = `running (${real ? "real LLM" : "mock"}) — ${agents.length} agents`;

  return {
    stop() {
      clearInterval(brain);
      clearInterval(render);
      unsubscribe();
      scheduler.stop();
      for (const a of agents) a.voice.dispose();
      statusEl.textContent = "stopped";
      // Expose the full log for inspection / replay work.
      (window as unknown as Record<string, unknown>).lastLog = log.all();
    },
  };
}

let session: Session | null = null;

startBtn.addEventListener("click", async () => {
  const configs = editor.getAgents();
  const errs = validateAgents(configs);
  if (errs.length) {
    statusEl.textContent = "fix editor problems first";
    alert("Cannot start:\n\n" + errs.join("\n"));
    return;
  }
  await startAudio();
  session?.stop();
  session = startSession(useReal.checked, structuredClone(configs));
  editor.setEnabled(false);
  startBtn.disabled = true;
  stopBtn.disabled = false;
  useReal.disabled = true;
});

stopBtn.addEventListener("click", () => {
  session?.stop();
  session = null;
  editor.setEnabled(true);
  startBtn.disabled = false;
  stopBtn.disabled = true;
  useReal.disabled = false;
});
