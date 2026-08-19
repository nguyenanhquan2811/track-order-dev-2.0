import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, relative, resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const sourceRoot = join(projectRoot, "src");
const sourceFiles = [];

function collect(directory) {
  for (const entry of readdirSync(directory)) {
    const absolute = join(directory, entry);
    if (statSync(absolute).isDirectory()) collect(absolute);
    else if ([".ts", ".tsx"].includes(extname(absolute)) && !absolute.endsWith(".d.ts")) sourceFiles.push(absolute);
  }
}

function resolveLocalImport(source, specifier) {
  let base;
  if (specifier.startsWith("@/")) base = join(sourceRoot, specifier.slice(2));
  else if (specifier.startsWith(".")) base = resolve(dirname(source), specifier);
  else return null;
  for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")]) {
    if (existsSync(candidate) && !statSync(candidate).isDirectory()) return normalize(candidate);
  }
  return null;
}

collect(sourceRoot);
const graph = new Map(sourceFiles.map((file) => [normalize(file), []]));
const errors = [];
const importPattern = /(?:import|export)\s+(?:type\s+)?(?:[^"']*?\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;

for (const source of sourceFiles) {
  const content = readFileSync(source, "utf8");
  const sourceRelative = relative(projectRoot, source).replaceAll("\\", "/");
  const isClient = /^\s*["']use client["'];/m.test(content.slice(0, 200));
  for (const match of content.matchAll(importPattern)) {
    const specifier = match[1] ?? match[2];
    const target = resolveLocalImport(source, specifier);
    if (!target) continue;
    graph.get(normalize(source)).push(target);
    const targetRelative = relative(projectRoot, target).replaceAll("\\", "/");

    if (sourceRelative.startsWith("src/app/") && /src\/modules\/[^/]+\/(?:application|commands)\//.test(targetRelative)) {
      errors.push(`${sourceRelative}: app code imports module internal ${targetRelative}`);
    }
    if (sourceRelative.startsWith("src/app/") && [
      "src/infrastructure/db.ts",
      "src/lib/supabaseServer.ts",
    ].includes(targetRelative)) {
      errors.push(`${sourceRelative}: app adapter imports database/storage client ${targetRelative}`);
    }
    if (sourceRelative.startsWith("src/shared/") && targetRelative.startsWith("src/app/")) {
      errors.push(`${sourceRelative}: shared code imports route code ${targetRelative}`);
    }
    if (isClient && [
      "src/infrastructure/db.ts",
      "src/lib/supabaseServer.ts",
      "src/shared/utils/sla.ts",
    ].includes(targetRelative)) {
      errors.push(`${sourceRelative}: client code imports server-only module ${targetRelative}`);
    }
  }
}

const visiting = new Set();
const visited = new Set();
const stack = [];
function visit(file) {
  if (visited.has(file)) return;
  if (visiting.has(file)) {
    const start = stack.indexOf(file);
    errors.push(`Import cycle: ${stack.slice(start).concat(file).map((item) => relative(projectRoot, item)).join(" -> ")}`);
    return;
  }
  visiting.add(file);
  stack.push(file);
  for (const dependency of graph.get(file) ?? []) visit(dependency);
  stack.pop();
  visiting.delete(file);
  visited.add(file);
}
for (const file of graph.keys()) visit(file);

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`Boundary and cycle check passed (${sourceFiles.length} source files).`);
}
