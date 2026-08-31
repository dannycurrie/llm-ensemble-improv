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
  {
    id: "mid",
    synth: { oscillator: "square", detune: 0, filterHz: 2400, gain: 0.4 },
    personality: [
      "You play a bright, shimmering texture in the middle register.",
      "Favour short, bright notes with space around them.",
      "Contrast the others: if they slow down, dart; if they cluster, isolate one pitch.",
    ].join(" "),
    routineIntervalSec: [2.5, 5.5],
    pitchRange: [48, 68],
    rules: [
      {
        id: "mid-follows-thirds",
        label: "when another agent plays midi > 45, respond a third higher",
        predicate: { field: "pitch", op: ">", value: 45, fromOthers: true },
        action: { kind: "transpose", semitones: 4 },
        cooldownSec: 5,
      },
    ],
  },
  {
    id: "rhythm",
    synth: { oscillator: "sine", detune: 0, filterHz: 1000, gain: 0.5 },
    personality: [
      "You play a rhythmic texture in the low register.",
      "Favour short, rhythmic notes with space around them.",
      "Contrast the others: if they slow down, dart; if they cluster, isolate one pitch.",
    ].join(" "),
    routineIntervalSec: [2.5, 5.5],
    pitchRange: [40, 60],
    rules: [
      {
        id: "rhythm-follows-rhythm",
        label: "when another agent plays a rhythmic pattern, respond with a rhythmic pattern",
        predicate: { field: "pitch", op: ">", value: 45, fromOthers: true },
        action: { kind: "transpose", semitones: 4 },
        cooldownSec: 5,
      },
    ],
  },
  {
    id: "harmony",
    synth: { oscillator: "sine", detune: 0, filterHz: 1000, gain: 0.5 },
    personality: [
      "You play a harmony texture in the middle register.",
      "Favour short, harmony notes with space around them.",
      "Contrast the others: if they slow down, dart; if they cluster, isolate one pitch.",
    ].join(" "),
    routineIntervalSec: [2.5, 5.5],
    pitchRange: [48, 68],
    rules: [
      {
        id: "harmony-follows-harmony",
        label: "when another agent plays a pattern, respond with a complementary pattern",
        predicate: { field: "pitch", op: ">", value: 45, fromOthers: true },
        action: { kind: "free", hint: "respond with a complementary pattern" },
        cooldownSec: 5,
      },
    ],
  },
  {
    id: "contrarian",
    synth: { oscillator: "sine", detune: 0, filterHz: 1000, gain: 0.5 },
    personality: [
      "You play a contrarian texture in the high register.",
      "Contrast the others: attempt to destabilize the texture.",
    ].join(" "),
    routineIntervalSec: [2.5, 5.5],
    pitchRange: [64, 84],
    rules: [
      {
        id: "contrarian-destabilizes",
        label: "when another agent plays a pattern, destabilize the texture",
        predicate: { field: "pitch", op: ">", value: 45, fromOthers: true },
        action: { kind: "free", hint: "destabilize the texture" },
        cooldownSec: 5,
      },
    ],
  }
];
