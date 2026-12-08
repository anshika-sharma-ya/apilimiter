# APILimiter — Design

npm packages: `apilimiter-express` (the middleware; `apilimiter` is blocked by npm because `api-limiter` exists) and `apilimiter-cli`. Date: 2026-12-09

## 1. Intent

An AI-assistant plugin that teaches coding agents (Claude Code, Codex, Antigravity, Cursor, and any MCP-capable client) to **add, audit and benchmark API rate limiting** in a developer's project — correctly and the same way every time.

**Why:** a full-stack portfolio project that (a) other developers can actually install, and (b) produces hard, measurable numbers for a resume: latency overhead, throughput, audit accuracy, before/after load tests.

## 2. Goals, non-goals, anti-goals

**Goals**
- One core engine, exposed through a CLI and Agent Skills in v1; an MCP server later.
- Ships its own small, Redis-backed rate-limit middleware that the plugin installs into projects.
- Works on Express (Node) at v1; FastAPI (Python) at v2.
- Every claim it makes is backed by a number it measured.

**Non-goals (v1)**
- A full standalone gateway product (auth, routing, request transforms).
- A hosted SaaS or web dashboard (an HTML report file is enough).
- Frameworks beyond Express.

**Anti-goals — failure even if it "works"**
- The AI edits code and breaks the app (tests must still pass after `add`).
- Different results in different AI tools for the same project.
- Benchmark numbers that can't be reproduced by running one command.

## 3. Constraints

- TypeScript, Node 20+. One monorepo (npm workspaces).
- Redis for shared limits across multiple servers; an in-memory fallback for local dev.
- Load tests run locally (no cloud cost).
- Skills use the open `SKILL.md` format so one copy serves every tool.

## 4. Approaches considered

| Approach | Trade-off |
|---|---|
| Skills only | Cheapest, works everywhere, but results depend on each AI's judgment. |
| MCP server only | Exact, identical results everywhere, but doesn't teach the AI the method. |
| Skills + CLI | Reliable, but no reach into non-terminal clients. |
| **All three over one core (chosen)** | Most work, but each layer is thin; consistency comes from the shared core. Chosen by the user. |

## 5. Architecture

```
packages/
  core/        route scanner · code patcher · load tester · report builder
  limiter/     the middleware that gets installed into user apps (published to npm)
  cli/         `apilimiter <command>`  → calls core
  mcp/         MCP server (stdio)          → calls core
skills/        SKILL.md folders            → tell the AI when/how to use the CLI
fixtures/      sample Express apps with known, planted issues (for tests + stats)
```

Rule: **all logic lives in `core`**. CLI and MCP only parse input and print output.

### 5.1 limiter (the installed middleware)
- Algorithm: **token bucket** only (sliding window dropped until someone asks).
- Redis path is atomic via a single Lua script per check (no race → no over-allowing).
- Keys by IP, API key, or user id (configurable function).
- Sets standard headers: `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`, `Retry-After`; returns 429.
- Fails *open* if Redis is down (logs a warning) — configurable to fail closed.

### 5.2 core
- **scan(projectPath)** → list of routes `{method, path, file, line, protected: bool, risk}`. Parses source with the TypeScript compiler API; detects `app.get/post/...`, `router.*`, and `app.use` middleware order.
- **Risk rules:** auth routes (`/login`, `/signup`, `/reset`, `/otp`) unprotected = high; write routes = medium; read routes = low; no global limiter = high.
- **patch(projectPath, plan)** → adds the limiter dependency, a config file, and middleware lines. Shows a diff; never writes without `--yes` (CLI) or the agent's own approval flow.
- **bench(url, opts)** → runs a load test (autocannon) with and without the limiter (the limiter honours `RATELIMIT_DISABLED=1`, so the user restarts the app once between runs; the skill does this for them), returns req/s, p50/p99 latency, % blocked, and errors.
- **report(results)** → one self-contained HTML file with charts.

### 5.3 CLI commands
| Command | Does |
|---|---|
| `audit [path]` | Scan, print ranked findings, exit non-zero if any high risk (usable in CI). |
| `add [path] [--preset auth\|api\|strict] [--yes]` | Install limiter and patch routes. |
| `bench <url> [--duration 30s --connections 100]` | Before/after load test. |
| `report` | Build HTML report from the last audit/bench run. |

