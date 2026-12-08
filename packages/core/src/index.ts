// Finds Express routes and whether a rate limiter protects them. Reads files only.
import ts from "typescript";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, relative } from "node:path";

export type Risk = "high" | "medium" | "low";

export interface Finding {
  rule: "unprotected-route" | "no-global-limiter" | "trust-proxy";
  risk: Risk;
  method?: string;
  path?: string;
  file?: string;
  line?: number;
  message: string;
}

const METHODS = new Set(["get", "post", "put", "patch", "delete", "all"]);
const LIMITER_PACKAGES = new Set(["apilimiter-express", "express-rate-limit", "express-slow-down", "rate-limiter-flexible"]);
const AUTH_PATH = /login|signin|signup|register|reset|forgot|otp|verify|token|auth|password/i;
const RISK_ORDER: Record<Risk, number> = { high: 0, medium: 1, low: 2 };

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name === "node_modules" || e.name === "dist" || e.name.startsWith(".")) return [];
    const p = join(dir, e.name);
    if (e.isDirectory()) return sourceFiles(p);
    return /\.(c|m)?(j|t)sx?$/.test(e.name) && !/\.d\.ts$/.test(e.name) ? [p] : [];
  });
}

const calleeName = (e: ts.Expression): string | undefined =>
  ts.isIdentifier(e) ? e.text : ts.isPropertyAccessExpression(e) ? e.name.text : undefined;

interface Route {
  method: string; path: string; obj: string; pos: number; line: number; protectedInline: boolean; file: string;
  /** offset of the first handler argument, where a limiter can be spliced in (direct routes only) */
  handlerPos?: number;
}

export type ScannedFile = ReturnType<typeof scanFile>;

function scanFile(file: string, root: string) {
  const text = readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const rel = relative(root, file).replaceAll("\\", "/");
  const limiterFns = new Set<string>(); // functions imported from limiter packages: rateLimit, RateLimiterMemory...
  const limiters = new Set<string>(); // variables holding a limiter middleware
  const routes: Route[] = [];
  const uses: { obj: string; pos: number }[] = []; // obj.use(limiter) with no path
  const appObjs = new Set<string>(); // const app = express()
  const appDecls: { name: string; end: number }[] = []; // end offset of `const app = express()` statements
  let trustProxy = false;
  let esm = false;
  // End of the leading import/require block: inserted code there runs before any app code.
  let importEnd = 0;
  let leading = true;
  for (const st of sf.statements) {
    const isImport = ts.isImportDeclaration(st);
    const isRequire = ts.isVariableStatement(st) && st.declarationList.declarations.every((d) => d.initializer && ts.isCallExpression(d.initializer) && calleeName(d.initializer.expression) === "require");
    const isDirective = ts.isExpressionStatement(st) && ts.isStringLiteral(st.expression); // "use strict"
    if (isImport) esm = true;
    if (leading && (isImport || isRequire || isDirective)) importEnd = st.end;
    else leading = false;
  }

  const isLimiter = (e: ts.Expression): boolean =>
    (ts.isIdentifier(e) && limiters.has(e.text)) ||
    (ts.isCallExpression(e) && limiterFns.has(calleeName(e.expression) ?? "")) ||
    (ts.isNewExpression(e) && limiterFns.has(calleeName(e.expression) ?? ""));

  const visit = (n: ts.Node) => {
    // import x from 'pkg' / import { a } from 'pkg' / const x = require('pkg')
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier) && LIMITER_PACKAGES.has(n.moduleSpecifier.text)) {
      const c = n.importClause;
      if (c?.name) limiterFns.add(c.name.text);
      if (c?.namedBindings && ts.isNamedImports(c.namedBindings)) c.namedBindings.elements.forEach((el) => limiterFns.add(el.name.text));
    }
    if (ts.isVariableDeclaration(n) && n.initializer) {
      const init = n.initializer;
      const reqArg = ts.isCallExpression(init) && calleeName(init.expression) === "require" ? init.arguments[0] : undefined;
      const isRequire = !!reqArg && ts.isStringLiteral(reqArg) && LIMITER_PACKAGES.has(reqArg.text);
      if (isRequire && ts.isIdentifier(n.name)) limiterFns.add(n.name.text);
      if (isRequire && ts.isObjectBindingPattern(n.name)) n.name.elements.forEach((el) => ts.isIdentifier(el.name) && limiterFns.add(el.name.text));
      if (ts.isIdentifier(n.name) && isLimiter(init)) limiters.add(n.name.text);
      if (ts.isIdentifier(n.name) && ts.isCallExpression(init) && calleeName(init.expression) === "express") {
        appObjs.add(n.name.text);
        appDecls.push({ name: n.name.text, end: n.parent.parent.end });
      }
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const method = n.expression.name.text;
      const args = n.arguments;
      const line = sf.getLineAndCharacterOfPosition(n.getStart()).line + 1;
      // x.set('trust proxy', ...) / x.enable('trust proxy')
      if ((method === "set" || method === "enable") && args[0] && ts.isStringLiteral(args[0]) && args[0].text === "trust proxy") trustProxy = true;
      // x.use(limiter) — path-less only; x.use('/api', limiter) counts as a route-scoped limiter, not global
      if (method === "use" && args.length >= 1 && !ts.isStringLiteralLike(args[0]) && args.some(isLimiter)) {
        uses.push({ obj: n.expression.expression.getText(sf), pos: n.getStart() });
      }
      if (METHODS.has(method) && args.length >= 2 && ts.isStringLiteralLike(args[0])) {
        routes.push({ method: method.toUpperCase(), path: args[0].text, obj: n.expression.expression.getText(sf), pos: n.getStart(), line, protectedInline: args.slice(1, -1).some(isLimiter), file: rel, handlerPos: args[1].getStart() });
      }
      // x.route('/p').get(h).post(h): walk down the chain to find route('/p')
      if (METHODS.has(method) && args.length >= 1 && !ts.isStringLiteralLike(args[0])) {
        let inner: ts.Expression = n.expression.expression;
        while (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression) && METHODS.has(inner.expression.name.text)) inner = inner.expression.expression;
        if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression) && inner.expression.name.text === "route" && inner.arguments[0] && ts.isStringLiteralLike(inner.arguments[0])) {
          routes.push({ method: method.toUpperCase(), path: inner.arguments[0].text, obj: inner.expression.expression.getText(sf), pos: inner.getStart(), line, protectedInline: args.slice(0, -1).some(isLimiter), file: rel });
        }
      }
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  const globalUses = uses.filter((u) => appObjs.has(u.obj));
  return { file, rel, text, esm, importEnd, appDecls, routes, uses, globalUses, trustProxy, usesLimiter: limiterFns.size > 0 };
}

