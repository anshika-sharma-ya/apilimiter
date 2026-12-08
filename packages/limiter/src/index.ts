// Token-bucket rate limiter for Express (or any (req, res, next) framework).

export interface TakeResult {
  allowed: boolean;
  remaining: number;
  /** ms until one more token is available */
  resetMs: number;
}

export interface Store {
  take(key: string, limit: number, windowMs: number): Promise<TakeResult>;
}

/** Each process keeps its own counts. Fine for dev or a single process. */
export class MemoryStore implements Store {
  private buckets = new Map<string, { tokens: number; ts: number }>();
  private lastSweep = 0;

  constructor() {
    if (process.env.NODE_ENV === "production") {
      console.warn("[apilimiter] MemoryStore in production: each process counts separately, so N processes allow N x the limit. Use RedisStore.");
    }
  }

  async take(key: string, limit: number, windowMs: number): Promise<TakeResult> {
    const now = Date.now();
    const rate = limit / windowMs;
    const b = this.buckets.get(key) ?? { tokens: limit, ts: now };
    b.tokens = Math.min(limit, b.tokens + (now - b.ts) * rate);
    b.ts = now;
    const allowed = b.tokens >= 1;
    if (allowed) b.tokens -= 1;
    this.buckets.set(key, b);
    // Drop buckets idle for a whole window (they would be full again). At most one sweep per window.
    if (this.buckets.size > 10_000 && now - this.lastSweep > windowMs) {
      this.lastSweep = now;
      for (const [k, v] of this.buckets) if (now - v.ts >= windowMs) this.buckets.delete(k);
    }
    return { allowed, remaining: Math.floor(b.tokens), resetMs: b.tokens >= 1 ? 0 : Math.ceil((1 - b.tokens) / rate) };
  }
}

// Runs atomically inside Redis, so concurrent requests can never over-allow.
// Uses Redis TIME so app servers with skewed clocks agree.
const LUA = `
local cap = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
local b = redis.call('HMGET', KEYS[1], 'tokens', 'ts')
local tokens = tonumber(b[1]) or cap
local ts = tonumber(b[2]) or now
tokens = math.min(cap, tokens + (now - ts) * cap / window)
local allowed = 0
if tokens >= 1 then tokens = tokens - 1; allowed = 1 end
redis.call('HSET', KEYS[1], 'tokens', tostring(tokens), 'ts', now)
redis.call('PEXPIRE', KEYS[1], window)
return {allowed, tostring(tokens)}
`;

/** Minimal client shape; an ioredis instance fits. */
export interface RedisLike {
  eval(script: string, numKeys: number, ...args: (string | number)[]): Promise<unknown>;
}

export class RedisStore implements Store {
  client: RedisLike;
  prefix: string;
  constructor(client: RedisLike, prefix = "apilimiter:") {
    this.client = client;
    this.prefix = prefix;
  }

  async take(key: string, limit: number, windowMs: number): Promise<TakeResult> {
    const [allowed, tokensStr] = (await this.client.eval(LUA, 1, this.prefix + key, limit, windowMs)) as [number, string];
    const tokens = Number(tokensStr);
    return {
      allowed: allowed === 1,
      remaining: Math.floor(tokens),
      resetMs: tokens >= 1 ? 0 : Math.ceil(((1 - tokens) * windowMs) / limit),
    };
  }
}

export interface Options {
  /** Requests allowed per window (also the burst size). */
  limit: number;
  windowMs: number;
  store?: Store;
  /** Who is counted. Default: req.ip — set Express `trust proxy` correctly behind a proxy. */
  key?: (req: any) => string;
  /** What to do if the store throws (e.g. Redis down). 'memory' is what the auth preset uses. */
  onStoreError?: "allow" | "deny" | "memory";
}

export function rateLimit(opts: Options) {
  if (!(opts.limit >= 1) || !(opts.windowMs > 0)) throw new Error("apilimiter: limit must be >= 1 and windowMs > 0");
  // For before/after load tests (`apilimiter bench`). Read once at startup.
  if (process.env.RATELIMIT_DISABLED === "1") return function apilimiterDisabled(_req: any, _res: any, next: () => void) { next(); };
  const store = opts.store ?? new MemoryStore();
  const clientKey = opts.key ?? ((req: any) => req.ip ?? req.socket?.remoteAddress ?? "unknown");
  // Limiters sharing one store must not share buckets: the 100/min app limit would eat the 5/min auth budget.
  // Same settings -> same bucket, so an auth limiter declared in two files still counts once per client.
  const key = (req: any) => `${opts.limit}/${opts.windowMs}:${clientKey(req)}`;
  const onError = opts.onStoreError ?? "allow";
  let fallback: MemoryStore | undefined;

  return async function apilimiter(req: any, res: any, next: (err?: unknown) => void) {
    let r: TakeResult;
    try {
      r = await store.take(key(req), opts.limit, opts.windowMs);
    } catch (err) {
      console.warn("[apilimiter] store error:", (err as Error).message);
      if (onError === "allow") return next();
      if (onError === "deny") {
        res.statusCode = 503;
        return res.end();
      }
      r = await (fallback ??= new MemoryStore()).take(key(req), opts.limit, opts.windowMs);
    }
    res.setHeader("RateLimit-Limit", String(opts.limit));
    res.setHeader("RateLimit-Remaining", String(r.remaining));
    res.setHeader("RateLimit-Reset", String(Math.ceil(r.resetMs / 1000)));
    if (r.allowed) return next();
    res.setHeader("Retry-After", String(Math.max(1, Math.ceil(r.resetMs / 1000))));
    res.statusCode = 429;
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ error: "Too Many Requests" }));
  };
}

/** Ready-made limits. `auth` never fails open. */
export const presets = {
  auth: { limit: 5, windowMs: 60_000, onStoreError: "memory" },
  api: { limit: 100, windowMs: 60_000, onStoreError: "allow" },
  strict: { limit: 20, windowMs: 60_000, onStoreError: "deny" },
} as const satisfies Record<string, Omit<Options, "store" | "key">>;
