// Regression: main.ts must initialise without throwing (a top-level TDZ read of
// `session` from the editor's onChange once broke the whole script, so Start
// never worked). Also check the Start handler runs its validation path.
import { JSDOM } from "jsdom";

const dom = new JSDOM(
  `<!doctype html><body>
    <button id="start"></button><button id="stop" disabled></button>
    <input type="checkbox" id="useReal" /><span id="status">idle</span>
    <div id="editor"></div><div id="debug"></div>
  </body>`,
  { url: "http://localhost/", pretendToBeVisual: true },
);
const g = globalThis as Record<string, unknown>;
g.window = dom.window;
g.document = dom.window.document;
g.navigator ??= dom.window.navigator;
g.localStorage = dom.window.localStorage;
g.alert = () => {};
g.confirm = () => true;
g.structuredClone ??= (v: unknown) => JSON.parse(JSON.stringify(v));

// Seed a broken stored config so the Start handler exercises its validation
// early-return (which must NOT throw) without reaching Tone / AudioContext,
// which jsdom can't provide.
dom.window.localStorage.setItem(
  "llm-ensemble-improv/agents/v1",
  JSON.stringify([
    {
      id: "",
      synth: { oscillator: "sine", detune: 0, filterHz: 2000, gain: 5 },
      personality: "x",
      routineIntervalSec: [0, 0],
      pitchRange: [200, 0],
      rules: [],
    },
  ]),
);

let failed = false;
const check = (cond: unknown, msg: string) => {
  console.log((cond ? "ok: " : "FAIL: ") + msg);
  if (!cond) failed = true;
};

try {
  await import("../src/main.ts");
  check(true, "main.ts initialises without throwing");
} catch (err) {
  check(false, `main.ts threw on import: ${err instanceof Error ? err.message : err}`);
}

const status = dom.window.document.getElementById("status")!;
const start = dom.window.document.getElementById("start")!;

// Editor rendered its toolbar.
check(
  dom.window.document.querySelector('#editor button[data-act="add-agent"]') !== null,
  "editor mounted into #editor",
);

// Start with the broken seeded config: the handler must catch it via
// validation and report it, not throw.
let threw = false;
try {
  start.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  await new Promise((r) => setTimeout(r, 50));
} catch {
  threw = true;
}
check(!threw, "Start handler does not throw on an invalid config");
check(
  status.textContent === "fix editor problems first",
  `Start blocked by validation (status: "${status.textContent}")`,
);

console.log(failed ? "BOOT TESTS FAILED" : "BOOT TESTS OK");
if (failed) process.exitCode = 1;
