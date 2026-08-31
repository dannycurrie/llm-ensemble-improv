import type { AgentConfig, Rule } from "./types.ts";
import { AGENTS as DEFAULT_AGENTS } from "./config/agents.ts";

const KEY = "llm-ensemble-improv/agents/v1";

export { DEFAULT_AGENTS };

function clone<T>(v: T): T {
  return typeof structuredClone === "function"
    ? structuredClone(v)
    : (JSON.parse(JSON.stringify(v)) as T);
}

/** Load the working agent set: from localStorage, else the built-in defaults. */
export function loadAgents(): AgentConfig[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AgentConfig[];
      if (Array.isArray(parsed) && parsed.length) return parsed;
    }
  } catch {
    /* private mode / disabled storage / corrupt value — fall through */
  }
  return clone(DEFAULT_AGENTS);
}

export function saveAgents(agents: AgentConfig[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(agents));
  } catch {
    /* nothing we can do; edits just won't persist this session */
  }
}

/** Forget stored edits and return a fresh copy of the defaults. */
export function resetAgents(): AgentConfig[] {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  return clone(DEFAULT_AGENTS);
}

// --- factories for the editor ----------------------------------------

let seq = 0;
const uid = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newRule(agentId: string): Rule {
  return {
    id: `${agentId || "agent"}-r${uid()}`,
    label: "when another agent plays a high note, answer a fifth higher",
    predicate: { field: "pitch", op: ">", value: 72, fromOthers: true },
    action: { kind: "transpose", semitones: 7 },
    cooldownSec: 5,
  };
}

export function newAgent(existing: AgentConfig[]): AgentConfig {
  let n = existing.length + 1;
  let id = `agent${n}`;
  while (existing.some((a) => a.id === id)) id = `agent${++n}`;
  return {
    id,
    synth: { oscillator: "sine", detune: 0, filterHz: 2000, gain: 0.4 },
    personality:
      "You play sparse, single notes with plenty of space. React to the others, but feel free to contrast, interrupt, or stay silent.",
    routineIntervalSec: [3, 6],
    pitchRange: [48, 72],
    rules: [],
  };
}

// --- validation -----------------------------------------------------

/** Human-readable problems that should block starting a session. */
export function validateAgents(agents: AgentConfig[]): string[] {
  const errs: string[] = [];
  if (!agents.length) errs.push("Add at least one agent.");

  const seen = new Set<string>();
  for (const a of agents) {
    const who = a.id || "(unnamed)";
    if (!a.id.trim()) errs.push("Every agent needs a non-empty id.");
    if (seen.has(a.id)) errs.push(`Duplicate agent id: "${a.id}".`);
    seen.add(a.id);

    const [rmin, rmax] = a.routineIntervalSec;
    if (!(rmin > 0) || !(rmax >= rmin))
      errs.push(`${who}: routine interval must be 0 < min ≤ max.`);

    const [lo, hi] = a.pitchRange;
    if (!(lo >= 0 && hi <= 127 && lo <= hi))
      errs.push(`${who}: pitch range must be 0 ≤ lo ≤ hi ≤ 127.`);

    if (!(a.synth.gain >= 0 && a.synth.gain <= 1))
      errs.push(`${who}: gain must be between 0 and 1.`);

    for (const r of a.rules) {
      if (!Number.isFinite(r.predicate.value))
        errs.push(`${who}: rule "${r.label}" has a non-numeric predicate value.`);
      if (r.action.kind === "transpose" && !Number.isInteger(r.action.semitones))
        errs.push(`${who}: rule "${r.label}" transpose semitones must be a whole number.`);
      if (!(r.cooldownSec >= 0))
        errs.push(`${who}: rule "${r.label}" cooldown must be ≥ 0.`);
    }
  }
  return errs;
}
