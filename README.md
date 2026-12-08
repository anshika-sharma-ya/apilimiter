# APILimiter

Rate limiting for Express APIs, plus a tool that finds the routes you forgot to protect. Built to be used by developers directly and by AI coding agents (Claude Code, Codex, Antigravity) through skills.

## Packages

| Package | What it is |
|---|---|
| `packages/limiter` (`apilimiter`) | Token-bucket middleware. Redis-backed and atomic, so 500 simultaneous requests against a limit of 100 let exactly 100 through. |
| `packages/core` | Route scanner used by the CLI (and later the skills and MCP server). |
| `packages/cli` (`apilimiter`) | `apilimiter audit [path] [--json]`: lists unprotected routes by risk, exits 1 on high risk (usable in CI). |

## Use the limiter

```js
import { rateLimit, RedisStore, presets } from "apilimiter";
import { Redis } from "ioredis";

app.set("trust proxy", 1); // behind one proxy/load balancer
app.use(rateLimit({ ...presets.api, store: new RedisStore(new Redis()) }));
app.post("/login", rateLimit({ ...presets.auth, store: new RedisStore(new Redis()) }), login);
```

Presets: `auth` (5/min, never fails open), `api` (100/min), `strict` (20/min, returns 503 if Redis is down).

## Development

Node 24+ (runs TypeScript directly).

```
npm install
npm test                                     # Redis test is skipped
REDIS_URL=redis://localhost:6379 npm test    # with Redis: docker run -p 6379:6379 redis
```

## Status

- [x] Limiter + concurrency tests
- [x] `audit` (100% recall/precision on the 4 bundled fixtures; real-world apps not measured yet)
- [ ] `add`, `bench`, `report`
- [ ] Agent skills
- [ ] MCP server

Design: [docs/superpowers/specs/2026-12-09-apilimiter-design.md](docs/superpowers/specs/2026-12-09-apilimiter-design.md)
