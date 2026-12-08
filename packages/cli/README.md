# apilimiter-cli

Find Express routes without rate limits, add limits safely, and load-test before/after. Also the engine behind the APILimiter skills for Claude Code, Codex and Antigravity.

```
npx apilimiter-cli audit [path] [--json]
npx apilimiter-cli add [path] --proxies <n> [--redis] [--preset api|strict] [--yes]
npx apilimiter-cli bench http://localhost:3000/ [--label before] [--duration 10] [--connections 50]
```

- **audit**: lists unprotected routes by risk (login/signup/reset = high, writes = medium, reads = low), a missing app-wide limiter, and a missing `trust proxy`. Exits 1 on high risk, so it can gate CI. Knows `express-rate-limit` and `rate-limiter-flexible`. Ignore routes limited elsewhere with `apilimiter.config.json`: `{"ignore": ["/public/*", "POST /webhook"]}`.
- **add**: inserts an app-wide limiter and a strict limiter on auth routes. Only inserts lines (your formatting stays); prints them and writes only with `--yes`.
- **bench**: load test with [autocannon](https://github.com/mcollina/autocannon). Local addresses only unless `--allow-remote`. Runs are saved to `.apilimiter/bench.json` and shown side by side.

Source: [GitHub](https://github.com/anshika-sharma-ya/apilimiter).
