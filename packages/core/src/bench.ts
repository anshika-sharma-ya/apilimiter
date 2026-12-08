// Load-tests a running app. Local addresses only unless a person passes allowRemote:
// pointed at someone else's site, a load test is an attack.
import autocannon from "autocannon";

export interface BenchOptions {
  durationSec?: number;
  connections?: number;
  /** only the CLI sets this, from a flag a person typed; never exposed to agents/MCP */
  allowRemote?: boolean;
  label?: string;
}

export interface BenchResult {
  label: string;
  url: string;
  durationSec: number;
  connections: number;
  requestsPerSec: number;
  latencyP50Ms: number;
  latencyP99Ms: number;
  ok: number;
  limited: number;
  otherErrors: number;
  blockedPct: number;
  at: string;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

export async function bench(url: string, opts: BenchOptions = {}): Promise<BenchResult> {
  const u = new URL(url); // throws on garbage
  if (!/^https?:$/.test(u.protocol)) throw new Error(`bench: only http(s) URLs, got ${u.protocol}`);
  if (!LOCAL_HOSTS.has(u.hostname) && !opts.allowRemote) {
    throw new Error(`bench: ${u.hostname} is not a local address. Load-testing a server you don't own is an attack; pass --allow-remote only for your own servers.`);
  }
  const durationSec = opts.durationSec ?? 10;
  const connections = opts.connections ?? 50;
  const r = await autocannon({ url, duration: durationSec, connections });
  const codes = r.statusCodeStats as Record<string, { count: number }>;
  const total = Object.values(codes).reduce((n, c) => n + c.count, 0);
  const limited = codes["429"]?.count ?? 0;
  const ok = r["2xx"];
  if (total === 0) throw new Error(`bench: no responses from ${url}. Is the app running?`);
  return {
    label: opts.label ?? "run",
    url,
    durationSec,
    connections,
    requestsPerSec: Math.round(r.requests.average),
    latencyP50Ms: r.latency.p50,
    latencyP99Ms: r.latency.p99,
    ok,
    limited,
    otherErrors: total - ok - limited + r.errors,
    blockedPct: Math.round((limited / total) * 1000) / 10,
    at: new Date().toISOString(),
  };
}
