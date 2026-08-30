# LLM Ensemble Improvisation — MVP Plan

## Context

Greenfield personal side project. Goal: a browser app where independent Claude agents improvise
together in real time. Each agent emits **symbolic** musical events (MIDI pitch, duration,
velocity, relative timing) that drive its own Tone.js synth voice; agents "hear" each other
through a shared append-only symbolic event log, not audio.

The architecture is already decided (see the prompt) and is **not** re-litigated here. The hard
part to prove is **latency-decoupled real-time scheduling + the trigger system**: LLM inference
(hundreds of ms to seconds, variable) must never stall the audio scheduler. Each agent plays from
its own pre-filled event queue; the scheduler only drains queues; an in-flight LLM call never
blocks playback; an agent only goes silent if it fails to requeue before its buffer empties.

Confirmed decisions:
- **LLM proxy**: Vercel serverless function (`/api/phrase`), `vercel dev` for local (serves Vite + API together).
- **Model (real-time phrase calls)**: `claude-haiku-4-5` — fastest/cheapest, fits short structured responses under time pressure.
- **Mock agent mode**: yes — a deterministic fake decision function so the scheduler / queues /
  triggers / UI can be built and tested for free and reproducibly, with no API calls.

Simplifications applied for the MVP (each reversible later):
- **Rules are hand-authored as structured predicates** in `config/agents.ts`. No LLM rule-parser.
  Natural-language → predicate parsing is deferred to M6.
- **2 agents sharing one synth patch** (detuned / filtered differently per agent). A third agent
  and distinct timbres are later config changes.

Kept as-is (user chose not to simplify these): per-agent jittered routine cadence timer; a small
styled live debug view (not just a `<pre>`).

"Done" for the MVP = milestones **M0–M5** below. M6 is optional stretch.

---

## Module structure

```
agent-improv/
  api/
    phrase.ts          Vercel fn: proxy Anthropic Messages API, structured output -> phrase events (haiku)
  src/
    main.ts            Bootstrap; Start button (AudioContext user-gesture); wires everything
    types.ts           SymbolicEvent, PhraseResponse, AgentConfig, Rule, Predicate
    audio.ts           Tone.js init; now() in seconds. No Transport/tempo/bars — timing is raw seconds.
    registerSafety.ts  clampPitch() — octave-reflect a MIDI pitch into a fixed range
    eventLog.ts        Append-only store: full retention + windowed(sinceSec, maxCount) view
    scheduler.ts       25ms lookahead loop; drains per-agent queues ~100ms ahead -> synth voices
    agent.ts           Agent: buffered event queue, jittered routine tick (staggered), wake()
    llmClient.ts       decidePhrase(ctx) -> PhraseResponse; switches real (/api/phrase) vs mock
    mockAgent.ts       Deterministic phrase generator (seeded PRNG)
    synth.ts           One Tone voice factory; per-agent variation via a small params struct
    rules/
      watcher.ts       Runtime: evaluate structured predicates against each new log event (plain code)
      actions.ts       Deterministic transposition (e.g. +7 semitones) + register clamp
    ui/
      debugView.ts     Live per-agent status (buffer depth / in-flight / last intent) + recent events
    config/
      agents.ts        The 2 starting agent definitions (synth params, personality prompt, structured rules)
  index.html  vite.config.ts  package.json  .gitignore
  .env.local             ANTHROPIC_API_KEY  (gitignored)
```

## Key data shapes (`src/types.ts`)

```ts
interface SymbolicEvent {
  id: string; agentId: string;
  scheduledTime: number;              // absolute audio-clock seconds
  type: "note" | "rest";
  pitch: number | null;              // MIDI, null for rest
  duration: number;                  // seconds
  velocity: number;                  // 0..1
  origin: "routine" | "triggered" | "mock";
}

// LLM / mock response — relative timing, converted to absolute at enqueue
interface PhraseResponse {
  intent?: string;                   // short, for debug panel only
  events: { type: "note" | "rest"; pitch?: number; duration: number;
            velocity?: number; gapAfter?: number }[];
}

interface Predicate { field: "pitch" | "velocity" | "duration";
                      op: ">" | "<" | ">=" | "<=" | "=="; value: number; fromOthers: boolean; }
interface Rule { id: string; label: string;      // label = human note, not parsed
                 predicate: Predicate;
                 action: { kind: "transpose"; semitones: number } | { kind: "free"; hint: string };
                 cooldownSec: number; }
interface SynthParams { oscillator: string; detune: number; filterHz: number; }
interface AgentConfig { id: string; synth: SynthParams; personality: string;
                        rules: Rule[];                          // structured, authored by hand
                        routineIntervalSec: [number, number];   // min,max -> jittered
                        pitchRange: [number, number]; }
```

## Core mechanisms

- **Scheduler** (`scheduler.ts`): `setInterval(tick, 25)`. Each tick: `horizon = Tone.now() + 0.1`;
  for each agent queue, shift events with `scheduledTime <= horizon` and call
  `voice.triggerAttackRelease(Tone.Frequency(pitch,"midi"), dur, time, vel)` at the AudioContext
  `time`. Final `clampPitch` guard here too (defense in depth). Never calls the LLM, never awaits.

- **Agent loop** (`agent.ts`): target `bufferAheadSec` (~4–6s) of queued events. Fires
  `llmClient.decidePhrase()` async when (queue below threshold **and** its jittered routine timer
  is due) **or** `wake()` was called — and no call is already in flight. On resolve: convert the
  relative phrase to absolute times anchored at the end of the current queue, `clampPitch` each,
  push to queue + append to event log, re-roll the routine timer. Buffer keeps playing during the
  call; queue running dry before requeue = silence (expected, shown in UI). Routine interval is
  random within `routineIntervalSec`; initial offsets staggered across agents.

