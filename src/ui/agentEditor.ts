import type { AgentConfig } from "../types.ts";
import {
  loadAgents,
  saveAgents,
  resetAgents,
  newAgent,
  newRule,
  validateAgents,
} from "../configStore.ts";

const OSCILLATORS = ["sine", "triangle", "sawtooth", "square"] as const;
const FIELDS = ["pitch", "velocity", "duration"] as const;
const OPS = [">", "<", ">=", "<=", "=="] as const;

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) =>
    c === "&" ? "&amp;" : c === "<" ? "&lt;" : c === ">" ? "&gt;" : "&quot;",
  );
}

function opt(values: readonly string[], selected: string): string {
  return values
    .map((v) => `<option ${v === selected ? "selected" : ""}>${v}</option>`)
    .join("");
}

/** Set a dotted path (e.g. "synth.gain", "pitchRange.1") on an object. */
function setPath(obj: unknown, path: string, value: unknown): void {
  const parts = path.split(".");
  let cur = obj as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]] as Record<string, unknown>;
  cur[parts[parts.length - 1]] = value;
}

export class AgentEditor {
  private agents: AgentConfig[] = [];
  private enabled = true;

  constructor(
    private root: HTMLElement,
    private onChange: (agents: AgentConfig[]) => void,
  ) {
    this.agents = loadAgents();
    this.root.addEventListener("input", (e) => this.handleField(e));
    this.root.addEventListener("change", (e) => this.handleField(e));
    this.root.addEventListener("click", (e) => this.handleClick(e));
    this.render();
    this.emit();
  }

  getAgents(): AgentConfig[] {
    return this.agents;
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    this.root
      .querySelectorAll<HTMLElement>("input, select, textarea, button")
      .forEach((el) => ((el as HTMLInputElement).disabled = !on));
  }

  private emit(persist = true): void {
    if (persist) saveAgents(this.agents);
    this.onChange(this.agents);
    this.renderErrors();
  }

  // --- events --------------------------------------------------------

  private handleField(e: Event): void {
    const t = e.target as HTMLElement;
    const path = t.dataset.path;
    if (path == null || t.dataset.agent == null) return;
    const ai = Number(t.dataset.agent);
    const target =
      t.dataset.rule != null ? this.agents[ai].rules[Number(t.dataset.rule)] : this.agents[ai];

    if (path === "action.kind") {
      const kind = (t as HTMLSelectElement).value;
      this.agents[ai].rules[Number(t.dataset.rule)].action =
        kind === "transpose"
          ? { kind: "transpose", semitones: 7 }
          : { kind: "free", hint: "" };
      this.render();
      this.emit();
      return;
    }

    let value: unknown;
    if (t.dataset.type === "number") value = Number((t as HTMLInputElement).value);
    else if (t.dataset.type === "checkbox") value = (t as HTMLInputElement).checked;
    else value = (t as HTMLInputElement).value;

    setPath(target, path, value);
    if (path === "id") this.syncHeader(ai);
    this.emit();
  }

  private handleClick(e: Event): void {
    const btn = (e.target as HTMLElement).closest("button");
    if (!btn || !this.enabled) return;
    const ai = btn.dataset.agent != null ? Number(btn.dataset.agent) : -1;

    switch (btn.dataset.act) {
      case "add-agent":
        this.agents.push(newAgent(this.agents));
        break;
      case "dup-agent": {
        const copy = structuredClone(this.agents[ai]);
        copy.id = `${copy.id}-copy`;
        copy.rules.forEach((r, i) => (r.id = `${copy.id}-r${i}`));
        this.agents.splice(ai + 1, 0, copy);
        break;
      }
      case "del-agent":
        this.agents.splice(ai, 1);
        break;
      case "add-rule":
        this.agents[ai].rules.push(newRule(this.agents[ai].id));
        break;
      case "del-rule":
        this.agents[ai].rules.splice(Number(btn.dataset.rule), 1);
        break;
      case "reset":
        if (!confirm("Discard all edits and restore the built-in ensemble?")) return;
        this.agents = resetAgents(); // also clears storage
        this.render();
        this.emit(false); // leave storage empty so future default changes take effect
        return;
      default:
        return;
    }
    this.render();
    this.emit();
  }

  private syncHeader(ai: number): void {
    const h = this.root.querySelector(`[data-hdr="${ai}"]`);
    if (h) h.textContent = this.headerText(this.agents[ai]);
  }

  private headerText(a: AgentConfig): string {
    return `${a.id || "(unnamed)"} · ${a.rules.length} rule${a.rules.length === 1 ? "" : "s"}`;
  }

  // --- render -------------------------------------------------------

