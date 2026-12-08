# Changelog

## v0.1.0 (2026-12-09)

First release: rate limiting for Express APIs, a CLI that finds and fixes unprotected routes, and skills that let AI coding agents do it for you.

### Packages

| Package | |
|---|---|
| [`apilimiter-express`](https://www.npmjs.com/package/apilimiter-express) | Token-bucket middleware. Redis-backed and atomic (one Lua script per check), with an in-memory store for single processes. |
| [`apilimiter-cli`](https://www.npmjs.com/package/apilimiter-cli) | `audit`, `add` and `bench` commands. |

```
npm install apilimiter-express ioredis
npx apilimiter-cli audit
```

### Highlights

- **No over-allowing under concurrency:** 500 simultaneous requests against a limit of 100 let exactly 100 through.
- **Presets:** `auth` (5/min, falls back to in-memory if Redis is down, never fails open), `api` (100/min), `strict` (20/min).
- **`audit`** ranks unprotected routes by risk (login/signup/reset = high), flags a missing app-wide limiter and a missing `trust proxy`, recognises `express-rate-limit` and `rate-limiter-flexible`, supports an ignore list, and exits 1 on high risk for CI.
- **`add`** only inserts lines, never reformats your files, renames its imports if yours clash, keeps Windows line endings, and writes only with `--yes`.
- **`bench`** load-tests local servers only (unless you type `--allow-remote`) and shows before/after runs side by side.
- **Agent skills** for Claude Code, Codex and Antigravity: `add-rate-limit`, `api-audit`, `load-test`, `rate-limit-guard`. See [INSTALL.md](INSTALL.md).

### Measured

Demo server, in-memory store, 50 connections, 10 s per run, one laptop:

| Run | req/s | p99 |
|---|---|---|
| Limiter off | 47,702 | 2 ms |
| Limiter on, limit not reached | 46,444 | 3 ms |
| Limiter on, 100/min | 44,577 | 3 ms (118 let through, 490,188 blocked) |

About 2.6% throughput overhead. Redis-store numbers are not measured yet.

### Known limits

- Express only (FastAPI planned).
- `audit` follows routers across files loosely: an app-wide limiter in any file counts for routers in other files, regardless of mount order.
- Audit accuracy (100% on the 4 bundled test apps) has not been measured on real open-source apps yet.
