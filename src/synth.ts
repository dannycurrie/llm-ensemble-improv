import * as Tone from "tone";
import type { SynthParams } from "./types.ts";

/**
 * One instrument voice per agent. MVP: a single monophonic patch shape,
 * varied per agent through SynthParams (oscillator, detune, filter, gain).
 */
export interface Voice {
  /** Play a note. `time` is an absolute audio-clock timestamp. */
  play(midi: number, durationSec: number, time: number, velocity: number): void;
  dispose(): void;
}

export function createVoice(params: SynthParams): Voice {
  const filter = new Tone.Filter({
    type: "lowpass",
    frequency: params.filterHz,
    rolloff: -12,
  });
  const gain = new Tone.Gain(params.gain).toDestination();
  filter.connect(gain);

  const synth = new Tone.Synth({
    oscillator: { type: params.oscillator },
    detune: params.detune,
    envelope: { attack: 0.02, decay: 0.15, sustain: 0.5, release: 0.4 },
  }).connect(filter);

  return {
    play(midi, durationSec, time, velocity) {
      const freq = Tone.Frequency(midi, "midi").toFrequency();
      // triggerAttackRelease is safe to schedule slightly in the future.
      synth.triggerAttackRelease(freq, durationSec, time, velocity);
    },
    dispose() {
      synth.dispose();
      filter.dispose();
      gain.dispose();
    },
  };
}