- **Event log** (`eventLog.ts`): `append(evt)` keeps everything; `windowed({sinceSec, maxCount})`
  returns the bounded slice that goes into prompts — prompt context never scales with session length.

- **Trigger system**:
  - Rules live as structured `Rule` objects in `config/agents.ts` (no parsing step).
  - *Runtime* (`rules/watcher.ts`): on every new log event, cheaply test it against every agent's
    predicates in plain code (respecting `fromOthers` and per-rule `cooldownSec`). On match →
    `agent.wake(triggerEvent, rule)`.
  - `wake()` sets a targeted prompt referencing the triggering event and requests an out-of-band
    decision ahead of the next routine tick. MVP: appended after the current buffer (queue
    truncation for snappier reaction is a noted tuning knob, not MVP).
  - *Actions* (`rules/actions.ts`): `transpose` interval arithmetic done in code
    (`clampPitch(triggerPitch + semitones, range)`); the LLM only shapes how expressively to play it.

- **Register safety** (`registerSafety.ts`): `clampPitch(midi, [lo,hi])` folds by ±12 until in
  range (octave reflection, not hard clip). Global range e.g. MIDI 36–84; per-agent sub-range in
  `AgentConfig`. Applied at enqueue **and** in the scheduler.

- **`/api/phrase`**: POST `{system, userPrompt, window}` -> `client.messages.parse` with
  `zodOutputFormat(PhraseSchema)`, `model: "claude-haiku-4-5"`, no `thinking`, `max_tokens: 1024`.
  Key from `process.env.ANTHROPIC_API_KEY`. On error/timeout return 503 fast so the agent just
  keeps its buffer and retries next cycle. Fallback if Haiku rejects `output_config.format`:
  ask for JSON in the prompt and `JSON.parse` with a try/catch.

## Build order & milestones

| # | Milestone | Proves / "done" when |
|---|-----------|----------------------|
| **M0** | Scaffold: Vite+TS, `tone`, `@anthropic-ai/sdk`, `zod`; `.gitignore`; `git init`; `/api/phrase` returns a canned phrase | `vercel dev` serves the page and the stub API together |
| **M1** | `audio.ts`, `synth.ts` (1 voice), `scheduler.ts` draining a hand-filled queue; `registerSafety.ts` | A hardcoded event queue plays in time; out-of-range pitches get folded in |
| **M2** | `eventLog.ts`; `agent.ts` (buffered queue, jittered staggered tick); `mockAgent.ts`; `llmClient` mock branch; `config/agents.ts` (2 agents) | 2 mock agents free-run concurrently, log grows, windowed view bounded. Artificially delaying one agent's decision → it plays its buffer out, goes silent, then recovers |
| **M3** | `ui/debugView.ts` | Live per-agent buffer depth / now-playing / call-in-flight + recent events |
| **M4** | `/api/phrase` real (haiku + structured output); `llmClient` real branch; mock/real toggle | Real Claude agents improvise with **no scheduler stutter**; underruns only on genuine requeue miss |
| **M5** | `rules/watcher.ts`; `rules/actions.ts`; wire `wake()`; one hand-authored rule per agent | "Pitch > 72 from another agent → respond a fifth higher" fires within a tick of the trigger; transposition exact; register clamp holds the ensemble in range over minutes |
| **M6** *(stretch)* | NL→predicate rule parser; tune cadences/personalities (prompts inviting contrast, interruption, silence); 3rd agent + distinct timbres; deterministic replay-from-log; deploy to Vercel | — |

Check in with the user at the end of **M2**, **M4**, and **M5**.

## Reuse / notes

- Tone.js provides synth voices and `triggerAttackRelease(freq, dur, time, vel)` against the
  AudioContext clock (`Tone.now()`) — do **not** hand-roll WebAudio scheduling, and don't pull in
  `Tone.Transport` (no tempo grid needed; timing is raw seconds).
- Anthropic SDK: `client.messages.parse` + `zodOutputFormat` (from `@anthropic-ai/sdk/helpers/zod`).
  Model string exactly `claude-haiku-4-5` (no date suffix). Omit `thinking` on Haiku.
- Personality prompts must actively encourage divergence (contrast / rests / interruption) —
  LLM ensembles converge toward mirroring by default.

## Verification (end to end)

1. `npm i` then `vercel dev`; open the local URL.
2. Click **Start** (required user gesture for AudioContext). Mock mode: 2 voices play staggered,
   overlapping phrases; debug panel shows the log growing and buffer depth oscillating as agents requeue.
3. Flip to real mode. Listen ~2 min: audio stays rhythmically steady (no stutter/glitch) even
   though LLM calls take 1–2s; the only acceptable silence is an agent whose buffer emptied before
   its next phrase returned, and it recovers on the following cycle.
4. Trigger test: use a debug "inject event" control (or a seeded mock) to emit a note above the
   watched threshold; confirm the target agent gets an out-of-band phrase referencing it within
   ~1 tick, a fifth higher, and that sustained triggering does not walk the ensemble out of MIDI 36–84.
5. Inspect: full event log retained (not just the window) and dumpable/replayable from logged
   params with no LLM calls.
6. Cost sanity: `/api/phrase` uses `claude-haiku-4-5`, `max_tokens` ~1024.
