# agent-improv

Up to 5 independent Claude agents improvising together in real time. Agents emit
symbolic events (MIDI pitch / duration / velocity / relative timing); a Tone.js
synth voice per agent renders them. Agents "hear" each other only through a
shared append-only event log. See `plan.md` for the design.

## Run

```bash
npm install
npm run dev          # mock agents only (no API key needed) — http://localhost:5173
```

Click **Start** (a user gesture is required to unlock audio). Leave "use real
LLM" unchecked to run the deterministic mock ensemble.

### Editing the ensemble

The **ensemble editor** panel edits agents live — synth params, register,
personality, routine cadence, and reactive rules — plus add / duplicate /
remove agents and rules. Edits persist to `localStorage` and take effect on the
next **Start**; **Reset to defaults** restores `src/config/agents.ts`. The
editor is disabled while a session runs.

### Real LLM path

The Anthropic key never touches the browser — calls go through `/api/phrase`,
run by `vercel dev`:

```bash
npm i -g vercel
cp .env.local.example .env.local   # add your ANTHROPIC_API_KEY
vercel dev                          # serves Vite + /api together
```

Then tick "use real LLM" before pressing Start. Model: `claude-haiku-4-5`.

## Test

```bash
npm test        # headless logic + latency-decoupling checks (no audio, no API)
npm run typecheck
```

## Layout

| path | role |
|---|---|
| `src/scheduler.ts` | 25ms lookahead loop; drains per-agent queues → voices. Never awaits. |
| `src/agent.ts` | Per-agent buffered decision loop: routine tick + rule wake, non-blocking. |
| `src/eventLog.ts` | Append-only log; full retention, bounded `windowed()` for prompts. |
| `src/rules/` | Deterministic predicate watcher + transposition; no LLM at performance time. |
| `src/registerSafety.ts` | Octave-folds pitches into range so reactive rules can't run away. |
| `src/mockAgent.ts` / `src/llmClient.ts` | Swappable decision fns (offline vs real). |
| `api/phrase.ts` | Key-holding proxy; structured output via `messages.parse`. |
| `src/config/agents.ts` | The starting ensemble + hand-authored rules (editor defaults). |
| `src/configStore.ts` | localStorage-backed working config: load / save / reset / validate. |
| `src/ui/agentEditor.ts` | Live form editor for agents and rules. |
