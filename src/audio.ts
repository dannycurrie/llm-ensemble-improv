import * as Tone from "tone";

/**
 * Audio clock. We deliberately do NOT use Tone.Transport — there is no tempo
 * grid in free improvisation. Everything is scheduled against raw seconds on
 * the AudioContext clock via Tone.now().
 */

let started = false;

/** Must be called from a user gesture (click) to unlock the AudioContext. */
export async function startAudio(): Promise<void> {
  if (started) return;
  await Tone.start();
  started = true;
}

export function isAudioStarted(): boolean {
  return started;
}

/** Current audio-clock time in seconds. */
export function now(): number {
  return Tone.now();
}
