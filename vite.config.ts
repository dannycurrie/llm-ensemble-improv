import { defineConfig, loadEnv, type Plugin } from "vite";
import type { ServerResponse } from "node:http";

/**
 * Serve the /api functions during `npm run dev` so no Vercel CLI is needed
 * locally. In production `vercel build` still picks up api/*.ts as real
 * serverless functions; this plugin only runs in dev.
 */
function apiDev(mode: string): Plugin {
  return {
    name: "api-dev",
    apply: "serve",
    configureServer(server) {
      // Make .env.local values (e.g. ANTHROPIC_API_KEY) visible to the handler.
      const env = loadEnv(mode, process.cwd(), "");
      if (env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY) {
        process.env.ANTHROPIC_API_KEY = env.ANTHROPIC_API_KEY;
      }

      server.middlewares.use("/api/phrase", async (req, res, next) => {
        if (req.method === "OPTIONS") return next();
        try {
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const raw = Buffer.concat(chunks).toString("utf8");
          (req as { body?: unknown }).body = raw ? JSON.parse(raw) : {};
          shimResponse(res);
          const { default: handler } = await server.ssrLoadModule("/api/phrase.ts");
          await (handler as (rq: unknown, rs: unknown) => Promise<void>)(req, res);
        } catch (err) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: err instanceof Error ? err.message : String(err) }));
        }
      });
    },
  };
}

/** Add the Vercel-style res.status().json() helpers connect's res lacks. */
function shimResponse(res: ServerResponse): void {
  const r = res as ServerResponse & {
    status: (code: number) => typeof r;
    json: (body: unknown) => void;
  };
  r.status = (code: number) => {
    r.statusCode = code;
    return r;
  };
  r.json = (body: unknown) => {
    r.setHeader("content-type", "application/json");
    r.end(JSON.stringify(body));
  };
}

export default defineConfig(({ mode }) => ({
  server: { port: 5173 },
  plugins: [apiDev(mode)],
}));
