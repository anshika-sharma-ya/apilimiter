# APILimiter plugin

Skills that let Claude add, check and load-test rate limits in Express APIs.

| Skill | What it does |
|---|---|
| `add-rate-limit` | Audits the app, asks how it is deployed, then adds an app-wide limit and a strict limit on login, signup and password-reset routes. Shows the changes first and re-runs your tests after. |
| `api-audit` | Lists routes with no rate limit, ranked by risk, in plain words. Read-only. |
| `load-test` | Load-tests your app on your own machine, with and without the limiter, and reports the numbers. Refuses servers that are not on your machine. |
| `rate-limit-guard` | While Claude writes new Express routes, keeps them inside the existing limits. |

The skills run the [`apilimiter-cli`](https://www.npmjs.com/package/apilimiter-cli) command-line tool (version 0.1.0, pinned) through `npx`, so Node.js 20 or later must be installed. They add the [`apilimiter-express`](https://www.npmjs.com/package/apilimiter-express) middleware to your app.

Supports Express apps. Source, tests and benchmarks: [github.com/anshika-sharma-ya/apilimiter](https://github.com/anshika-sharma-ya/apilimiter).