  private render(): void {
    this.root.innerHTML = `
      <div class="ed-bar">
        <button data-act="add-agent">+ Add agent</button>
        <button data-act="reset">Reset to defaults</button>
        <span id="ed-errors"></span>
      </div>
      ${this.agents.map((a, i) => this.renderAgent(a, i)).join("")}
    `;
    if (!this.enabled) this.setEnabled(false);
    this.renderErrors();
  }

  private renderAgent(a: AgentConfig, i: number): string {
    return `
    <details class="ed-agent" open>
      <summary><span data-hdr="${i}">${esc(this.headerText(a))}</span></summary>
      <div class="ed-grid">
        <label>id <input data-agent="${i}" data-path="id" value="${esc(a.id)}" /></label>
        <label>osc
          <select data-agent="${i}" data-path="synth.oscillator">${opt(OSCILLATORS, a.synth.oscillator)}</select>
        </label>
        <label>detune <input type="number" data-type="number" data-agent="${i}" data-path="synth.detune" value="${a.synth.detune}" /></label>
        <label>filter Hz <input type="number" data-type="number" data-agent="${i}" data-path="synth.filterHz" value="${a.synth.filterHz}" /></label>
        <label>gain <input type="number" step="0.05" min="0" max="1" data-type="number" data-agent="${i}" data-path="synth.gain" value="${a.synth.gain}" /></label>
        <label>routine s min <input type="number" step="0.5" data-type="number" data-agent="${i}" data-path="routineIntervalSec.0" value="${a.routineIntervalSec[0]}" /></label>
        <label>routine s max <input type="number" step="0.5" data-type="number" data-agent="${i}" data-path="routineIntervalSec.1" value="${a.routineIntervalSec[1]}" /></label>
        <label>pitch lo <input type="number" data-type="number" data-agent="${i}" data-path="pitchRange.0" value="${a.pitchRange[0]}" /></label>
        <label>pitch hi <input type="number" data-type="number" data-agent="${i}" data-path="pitchRange.1" value="${a.pitchRange[1]}" /></label>
      </div>
      <label class="ed-full">personality
        <textarea rows="3" data-agent="${i}" data-path="personality">${esc(a.personality)}</textarea>
      </label>
      <div class="ed-rules">
        <div class="ed-rules-hd">rules <button data-act="add-rule" data-agent="${i}">+ rule</button></div>
        ${a.rules.map((_, ri) => this.renderRule(i, ri)).join("")}
      </div>
      <div class="ed-agent-actions">
        <button data-act="dup-agent" data-agent="${i}">Duplicate</button>
        <button data-act="del-agent" data-agent="${i}">Remove</button>
      </div>
    </details>`;
  }

  private renderRule(ai: number, ri: number): string {
    const r = this.agents[ai].rules[ri];
    const d = `data-agent="${ai}" data-rule="${ri}"`;
    const actionInput =
      r.action.kind === "transpose"
        ? `<label>semitones <input type="number" data-type="number" ${d} data-path="action.semitones" value="${r.action.semitones}" /></label>`
        : `<label class="ed-full">hint <input ${d} data-path="action.hint" value="${esc(r.action.hint)}" /></label>`;
    return `
    <div class="ed-rule">
      <label class="ed-full">label <input ${d} data-path="label" value="${esc(r.label)}" /></label>
      <div class="ed-grid">
        <label>field <select ${d} data-path="predicate.field">${opt(FIELDS, r.predicate.field)}</select></label>
        <label>op <select ${d} data-path="predicate.op">${opt(OPS, r.predicate.op)}</select></label>
        <label>value <input type="number" data-type="number" ${d} data-path="predicate.value" value="${r.predicate.value}" /></label>
        <label class="ed-chk"><input type="checkbox" data-type="checkbox" ${d} data-path="predicate.fromOthers" ${r.predicate.fromOthers ? "checked" : ""} /> from others only</label>
        <label>action <select ${d} data-path="action.kind">${opt(["transpose", "free"], r.action.kind)}</select></label>
        ${actionInput}
        <label>cooldown s <input type="number" step="0.5" data-type="number" ${d} data-path="cooldownSec" value="${r.cooldownSec}" /></label>
      </div>
      <button data-act="del-rule" data-agent="${ai}" data-rule="${ri}">remove rule</button>
    </div>`;
  }

  private renderErrors(): void {
    const box = this.root.querySelector("#ed-errors");
    if (!box) return;
    const errs = validateAgents(this.agents);
    box.innerHTML = errs.length
      ? `<span class="starved">${errs.length} problem${errs.length === 1 ? "" : "s"}: ${esc(errs[0])}${errs.length > 1 ? " …" : ""}</span>`
      : `<span class="ok">${this.agents.length} agents · valid</span>`;
  }
}
