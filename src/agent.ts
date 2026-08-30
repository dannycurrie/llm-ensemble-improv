import type {
  AgentConfig,
  DecisionContext,
  DecisionFn,
  PhraseResponse,
  Rule,
  SymbolicEvent,
} from "./types.ts";
import type { Voice } from "./synth.ts";
import type { SchedulerAgent } from "./scheduler.ts";
import type { EventLog } from "./eventLog.ts";
import { clampPitch, GLOBAL_RANGE } from "./registerSafety.ts";
import { transposeTarget } from "./rules/actions.ts";

const WINDOW_SEC = 12;
const WINDOW_MAX = 40;
const BUFFER_AHEAD_SEC = 3.5; // decide again once the queue drops below this
const START_GAP_SEC = 0.15; // small gap before a freshly-decided phrase

let eventSeq = 0;
const nextId = () => `e${(eventSeq++).toString(36)}`;

export interface AgentStatus {
  id: string;
  queued: number;
  bufferRemainingSec: number;
  inFlight: boolean;
  /** Nothing is sounding right now (buffer empty). Normal for a sparse part. */
  silent: boolean;
  /** Times a new phrase began *after* the buffer had already fallen silent —
   *  deliberate rests between phrases and decision-latency lag both count.
   *  Lower = denser playing; tune via routineIntervalSec vs phrase length. */
  gaps: number;
  lastIntent: string;
  decisions: number;
  lastError: string;
}

/**
 * One improvising agent. Owns a time-sorted event queue that the scheduler
 * drains. Its decision loop (LLM or mock) runs async and NEVER blocks the
 * scheduler: while a call is in flight the agent keeps playing whatever is
 * already queued, and only falls silent if the queue empties first.
 */
export class Agent implements SchedulerAgent {
  readonly id: string;
  readonly voice: Voice;
  readonly config: AgentConfig;

  private queue: SymbolicEvent[] = [];
  private log: EventLog;
  private decide: DecisionFn;

  private armed = false;
  private nextRoutineAt = 0;
  private startOffsetSec: number;
  private inFlight = false;
  private pendingTrigger: { event: SymbolicEvent; rule: Rule } | null = null;
  private ruleLastFired = new Map<string, number>();

  private lastIntent = "";
  private lastError = "";
  private decisions = 0;
  private gaps = 0;
  private lastNoteEndTime = 0;

  constructor(opts: {
    config: AgentConfig;
    voice: Voice;
    log: EventLog;
    decide: DecisionFn;
    startOffsetSec?: number;
  }) {
    this.config = opts.config;
    this.id = opts.config.id;
    this.voice = opts.voice;
    this.log = opts.log;
    this.decide = opts.decide;
    this.startOffsetSec = opts.startOffsetSec ?? 0;
  }

  get pitchRange(): [number, number] {
    return this.config.pitchRange;
  }

  // --- scheduler interface ---------------------------------------------

  drainDue(horizon: number): SymbolicEvent[] {
    const due: SymbolicEvent[] = [];
    while (this.queue.length && this.queue[0].scheduledTime <= horizon) {
      due.push(this.queue.shift()!);
    }
    return due;
  }

  // --- rule wake ------------------------------------------------------

  /** Called by the watcher when one of this agent's predicates matches. */
  wake(event: SymbolicEvent, rule: Rule, nowSec: number): void {
    const last = this.ruleLastFired.get(rule.id) ?? -Infinity;
    if (nowSec - last < rule.cooldownSec) return;
    this.ruleLastFired.set(rule.id, nowSec);
    // Newest trigger wins if several land before the loop picks it up.
    this.pendingTrigger = { event, rule };
  }

  // --- decision loop -------------------------------------------------

  private queueEndTime(nowSec: number): number {
    if (!this.queue.length) return nowSec;
    const last = this.queue[this.queue.length - 1];
    return last.scheduledTime + last.duration;
  }

  private rollRoutineTimer(nowSec: number): void {
    const [min, max] = this.config.routineIntervalSec;
    this.nextRoutineAt = nowSec + min + Math.random() * (max - min);
  }