export interface Config { ignore?: string[] }

export const ignored = (cfg: Config, method: string, path: string) =>
  (cfg.ignore ?? []).some((pattern) => {
    const [m, p] = pattern.includes(" ") ? pattern.split(" ") : [undefined, pattern];
    if (m && m.toUpperCase() !== method) return false;
    return p.endsWith("*") ? path.startsWith(p.slice(0, -1)) : path === p;
  });

export function scanProject(root: string) {
  const cfgPath = join(root, "apilimiter.config.json");
  const cfg: Config = existsSync(cfgPath) ? JSON.parse(readFileSync(cfgPath, "utf8")) : {};
  return { cfg, files: sourceFiles(root).map((f) => scanFile(f, root)) };
}

export const AUTH_ROUTE = AUTH_PATH;

export function audit(root: string): Finding[] {
  const { cfg, files } = scanProject(root);
  const hasGlobal = files.some((f) => f.globalUses.length > 0);
  const findings: Finding[] = [];

  for (const f of files) {
    for (const r of f.routes) {
      const coveredInFile = f.uses.some((u) => u.obj === r.obj && u.pos < r.pos);
      // shortcut: a global app.use(limiter) in any file covers routers in other files, ignoring mount order; follow imports when fixtures show it matters.
      const coveredGlobally = hasGlobal && f.globalUses.length === 0;
      if (r.protectedInline || coveredInFile || coveredGlobally || ignored(cfg, r.method, r.path)) continue;
      const risk: Risk = AUTH_PATH.test(r.path) ? "high" : r.method === "GET" ? "low" : "medium";
      findings.push({ rule: "unprotected-route", risk, method: r.method, path: r.path, file: r.file, line: r.line, message: `${r.method} ${r.path} has no rate limit` });
    }
  }
  if (files.some((f) => f.routes.length) && !hasGlobal) {
    findings.push({ rule: "no-global-limiter", risk: "high", message: "No app-wide rate limiter (app.use(limiter)); any route you forget is unprotected" });
  }
  if (files.some((f) => f.usesLimiter) && !files.some((f) => f.trustProxy)) {
    findings.push({ rule: "trust-proxy", risk: "medium", message: "Limits are keyed by client IP but 'trust proxy' is not set. Behind a proxy or load balancer every user shares one limit. Set app.set('trust proxy', <hops>)." });
  }
  return findings.sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk]);
}

export { add, type AddOptions, type Edit } from "./add.ts";
export { bench, type BenchOptions, type BenchResult } from "./bench.ts";
