import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { Hono } from "hono";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

export const app = new Hono();

app.get("/api/health", (c) => {
  return c.json({ ok: true });
});

const isMain =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isMain) {
  const port = Number(process.env.PORT ?? 3001);
  serve(
    {
      fetch: app.fetch,
      port,
    },
    (info) => {
      console.log(`Server listening on http://127.0.0.1:${info.port}`);
    },
  );
}
