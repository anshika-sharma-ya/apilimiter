// Demo API for `apilimiter bench`. No Express needed: the middleware works with node:http.
//   node examples/server.ts                         -> limited (LIMIT requests/min per client, default 100)
//   RATELIMIT_DISABLED=1 node examples/server.ts    -> same server, limiter off (the "before" run)
//   REDIS_URL=redis://localhost:6379 node examples/server.ts -> shared Redis store
import { createServer } from "node:http";
import { rateLimit, RedisStore, MemoryStore } from "apilimiter-express";

const store = process.env.REDIS_URL ? new RedisStore(new (await import("ioredis")).Redis(process.env.REDIS_URL)) : new MemoryStore();
const limiter = rateLimit({ limit: Number(process.env.LIMIT ?? 100), windowMs: 60_000, store });
const port = Number(process.env.PORT ?? 3000);

createServer((req, res) => {
  limiter(req, res, () => {
    res.setHeader("Content-Type", "application/json");
    res.end('{"ok":true}');
  });
}).listen(port, "127.0.0.1", () => console.log(`demo API on http://127.0.0.1:${port} (${process.env.RATELIMIT_DISABLED === "1" ? "limiter OFF" : `limit ${process.env.LIMIT ?? 100}/min`}, ${process.env.REDIS_URL ? "redis" : "memory"} store)`));
