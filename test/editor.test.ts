// Editor wiring test under jsdom: field edits mutate the model + persist,
// add/remove agents and rules work, action kind reshapes, validation blocks.
import { JSDOM } from "jsdom";

const dom = new JSDOM("<!doctype html><body><div id='editor'></div></body>", {
  url: "http://localhost/",
});
const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.localStorage = dom.window.localStorage;
g.confirm = () => true;
g.alert = () => {};
g.structuredClone ??= (v: unknown) => JSON.parse(JSON.stringify(v));

const { AgentEditor } = await import("../src/ui/agentEditor.ts");
const { DEFAULT_AGENTS } = await import("../src/configStore.ts");

const root = dom.window.document.getElementById("editor")!;
let latest: unknown[] = [];
const editor = new AgentEditor(root as unknown as HTMLElement, (a) => (latest = a));

const q = <T extends Element>(sel: string) => root.querySelector(sel) as T;
const fire = (el: Element, type: string) =>
  el.dispatchEvent(new dom.window.Event(type, { bubbles: true }));

function assert(cond: unknown, msg: string) {
  if (!cond) {
    console.error("FAIL:", msg);
    process.exitCode = 1;
  } else console.log("ok:", msg);
}

// starts from defaults
assert(latest.length === DEFAULT_AGENTS.length, "seeds from defaults");

// edit a text field (agent 0 id)
const idInput = q<HTMLInputElement>('input[data-agent="0"][data-path="id"]');
idInput.value = "bass";
fire(idInput, "input");
assert((editor.getAgents()[0] as { id: string }).id === "bass", "id edit lands on model");
assert(
  JSON.parse(dom.window.localStorage.getItem("llm-ensemble-improv/agents/v1")!)[0].id === "bass",
  "id edit persisted to localStorage",
);

// edit a nested number (synth.gain)
const gain = q<HTMLInputElement>('input[data-agent="0"][data-path="synth.gain"]');
gain.value = "0.7";
fire(gain, "input");
assert((editor.getAgents()[0] as { synth: { gain: number } }).synth.gain === 0.7, "nested number edit");

// edit an array index (pitchRange.1)
const hi = q<HTMLInputElement>('input[data-agent="0"][data-path="pitchRange.1"]');
hi.value = "77";
fire(hi, "input");
assert((editor.getAgents()[0] as { pitchRange: number[] }).pitchRange[1] === 77, "array-index edit");

// add an agent
const before = editor.getAgents().length;
q<HTMLButtonElement>('button[data-act="add-agent"]').click();
assert(editor.getAgents().length === before + 1, "add agent");
const ids = new Set(editor.getAgents().map((a) => (a as { id: string }).id));
assert(ids.size === editor.getAgents().length, "added agent has a unique id");

// add a rule to the new agent, then flip its action kind
const newIdx = editor.getAgents().length - 1;
q<HTMLButtonElement>(`button[data-act="add-rule"][data-agent="${newIdx}"]`).click();
assert((editor.getAgents()[newIdx] as { rules: unknown[] }).rules.length === 1, "add rule");
const kind = q<HTMLSelectElement>(
  `select[data-agent="${newIdx}"][data-rule="0"][data-path="action.kind"]`,
);
kind.value = "free";
fire(kind, "change");
assert(
  (editor.getAgents()[newIdx] as { rules: { action: { kind: string } }[] }).rules[0].action.kind ===
    "free",
  "action kind reshapes to free",
);
assert(
  "hint" in (editor.getAgents()[newIdx] as { rules: { action: object }[] }).rules[0].action,
  "free action has a hint field",
);

// remove that agent
q<HTMLButtonElement>(`button[data-act="del-agent"][data-agent="${newIdx}"]`).click();
assert(editor.getAgents().length === before, "remove agent");

// validation surfaces a duplicate id
const { validateAgents } = await import("../src/configStore.ts");
const dupe = structuredClone(editor.getAgents());
dupe[1].id = dupe[0].id;
assert(validateAgents(dupe).some((e) => /Duplicate/.test(e)), "validation catches duplicate id");

// reset
q<HTMLButtonElement>('button[data-act="reset"]').click();
assert(
  editor.getAgents().length === DEFAULT_AGENTS.length &&
    (editor.getAgents()[0] as { id: string }).id === DEFAULT_AGENTS[0].id,
  "reset restores defaults",
);
assert(
  dom.window.localStorage.getItem("llm-ensemble-improv/agents/v1") === null,
  "reset clears localStorage",
);

console.log(process.exitCode ? "EDITOR TESTS FAILED" : "EDITOR TESTS OK");
