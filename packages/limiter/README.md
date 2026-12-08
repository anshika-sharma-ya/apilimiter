# apilimiter-express

Token-bucket rate limiting middleware for Express (or any `(req, res, next)` server). With Redis, every check is one atomic Lua script, so 500 simultaneous requests against a limit of 100 let exactly 100 through, across any number of app servers.

```
npm install apilimiter-express ioredis
```

```js
import express from "express";
import { rateLimit, RedisStore, presets } from "apilimiter-express";
import { Redis } from "ioredis";

const app = express();
app.set("trust proxy", 1);                 // number of proxies in front of the app
const store = new RedisStore(new Redis(process.env.REDIS_URL));

app.use(rateLimit({ ...presets.api, store }));            // 100/min per client
const authLimiter = rateLimit({ ...presets.auth, store }); // 5/min, never fails open
app.post("/login", authLimiter, login);
```

Without `store` it uses an in-memory store (one count per process; fine for one process or development).

## Options

| Option | Default | |
|---|---|---|
| `limit` | required | requests per window, also the burst size |
| `windowMs` | required | window length in ms |
| `store` | `MemoryStore` | `RedisStore(ioredisClient)` to share limits |
| `key` | `req.ip` | who is counted, e.g. `req => req.user.id` |
| `onStoreError` | `"allow"` | if Redis fails: `"allow"`, `"deny"` (503), or `"memory"` (fall back to in-memory) |

Responses carry `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`; blocked requests get `429` and `Retry-After`.
Presets: `auth` 5/min (`onStoreError: "memory"`), `api` 100/min, `strict` 20/min (`"deny"`).
`RATELIMIT_DISABLED=1` turns all limiters off (for before/after load tests).

Find routes you forgot, and add limits automatically: [`apilimiter-cli`](https://www.npmjs.com/package/apilimiter-cli). Source and benchmarks: [GitHub](https://github.com/anshika-sharma-ya/apilimiter).
