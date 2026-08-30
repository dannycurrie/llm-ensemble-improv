import type { VercelRequest, VercelResponse } from "@vercel/node";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";

// Structured output schema — keeps responses short, fast, reliably parseable.
const PhraseSchema = z.object({
  intent: z.string().max(120).optional(),
  events: z
    .array(
      z.object({
        type: z.enum(["note", "rest"]),
        pitch: z.number().int().min(0).max(127).optional(),
        duration: z.number().min(0.05).max(6),
        velocity: z.number().min(0).max(1).optional(),
        gapAfter: z.number().min(0).max(4).optional(),
      }),
    )
    .min(1)
    .max(8),
});

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "POST only" });
    return;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    res.status(500).json({ error: "ANTHROPIC_API_KEY not set (see .env.local.example)" });
    return;
  }
  const client = new Anthropic(); // reads ANTHROPIC_API_KEY from the environment
  const { system, user } = (req.body ?? {}) as { system?: string; user?: string };
  if (!system || !user) {
    res.status(400).json({ error: "missing system/user" });
    return;
  }

  try {
    const msg = await client.messages.parse({
      model: "claude-haiku-4-5",
      max_tokens: 1024,
      system,
      messages: [{ role: "user", content: user }],
      output_config: { format: zodOutputFormat(PhraseSchema) },
    });

    if (!msg.parsed_output) {
      // Parse failed — let the agent keep its buffer and retry next cycle.
      res.status(503).json({ error: "unparseable phrase" });
      return;
    }
    res.status(200).json(msg.parsed_output);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    res.status(503).json({ error: message });
  }
}