  /** Called on a slow "brain tick" (~150ms) by the host. */
  poll(nowSec: number): void {
    if (!this.armed) {
      this.armed = true;
      this.nextRoutineAt = nowSec + this.startOffsetSec;
    }

    if (this.inFlight) return;

    const triggered = this.pendingTrigger !== null;
    const bufferRemaining = this.queueEndTime(nowSec) - nowSec;
    const routineDue =
      nowSec >= this.nextRoutineAt && bufferRemaining < BUFFER_AHEAD_SEC;

    if (!triggered && !routineDue) return;

    const trigger = this.pendingTrigger;
    this.pendingTrigger = null;
    this.inFlight = true;
    this.rollRoutineTimer(nowSec);

    const startTime = Math.max(this.queueEndTime(nowSec), nowSec) + START_GAP_SEC;

    // Deterministic interval arithmetic for transpose rules — the decision
    // fn only shapes expression, not the interval.
    let targetPitch: number | null = null;
    let ctxTrigger: DecisionContext["trigger"];
    if (trigger) {
      targetPitch = transposeTarget(
        trigger.event.pitch,
        trigger.rule.action,
        this.config.pitchRange,
      );
      ctxTrigger = {
        rule: trigger.rule,
        event:
          targetPitch !== null
            ? { ...trigger.event, pitch: targetPitch }
            : trigger.event,
      };
    }

    const ctx: DecisionContext = {
      config: this.config,
      window: this.log.windowed(nowSec, WINDOW_SEC, WINDOW_MAX),
      startTime,
      trigger: ctxTrigger,
    };

    void this.runDecision(ctx, startTime, targetPitch);
  }

  private async runDecision(
    ctx: DecisionContext,
    startTime: number,
    targetPitch: number | null,
  ): Promise<void> {
    try {
      const phrase = await this.decide(ctx);
      this.applyPhrase(phrase, startTime, targetPitch, ctx.trigger !== undefined);
      this.lastIntent = phrase.intent ?? "";
      this.lastError = "";
      this.decisions++;
    } catch (err) {
      // Keep playing the existing buffer; try again next cycle.
      this.lastError = err instanceof Error ? err.message : String(err);
    } finally {
      this.inFlight = false;
    }
  }

  private applyPhrase(
    phrase: PhraseResponse,
    startTime: number,
    targetPitch: number | null,
    triggered: boolean,
  ): void {
    const notes = phrase.events.filter(
      (s) => s.type === "note" && typeof s.pitch === "number",
    );

    // Re-center a transpose response so its first note lands exactly on the
    // deterministically-computed target, preserving the phrase's own contour.
    let delta = 0;
    if (targetPitch !== null && notes.length > 0) {
      delta = targetPitch - (notes[0].pitch as number);
    }

    let t = startTime;
    const origin: SymbolicEvent["origin"] = triggered ? "triggered" : "routine";

    // Silence between the previous note and this phrase (rest + latency lag).
    if (this.lastNoteEndTime > 0 && startTime > this.lastNoteEndTime + 0.15) {
      this.gaps++;
    }

    if (targetPitch !== null && notes.length === 0) {
      // Triggered but the decision returned no notes — guarantee a response.
      this.enqueue({
        id: nextId(),
        agentId: this.id,
        scheduledTime: t,
        type: "note",
        pitch: clampPitch(targetPitch, this.config.pitchRange),
        duration: 0.5,
        velocity: 0.6,
        origin,
      });
      return;
    }

    for (const step of phrase.events) {
      const dur = Math.max(0.05, step.duration || 0.3);
      if (step.type === "note" && typeof step.pitch === "number") {
        const pitch = clampPitch(
          clampPitch(step.pitch + delta, this.config.pitchRange),
          GLOBAL_RANGE,
        );
        this.enqueue({
          id: nextId(),
          agentId: this.id,
          scheduledTime: t,
          type: "note",
          pitch,
          duration: dur,
          velocity: Math.min(1, Math.max(0.05, step.velocity ?? 0.6)),
          origin,
        });
      } else {
        this.enqueue({
          id: nextId(),
          agentId: this.id,
          scheduledTime: t,
          type: "rest",
          pitch: null,
          duration: dur,
          velocity: 0,
          origin,
        });
      }
      t += dur + Math.max(0, step.gapAfter ?? 0);
    }
  }

  private enqueue(ev: SymbolicEvent): void {
    this.queue.push(ev); // always chronologically after the current tail
    if (ev.type === "note") {
      this.lastNoteEndTime = Math.max(
        this.lastNoteEndTime,
        ev.scheduledTime + ev.duration,
      );
    }
    this.log.append(ev);
  }

  status(nowSec: number): AgentStatus {
    const remaining = Math.max(0, this.queueEndTime(nowSec) - nowSec);
    return {
      id: this.id,
      queued: this.queue.length,
      bufferRemainingSec: remaining,
      inFlight: this.inFlight,
      silent: remaining < 0.05 && this.armed,
      gaps: this.gaps,
      lastIntent: this.lastIntent,
      decisions: this.decisions,
      lastError: this.lastError,
    };
  }
}
