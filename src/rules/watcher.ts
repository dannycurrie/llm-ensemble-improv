import type { Predicate, SymbolicEvent } from "../types.ts";
import type { Agent } from "../agent.ts";
import type { EventLog } from "../eventLog.ts";

function fieldValue(e: SymbolicEvent, field: Predicate["field"]): number | null {
  if (field === "pitch") return e.pitch;
  if (field === "velocity") return e.velocity;
  return e.duration;
}

function compare(a: number, op: Predicate["op"], b: number): boolean {
  switch (op) {
    case ">": return a > b;
    case "<": return a < b;
    case ">=": return a >= b;
    case "<=": return a <= b;
    case "==": return a === b;
  }
}

export function predicateMatches(
  pred: Predicate,
  event: SymbolicEvent,
  selfId: string,
): boolean {
  if (pred.fromOthers && event.agentId === selfId) return false;
  const v = fieldValue(event, pred.field);
  if (v === null) return false;
  return compare(v, pred.op, pred.value);
}

/**
 * Cheap deterministic trigger detection: no LLM. On every newly-logged event,
 * test it against every agent's structured predicates in plain code and wake
 * the agent's decision loop on a match (cooldown enforced inside wake()).
 */
export class RuleWatcher {
  constructor(
    private agents: Agent[],
    private log: EventLog,
    private now: () => number,
  ) {}

  start(): () => void {
    return this.log.onAppend((event) => {
      const t = this.now();
      for (const agent of this.agents) {
        for (const rule of agent.config.rules) {
          if (predicateMatches(rule.predicate, event, agent.id)) {
            agent.wake(event, rule, t);
          }
        }
      }
    });
  }
}
