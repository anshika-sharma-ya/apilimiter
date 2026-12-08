---
name: api-audit
description: "Find Express API routes that have no rate limit, ranked by risk, with the apilimiter CLI. Use when the user asks to review API security or robustness, check for brute-force risk on login routes, asks 'is my API protected', or runs /api-audit. Read-only: changes nothing."
---

# Audit API rate limits

Read-only. Run `npx -y apilimiter-cli audit --json` in the project root (or the folder the user names). If npm says the package is not found, tell the user the CLI is not installed and stop.

Exit code 1 means high-risk findings exist. It is not a failure.

## Read the result

Each finding has `rule`, `risk` (high/medium/low), and for routes `method`, `path`, `file`, `line`.

- `unprotected-route`, high: a login, signup, reset, OTP or token route anyone can call without limit. Password guessing and SMS/email spam start here.
- `unprotected-route`, medium: a write route (POST/PUT/PATCH/DELETE) without limit. Spam and cost.
- `unprotected-route`, low: a read route without limit. Scraping and load.
- `no-global-limiter`, high: no app-wide limiter, so every route someone forgets is open.
- `trust-proxy`, medium: limits are per client IP but Express's `trust proxy` is unset; behind a proxy every user shares one limit.

## Report

Plain words, most severe first, one line each with `file:line`. Group low-risk routes into one line ("7 read routes, e.g. GET /users"). End with one line: what fixing would take, and offer to do it with the `add-rate-limit` skill. Do not edit code in this skill.

If the user says a finding is wrong because the limit lives outside the app (Cloudflare, Nginx, an API gateway), offer to add it to the `ignore` list in `apilimiter.config.json`:
`{"ignore": ["/public/*", "POST /webhook"]}` (path, `METHOD path`, or a prefix ending in `*`).
