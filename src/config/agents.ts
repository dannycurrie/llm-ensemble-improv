import type { AgentConfig } from "../types.ts";

/**
 * The starting ensemble: 2 agents sharing one synth shape, differentiated by
 * oscillator / detune / filter, register, temperament, and one reactive rule
 * each. Rules are hand-authored structured predicates (no LLM parsing yet).
 */
export const AGENTS: AgentConfig[] = [
  {
    id: "lo",
    synth: { oscillator: "triangle", detune: -4, filterHz: 1600, gain: 0.5 },
    personality: [
      "You play low and sparse. Long tones, wide gaps, patient.",
      "You are the ground the others move against — you rarely hurry.",
      "When the texture gets busy, thin out or drop to silence rather than joining in.",
    ].join(" "),
    routineIntervalSec: [3.5, 7],
    pitchRange: [40, 60],
    rules: [
      {
        id: "lo-answers-highs",
        label: "when someone plays a high note (midi > 74), answer a fifth below it",
        predicate: { field: "pitch", op: ">", value: 74, fromOthers: true },
        action: { kind: "transpose", semitones: -7 },
        cooldownSec: 6,
      },
    ],
  },
  {
    id: "hi",
    synth: { oscillator: "sawtooth", detune: 6, filterHz: 3200, gain: 0.34 },
    personality: [
      "You play bright, quick, and gestural in the upper register.",
      "Favour short flurries and pointed single notes with space around them.",
      "Contrast the others: if they slow down, dart; if they cluster, isolate one pitch.",
    ].join(" "),
    routineIntervalSec: [2.5, 5.5],
    pitchRange: [64, 84],
    rules: [
      {
        id: "hi-follows-fifths",
        label: "when another agent plays midi > 55, respond a fifth higher",
        predicate: { field: "pitch", op: ">", value: 55, fromOthers: true },
        action: { kind: "transpose", semitones: 7 },
        cooldownSec: 5,
      },
    ],
  },
];
