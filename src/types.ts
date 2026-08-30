// ---------------------------------------------------------------------------
// Shared symbolic-music types. Agents never touch audio — they emit these.
// ---------------------------------------------------------------------------

/** One realised musical event, with an absolute time on the audio clock. */
export interface SymbolicEvent {
  id: string;
  agentId: string;
  /** Absolute time in seconds on the Tone/AudioContext clock. */
  scheduledTime: number;
  type: "note" | "rest";
  /** MIDI note number, or null for a rest. */
  pitch: number | null;
  /** Seconds. */
  duration: number;
  /** 0..1 */
  velocity: number;
  origin: "routine" | "triggered" | "mock";
}

/** A single step inside a phrase, with timing relative to the previous step. */
export interface PhraseStep {
  type: "note" | "rest";
  pitch?: number;
  duration: number;
  velocity?: number;
  /** Extra silence (seconds) to insert after this step before the next one. */
  gapAfter?: number;
}

/** What an agent's decision (LLM or mock) returns: a short buffered phrase. */
export interface PhraseResponse {
  /** One short line describing the musical intent — debug panel only. */
  intent?: string;
  events: PhraseStep[];
}

// ---- Reactive rules ------------------------------------------------------

export type PredicateField = "pitch" | "velocity" | "duration";
export type PredicateOp = ">" | "<" | ">=" | "<=" | "==";

export interface Predicate {
  field: PredicateField;
  op: PredicateOp;
  value: number;
  /** If true, only events from *other* agents can trigger this rule. */
  fromOthers: boolean;
}

export type RuleAction =
  | { kind: "transpose"; semitones: number }
  | { kind: "free"; hint: string };

export interface Rule {
  id: string;
  /** Human-readable note; not machine-parsed. */
  label: string;
  predicate: Predicate;
  action: RuleAction;
  /** Minimum seconds between successive fires of this rule. */
  cooldownSec: number;
}

// ---- Agent configuration ----------------------------------------------

export interface SynthParams {
  oscillator: "sine" | "triangle" | "sawtooth" | "square";
  /** Cents of detune applied to the whole voice. */
  detune: number;
  /** Low-pass filter cutoff in Hz. */
  filterHz: number;
  /** Output gain, 0..1. */
  gain: number;
}

export interface AgentConfig {
  id: string;
  synth: SynthParams;
  /** Free-text personality / style prompt fed to the LLM. */
  personality: string;
  rules: Rule[];
  /** [min, max] seconds between routine decision ticks (jittered per cycle). */
  routineIntervalSec: [number, number];
  /** Inclusive MIDI range this agent's pitches are folded into. */
  pitchRange: [number, number];
}

/** Context handed to a decision function for one phrase. */
export interface DecisionContext {
  config: AgentConfig;
  /** Windowed slice of the shared log (recent events, bounded). */
  window: SymbolicEvent[];
  /** Absolute time the new phrase will start at. */
  startTime: number;
  /** Set when this decision was triggered out-of-band by a rule. */
  trigger?: { event: SymbolicEvent; rule: Rule };
}

export type DecisionFn = (ctx: DecisionContext) => Promise<PhraseResponse>;
