# APILimiter

Rate limiting for Express APIs, plus a tool that finds the routes you forgot to protect. Built to be used by developers directly and by AI coding agents (Claude Code, Codex, Antigravity) through skills.

[![Tests](https://github.com/anshika-sharma-ya/apilimiter/actions/workflows/test.yml/badge.svg)](https://github.com/anshika-sharma-ya/apilimiter/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)
![Express](https://img.shields.io/badge/Express-middleware-000?logo=express)
![Redis](https://img.shields.io/badge/Redis-atomic%20Lua-dc382d?logo=redis&logoColor=white)
![Runtime deps](https://img.shields.io/badge/limiter%20runtime%20deps-0-success)
![Overhead](https://img.shields.io/badge/overhead-~2.6%25-brightgreen)
[![Stars](https://img.shields.io/github/stars/anshika-sharma-ya/apilimiter?style=flat)](https://github.com/anshika-sharma-ya/apilimiter/stargazers)

## Preview

A command-line tool, so the preview is a real run. `audit` on an Express app with no protection:

![apilimiter audit finds an unprotected login route and no app-wide limiter](docs/screenshots/audit.png)

Then `add` writes only the missing lines, and the second audit comes back clean:

![apilimiter add inserts the limiter lines; audit then reports no issues](docs/screenshots/add.png)

<sub>Both captured from the bundled `fixtures/no-limiter` app with the CLI built from this repo.</sub>

## At a glance

| | |
| --- | --- |
| Tests | 23, all passing with Redis (22 + 1 Redis test that runs when `REDIS_URL` is set) |
| Concurrency | 500 simultaneous requests against a limit of 100 let exactly 100 through, memory and Redis stores |
| Throughput cost | About 2.6% (47,702 → 44,577 req/s on the demo server, see [Measured](#measured)) |
| Audit accuracy | 100% recall and precision on the 4 bundled fixtures (real-world apps not measured yet) |
| Limiter size | One file, about 140 lines, 0 runtime dependencies (`ioredis` is an optional peer) |
| Agent skills | 4: `add-rate-limit`, `api-audit`, `load-test`, `rate-limit-guard` |

## Why it is built this way

| | Common approach | APILimiter |
| --- | --- | --- |
| Finding gaps | Read every route by hand | `audit` lists unprotected routes by risk and exits 1 on high risk, so CI can block the merge |
| Adding limits | Copy a snippet, hope it is in the right place | `add` inserts the exact lines (app-wide limiter, strict limiter on login/signup/reset, `trust proxy`), shows them first, writes only with `--yes`, and a second run changes nothing |
| Shared counters | Read, then write: two servers can both let request 101 through | One Lua script on Redis, so check-and-decrement is atomic |
| Redis goes down | One behaviour for every route | Per preset: `auth` falls back to an in-process limit (never fails open), `strict` returns 503, `api` keeps serving |
| Behind a proxy | Every user shares the proxy's IP and one limit | `audit` warns when `trust proxy` is missing; `add --proxies <n>` sets it |
| Proof | "Should be fast" | `bench` load-tests your own server and keeps a table of runs (localhost only unless `--allow-remote`) |
| AI agents | Agents write ad-hoc middleware | Skills tell the agent to run `audit` / `add` / `bench`, so results are the same every time |

## Packages

| Package | What it is |
|---|---|
| `packages/limiter` (`apilimiter-express`) | Token-bucket middleware. Redis-backed and atomic, so 500 simultaneous requests against a limit of 100 let exactly 100 through. |
| `packages/core` | Route scanner used by the CLI (and later the skills and MCP server). |
| `packages/cli` (`apilimiter-cli`) | `audit`, `add`, `bench` commands (below). |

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
import { rateLimit, RedisStore, presets } from "apilimiter-express";
import { Redis } from "ioredis";

app.set("trust proxy", 1); // behind one proxy/load balancer
app.use(rateLimit({ ...presets.api, store: new RedisStore(new Redis()) }));
app.post("/login", rateLimit({ ...presets.auth, store: new RedisStore(new Redis()) }), login);
```

Presets: `auth` (5/min, never fails open), `api` (100/min), `strict` (20/min, returns 503 if Redis is down).

## Publishing

`npm install` builds both packages (`dist/`). To publish, logged in with `npm login`:

```
npm test
npm publish -w packages/limiter --access public
npm publish -w packages/cli --access public
```

The limiter must be published first: `apilimiter add` writes it into users' package.json.

## Development

Node 24+ for development (tests run the TypeScript sources directly). Published packages run on Node 20+.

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
- [x] Packages build to plain JS; packed tarballs tested in a fresh Express app (audit → add → 5 logins pass, 6th gets 429)
- [ ] Publish to npm (see Publishing above)
- [ ] MCP server

Design: [docs/superpowers/specs/2026-12-09-apilimiter-design.md](docs/superpowers/specs/2026-12-09-apilimiter-design.md)