All commands support `--json` so skills and MCP get structured output.

### 5.4 Skills (`skills/`)
| Skill | Triggers when | Does |
|---|---|---|
| `add-rate-limit` | User asks to protect / rate-limit an API | audit → propose limits per route → `add` → run project tests → report |
| `api-audit` | User asks to review API security/robustness | `audit --json`, explain top findings in plain words |
| `load-test` | User asks how much traffic the API handles | start app, `bench`, summarize numbers |
| `rate-limit-guard` | The AI is writing a new API route | reminds itself to apply the existing limiter and preset |

Packaging: a Claude Code plugin manifest; a short install note for Codex and Antigravity (copy `skills/` to their skills folder). One source of truth.

### 5.5 MCP server tools
`audit_routes`, `add_rate_limit` (returns a diff only; the agent applies it), `run_load_test` (localhost only, no override), `get_report`. Same JSON as CLI `--json`.

### 5.6 Rules from the design review (2026-12-09)
1. **Proxy / client IP.** `add` asks how the app is deployed and sets Express `trust proxy` to the right hop count. `audit` flags IP-keyed limits when `trust proxy` is unset. One fixture per case.
2. **`bench` targets localhost only** (`localhost`, `127.0.0.1`, `::1`). Any other host needs `--allow-remote` typed by a person; the MCP tool never offers it.
3. **`auth` preset never fails open:** if Redis is down it falls back to the in-memory store.
4. **In-memory store in production** logs one warning at startup (`NODE_ENV=production`), since every process keeps its own count.
5. **Audit stats are reported twice:** on our own fixtures, and separately on 3–5 real open-source Express apps labelled by hand.
6. **Audit recognises other limiters** (`express-rate-limit`, `rate-limiter-flexible`) and honours an `ignore` list in `apilimiter.config.json` for limits enforced outside the app (Cloudflare, Nginx).
7. **`patch` edits text, never re-prints files:** the compiler API only finds positions; new lines are spliced in, so the diff is only the new lines.

## 6. Target stats (what the project must be able to prove)

| Metric | Target | How measured |
|---|---|---|
| Limiter overhead | < 2 ms p99 added per request | `bench` with vs without, Redis local |
| Throughput | ≥ 10k req/s on a laptop, single process | `bench` |
| Correctness under concurrency | 0 over-allowed requests with 500 concurrent clients | fixture test: limit N, fire 500 at once, count 200s |
| Audit recall | ≥ 90% of planted unprotected routes found | `fixtures/` with a manifest of planted issues |
| Audit false positives | ≤ 10% | same fixtures |
| `add` safety | 100% of fixture apps' tests still pass after `add` | CI |
| Cross-tool consistency | Same audit output in Claude Code, Codex, MCP client | manual run on 3 fixtures, logged |

Numbers are recorded in `BENCHMARKS.md` with the exact command and machine.

## 7. Testing

- Unit tests per core module (vitest).
- `fixtures/`: ~10 Express apps (plain JS, TS, routers, nested routers, auth app) each with `expected.json` listing planted issues. Audit tests compare against these.
- Integration test: Redis in Docker, concurrency test from §6.
- CI: GitHub Actions running all of the above.

## 8. Build order (each step ends with something usable)

1. `limiter` package + concurrency test → publishable middleware.
2. `core.scan` + `cli audit` + fixtures → first stats (recall/precision).
3. `core.patch` + `cli add`.
4. `core.bench` + `cli bench/report` → performance stats.
5. Skills + Claude Code plugin manifest + Codex/Antigravity install notes.
6. MCP server (later; v1 is CLI + skills).
7. v2: FastAPI support.

## 9. Calls made by the designer (check these)

- Ship our **own** limiter instead of wrapping `express-rate-limit` — more to show, and the concurrency story is ours.
- Token bucket as the only algorithm in v1.
- Fail-open when Redis is unavailable, except the `auth` preset (falls back to in-memory).
- HTML report file instead of a live web dashboard in v1.
- Express first; FastAPI second.
- TypeScript compiler API for scanning (no regex).

## 10. Left to the builder

Exact preset numbers, folder layout inside packages, chart library for the HTML report, CLI arg parser, Lua script details.

## 11. Open (owner's call)

- Final name (checked against npm availability).
- Publish to npm and list in plugin marketplaces publicly, or keep private until v1 is done.
