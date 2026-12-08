// Adds apilimiter to an Express project by inserting lines. Never re-prints a file,
// so the diff is exactly the inserted lines.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { scanProject, ignored, AUTH_ROUTE, type ScannedFile } from "./index.ts";

export interface AddOptions {
  /** limit for the app-wide limiter; auth routes always get the `auth` preset */
  preset?: "api" | "strict";
  /** proxies/load balancers in front of the app; sets Express `trust proxy`. Unknown -> left unset + warning. */
  proxies?: number;
  /** use Redis (REDIS_URL) instead of the in-memory store */
  redis?: boolean;
  /** write the changes; otherwise only report them */
  write?: boolean;
}

/** One inserted piece of text; `line` is the line in the original file it goes after/into. */
export interface Edit { file: string; line: number; text: string }

interface Splice { pos: number; text: string }

export function add(root: string, opts: AddOptions = {}) {
  const preset = opts.preset ?? "api";
  const { cfg, files } = scanProject(root);
  const hasGlobal = files.some((f) => f.globalUses.length > 0);
  const hasTrustProxy = files.some((f) => f.trustProxy);
  const edits: Edit[] = [];
  const warnings: string[] = [];
  let changedFiles = 0;

  if (!hasGlobal && !files.some((f) => f.appDecls.length)) warnings.push("No `const app = express()` found, so no app-wide limiter was added.");
  if (!hasTrustProxy && opts.proxies === undefined) {
    warnings.push("'trust proxy' is not set. If the app runs behind a proxy or load balancer, rerun with --proxies <n>, or every user will share one limit.");
  }
  if (!opts.redis) warnings.push("Using the in-memory store: limits are per process. Use --redis for apps running more than one process.");

  for (const f of files) {
    const eol = f.text.includes("\r\n") ? "\r\n" : "\n";
    const n = localNames(f.text);
    const store = opts.redis ? ", store: limiterStore" : "";
    const splices: Splice[] = [];
    let needsAuth = false;

    const app = f.appDecls[0];
    if (app && !hasGlobal) {
      const indent = lineIndent(f.text, app.end);
      if (!hasTrustProxy && opts.proxies !== undefined) splices.push({ pos: app.end, text: `${eol}${indent}${app.name}.set("trust proxy", ${opts.proxies});` });
      splices.push({ pos: app.end, text: `${eol}${indent}${app.name}.use(${n.rateLimit}({ ...${n.presets}.${preset}${store} }));` });
    }
    for (const r of f.routes) {
      if (r.handlerPos === undefined || r.protectedInline || !AUTH_ROUTE.test(r.path) || ignored(cfg, r.method, r.path)) continue;
      splices.push({ pos: r.handlerPos, text: "authLimiter, " });
      needsAuth = true;
    }
    if (!splices.length) continue;

    const header = f.text.includes('"apilimiter-express"') || f.text.includes("'apilimiter-express'") ? [] : importLines(f, n, opts.redis);
    if (opts.redis && !f.text.includes("limiterStore")) header.push(`const limiterStore = new ${n.RedisStore}(new ${n.Redis}(process.env.REDIS_URL));`);
    if (needsAuth) header.push(`const authLimiter = ${n.rateLimit}({ ...${n.presets}.auth${store} });`);
    if (header.length) {
      splices.push(f.importEnd === 0
        ? { pos: 0, text: header.join(eol) + eol + eol }
        : { pos: f.importEnd, text: eol + header.join(eol) });
    }

    // apply from the end so earlier offsets stay valid; equal offsets keep their push order
    let out = f.text;
    for (const s of [...splices].reverse().sort((a, b) => b.pos - a.pos)) out = out.slice(0, s.pos) + s.text + out.slice(s.pos);
    for (const s of splices) edits.push({ file: f.rel, line: lineAt(f.text, s.pos), text: s.text.trim() });
    if (opts.write) writeFileSync(f.file, out);
    changedFiles++;
  }

  if (changedFiles) addDependencies(root, opts, edits);
  return { edits: edits.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line), warnings };
}

type Names = ReturnType<typeof localNames>;

/** Our names, renamed (apiRateLimit...) when the file already uses them, e.g. express-rate-limit's `rateLimit`. */
function localNames(text: string) {
  const pick = (name: string) => (new RegExp(`\\b${name}\\b`).test(text) ? `api${name[0].toUpperCase()}${name.slice(1)}` : name);
  return { rateLimit: pick("rateLimit"), presets: pick("presets"), RedisStore: pick("RedisStore"), Redis: pick("Redis") };
}

function importLines(f: ScannedFile, n: Names, redis?: boolean) {
  const spec = (name: keyof Names, sep: string) => (n[name] === name ? name : `${name}${sep}${n[name]}`);
  const from = (names: (keyof Names)[], pkg: string) =>
    f.esm
      ? `import { ${names.map((x) => spec(x, " as ")).join(", ")} } from "${pkg}";`
      : `const { ${names.map((x) => spec(x, ": ")).join(", ")} } = require("${pkg}");`;
  return [from(redis ? ["rateLimit", "presets", "RedisStore"] : ["rateLimit", "presets"], "apilimiter-express"), ...(redis ? [from(["Redis"], "ioredis")] : [])];
}

function addDependencies(root: string, opts: AddOptions, edits: Edit[]) {
  const p = join(root, "package.json");
  if (!existsSync(p)) return;
  const raw = readFileSync(p, "utf8");
  const pkg = JSON.parse(raw);
  const want: Record<string, string> = { "apilimiter-express": "^0.1.0", ...(opts.redis ? { ioredis: "^5.0.0" } : {}) };
  const missing = Object.keys(want).filter((d) => !pkg.dependencies?.[d]);
  if (!missing.length) return;
  pkg.dependencies = { ...pkg.dependencies, ...Object.fromEntries(missing.map((d) => [d, want[d]])) };
  for (const d of missing) edits.push({ file: "package.json", line: 0, text: `dependency ${d}@${want[d]}` });
  const indent = raw.match(/^[ \t]+/m)?.[0] ?? "  ";
  if (opts.write) writeFileSync(p, JSON.stringify(pkg, null, indent) + (raw.endsWith("\n") ? "\n" : ""));
}

const lineAt = (text: string, pos: number) => text.slice(0, pos).split("\n").length;
const lineIndent = (text: string, pos: number) => text.slice(text.lastIndexOf("\n", pos - 1) + 1).match(/^[ \t]*/)![0];
