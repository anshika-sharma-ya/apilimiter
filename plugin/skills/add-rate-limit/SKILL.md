---
name: add-rate-limit
description: "Add rate limiting to an Express API with the apilimiter CLI: an app-wide limit plus a strict limit on login, signup, password-reset and OTP routes. Use when the user asks to rate-limit, throttle, protect an API from abuse or brute force, or add 429 responses, or runs /add-rate-limit."
---

# Add rate limiting

Use the `apilimiter` CLI for every change. Do not hand-write limiter code: the CLI inserts tested lines, keeps the user's formatting, and can be checked with `audit` afterwards.

Run it as `npx -y apilimiter-cli@0.1.0 <command>`. If `npx` cannot fetch it (offline, or npm blocked), tell the user and stop.

## Steps

1. **Check it is Express.** Read `package.json`. If `express` is not a dependency, say that apilimiter v1 supports Express only and stop.

2. **Audit first.** Run `npx -y apilimiter-cli@0.1.0 audit --json` in the project root. Exit code 1 only means high-risk findings exist; it is not a failure. Keep the count of findings for the summary.

3. **Ask how the app is deployed. Never guess this.** One question, in plain words:
   - "Does a proxy or load balancer sit in front of the app (Nginx, Cloudflare, Render, Heroku, Railway, Fly, a cloud load balancer)? How many?" The answer is `--proxies <n>`; 0 if the app faces the internet directly.
   - "Does it run as more than one process or server?" If yes, add `--redis` (limits are then shared through Redis; the app reads the Redis address from an environment variable).
   Why it matters: with the wrong proxy count either every user shares one limit, or attackers bypass it with a fake `X-Forwarded-For` header.

4. **Dry run.** `npx -y apilimiter-cli@0.1.0 add --proxies <n> [--redis]`. Show the user the inserted lines and any notes it prints.

5. **Apply** after the user agrees (or your normal edit approval): the same command with `--yes`. Then run the project's package manager install (`npm install`) so `apilimiter-express` (and `ioredis` with `--redis`) are installed.

6. **Verify.**
   - Run the project's tests if it has any. If they fail because of the change, show `git diff`, and revert with the user's OK.
   - Run `audit` again.

7. **Report** in 3–5 lines: findings before → after, which routes got the strict auth limit (5/min), the app-wide limit (100/min, or 20/min with `--preset strict`), and, if `--redis` was used, which environment variable the inserted code reads the Redis address from, so the user sets it in production.

## Rules

- Never change limit numbers the user did not ask for. To change them, edit the `presets` call the CLI inserted.
- Routes that are limited elsewhere (Cloudflare, an API gateway): add them to `apilimiter.config.json` → `{"ignore": ["/public/*", "POST /webhook"]}` instead of adding a second limit.
- Do not remove an existing limiter (for example `express-rate-limit`). The CLI leaves routes that already have one alone.
