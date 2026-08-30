import type { SymbolicEvent } from "./types.ts";

/**
 * Shared, append-only symbolic event log — the only channel through which
 * agents "hear" each other.
 *
 * - Full history is retained forever (for inspection / deterministic replay).
 * - The LLM only ever sees `windowed(...)`, a slice bounded by time AND count,
 *   so prompt size never grows with session length.
 */
export class EventLog {
  private events: SymbolicEvent[] = [];
  private listeners = new Set<(e: SymbolicEvent) => void>();

  append(event: SymbolicEvent): void {
    this.events.push(event);
    for (const l of this.listeners) l(event);
  }

  /** Subscribe to every newly appended event (used by the rule watcher). */
  onAppend(fn: (e: SymbolicEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /**
   * Bounded recent slice for prompt context.
   * @param nowSec   current audio-clock time
   * @param sinceSec look-back window in seconds
   * @param maxCount hard cap on returned events (most recent kept)
   */
  windowed(nowSec: number, sinceSec: number, maxCount: number): SymbolicEvent[] {
    const cutoff = nowSec - sinceSec;
    const recent = this.events.filter((e) => e.scheduledTime >= cutoff);
    return recent.slice(-maxCount);
  }

  /** Full retained history — for inspection / replay, never for prompts. */
  all(): readonly SymbolicEvent[] {
    return this.events;
  }

  get size(): number {
    return this.events.length;
  }
}
