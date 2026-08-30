import type { SymbolicEvent } from "./types.ts";
import type { Voice } from "./synth.ts";
import { clampPitch, GLOBAL_RANGE } from "./registerSafety.ts";
import { now } from "./audio.ts";

const TICK_MS = 25;
const LOOKAHEAD_SEC = 0.1;

/** Minimal surface the scheduler needs from an agent. */
export interface SchedulerAgent {
  id: string;
  voice: Voice;
  pitchRange: [number, number];
  /**
   * Remove and return all queued events with scheduledTime <= horizon,
   * in time order. The agent keeps the rest of its buffer.
   */
  drainDue(horizon: number): SymbolicEvent[];
}

/**
 * Lookahead scheduler. Runs on a plain setInterval; every ~25ms it schedules
 * any events now due within the next ~100ms directly against the audio clock.
 *
 * It NEVER calls an LLM and NEVER awaits. LLM latency lives entirely in the
 * agent decision loop, which pre-fills the per-agent queues this drains.
 */
export class Scheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private agents: SchedulerAgent[] = [];

  add(agent: SchedulerAgent): void {
    this.agents.push(agent);
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  private tick(): void {
    const horizon = now() + LOOKAHEAD_SEC;
    for (const agent of this.agents) {
      for (const ev of agent.drainDue(horizon)) {
        if (ev.type !== "note" || ev.pitch === null) continue;
        // Defense in depth: clamp again at the last moment, first into the
        // agent's own range, then the hard global range.
        const pitch = clampPitch(
          clampPitch(ev.pitch, agent.pitchRange),
          GLOBAL_RANGE,
        );
        const when = Math.max(ev.scheduledTime, now());
        agent.voice.play(pitch, ev.duration, when, ev.velocity);
      }
    }
  }
}
