import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import test from "node:test";

const root = new URL("../../../", import.meta.url).pathname;
const SERVER_ONLY = /^(?:node:|server-only$|pg$|crypto$|fs$)/;
const IMPORT = /^(?:import|export)\s+(?!type\b)[^'"]*?from\s+['"]([^'"]+)['"]|^import\s+['"]([^'"]+)['"]/gm;

function resolve(from: string, spec: string): string | null {
  const base = spec.startsWith("@/") ? join(root, spec.slice(2)) : spec.startsWith(".") ? normalize(join(dirname(from), spec)) : null;
  if (!base) return null;
  return [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts")].find((candidate) => existsSync(candidate) && !candidate.endsWith("/")) ?? null;
}

function serverImportChain(start: string): string[] | null {
  const seen = new Set<string>();
  const stack: string[][] = [[start]];
  while (stack.length) {
    const chain = stack.pop()!;
    const file = chain[chain.length - 1]!;
    if (seen.has(file)) continue;
    seen.add(file);
    let source: string;
    try { source = readFileSync(file, "utf8"); } catch { continue; }
    for (const match of source.matchAll(IMPORT)) {
      const spec = match[1] ?? match[2]!;
      if (SERVER_ONLY.test(spec)) return [...chain, spec].map((item) => item.replace(root, ""));
      const next = resolve(file, spec);
      if (next) stack.push([...chain, next]);
    }
  }
  return null;
}

test("client components never pull server-only modules into the browser bundle", () => {
  const offenders: string[] = [];
  for (const dir of ["app", "components"]) {
    for (const entry of readdirSync(join(root, dir), { recursive: true }) as string[]) {
      if (!/\.tsx?$/.test(entry)) continue;
      const file = join(root, dir, entry);
      if (!/^['"]use client['"]/m.test(readFileSync(file, "utf8"))) continue;
      const chain = serverImportChain(file);
      if (chain) offenders.push(chain.join(" -> "));
    }
  }
  assert.deepEqual(offenders, []);
});
