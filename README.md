# APILimiter

Rate limiting for Express APIs, plus a tool that finds the routes you forgot to protect. Built to be used by developers directly and by AI coding agents (Claude Code, Codex, Antigravity) through skills.

## Packages

| Package | What it is |
|---|---|
| `packages/limiter` (`apilimiter`) | Token-bucket middleware. Redis-backed and atomic, so 500 simultaneous requests against a limit of 100 let exactly 100 through. |
| `packages/core` | Route scanner used by the CLI (and later the skills and MCP server). |
| `packages/cli` (`apilimiter`) | `audit`, `add`, `bench` commands (below). |

## Commands

```
apilimiter audit [path] [--json]          # list unprotected routes by risk; exits 1 on high risk (CI-friendly)
apilimiter add [path] --proxies 1 [--redis] [--yes]
                                          # app-wide limiter + strict limiter on login/signup/reset routes;
                                          # prints only the inserted lines, writes only with --yes
apilimiter bench http://localhost:3000/ --label after
                                          # load test; local addresses only; keeps a table of runs
```

## Measured

Demo server (`examples/server.ts`), memory store, 50 connections, 10 s per run, one laptop (2026-12-09):

| Run | req/s | p99 latency | Let through | Blocked |
|---|---|---|---|---|
| Limiter off (`RATELIMIT_DISABLED=1`) | 47,702 | 2 ms | all | 0 |
| Limiter on, limit never reached | 46,444 | 3 ms | all | 0 |
| Limiter on, 100/min | 44,577 | 3 ms | 118 (100 burst + 10 s refill) | 490,188 |

Overhead of the limiter: about 2.6% throughput. Redis-store numbers: not measured yet.

Reproduce:

```
RATELIMIT_DISABLED=1 node examples/server.ts   # then: apilimiter bench http://127.0.0.1:3000/ --label off
node examples/server.ts                         # then: apilimiter bench http://127.0.0.1:3000/ --label on
```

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
- [x] `add` (inserts lines only; tested on all fixtures: audit comes back clean, files still parse, second run changes nothing)
- [x] `bench` (localhost only unless `--allow-remote`)
- [ ] HTML `report`, Redis-store benchmarks
- [x] Agent skills: `add-rate-limit`, `api-audit`, `load-test`, `rate-limit-guard` for Claude Code, Codex, Antigravity ([INSTALL.md](INSTALL.md))
- [ ] Publish `apilimiter` and `apilimiter-cli` to npm (the skills call `npx -y apilimiter-cli`)
- [ ] MCP server

Design: [docs/superpowers/specs/2026-12-09-apilimiter-design.md](docs/superpowers/specs/2026-12-09-apilimiter-design.md)
