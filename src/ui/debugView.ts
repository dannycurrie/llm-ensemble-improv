import type { Agent } from "../agent.ts";
import type { EventLog } from "../eventLog.ts";

const RECENT = 24;

/**
 * Minimal live debug view: per-agent buffer/decision state on the left,
 * a tail of the shared event log on the right. For seeing the machinery,
 * not for polish.
 */
export class DebugView {
  constructor(
    private root: HTMLElement,
    private agents: Agent[],
    private log: EventLog,
    private now: () => number,
  ) {
    this.root.innerHTML = `
      <div class="panel"><h2>agents</h2><div id="dv-agents"></div></div>
      <div class="panel"><h2>shared event log (tail)</h2><div id="dv-log"></div></div>
    `;
  }

  render(): void {
    const t = this.now();
    const agentsEl = this.root.querySelector("#dv-agents")!;
    agentsEl.innerHTML = this.agents
      .map((a) => {
        const s = a.status(t);
        const w = Math.min(60, s.bufferRemainingSec * 12);
        const cls = s.inFlight && s.silent ? "starved" : s.inFlight ? "inflight" : "";
        return `<div class="${cls}">
          <strong>${s.id}</strong>
          buf <span class="bar" style="width:${w}px"></span>
          ${s.bufferRemainingSec.toFixed(1)}s · q${s.queued} · #${s.decisions} · gaps ${s.gaps}
          ${s.inFlight ? "· <span class='inflight'>thinking…</span>" : ""}
          ${s.silent ? "· <span class='starved'>silent</span>" : ""}
          <br><small>${s.lastIntent || "—"}${
            s.lastError ? ` · <span class="starved">err: ${s.lastError}</span>` : ""
          }</small>
        </div>`;
      })
      .join("<hr style='border-color:#2a2a2a'>");

    const rows = this.log
      .all()
      .slice(-RECENT)
      .map((e) => {
        const kind = e.type === "rest" ? "·rest·" : `midi ${e.pitch}`;
        return `<tr>
          <td>${e.scheduledTime.toFixed(2)}</td>
          <td>${e.agentId}</td>
          <td>${kind}</td>
          <td>${e.duration.toFixed(2)}s</td>
          <td>${e.type === "rest" ? "" : e.velocity.toFixed(2)}</td>
          <td>${e.origin}</td>
        </tr>`;
      })
      .reverse()
      .join("");
    this.root.querySelector("#dv-log")!.innerHTML = `
      <table>
        <tr><th>t</th><th>agent</th><th>what</th><th>dur</th><th>vel</th><th>origin</th></tr>
        ${rows}
      </table>
      <small>${this.log.size} events retained</small>`;
  }
}
