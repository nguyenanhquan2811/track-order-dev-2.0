import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, normalize, relative, resolve } from "node:path";

const projectRoot = resolve(import.meta.dirname, "..");
const sourceRoot = join(projectRoot, "src");
const sourceFiles = [];
const repositoryPermissionFiles = [];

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

function collectPermissionReferences(directory) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory)) {
    const absolute = join(directory, entry);
    if (statSync(absolute).isDirectory()) collectPermissionReferences(absolute);
    else if ([".ts", ".tsx", ".mjs", ".sql"].includes(extname(absolute))) repositoryPermissionFiles.push(absolute);
  }
}

collectPermissionReferences(join(projectRoot, "prisma"));
collectPermissionReferences(join(projectRoot, "scripts"));
const graph = new Map(sourceFiles.map((file) => [normalize(file), []]));
const errors = [];
const permissionRegistryFile = join(sourceRoot, "permissions", "registry.ts");
const permissionCodes = [...readFileSync(permissionRegistryFile, "utf8").matchAll(/:\s*["']([^"']+:[^"']+)["']/g)]
  .map((match) => match[1]);
// Production exceptions are data catalogs, public-token boundaries, the V1
// dashboard parity policy, and temporary legacy adapters covered by parity tests.
const permissionCheckAllowlist = [
  "src/lib/authorization/",
  "src/modules/authz/",
  "src/permissions/",
  "src/lib/crypto.ts",
  "src/modules/orders/application/queries/getDashboardStats.ts",
  "src/modules/orders/transitions.ts",
];
const permissionRegistryAllowlist = [
  ...permissionCheckAllowlist,
  "src/modules/notifications/catalog.ts",
  "src/modules/notifications/presentation.ts",
  "src/modules/notifications/recipients/resolveRecipients.ts",
  "src/modules/orders/application/commands/updateDeliveryFromPanel.ts",
  "src/modules/orders/application/commands/assignDriver.ts",
  "src/modules/orders/application/queries/getOrderById.ts",
  "src/modules/roles/actions.ts",
  // Public tracking scopes are an independent protocol catalog. One scope
  // intentionally shares the payment:view spelling with an internal permission.
  "src/modules/tracking/domain/scopes.ts",
];
const permissionCodeAccessAllowlist = [
  "src/modules/authz/server/getCurrentActor.ts",
  "src/infrastructure/credentialsAuth.ts",
  "src/infrastructure/sessionClaims.ts",
  "src/modules/notifications/recipients/resolveRecipients.ts",
  "src/app/(dashboard)/settings/notifications/PermissionSelect.tsx",
  "src/app/(dashboard)/settings/notifications/PermissionMultiSelect.tsx",
  "prisma/seed.ts",
  "scripts/check-boundaries.mjs",
];
const repositoryPermissionLiteralAllowlist = [
  "prisma/seed.ts",
  "prisma/migrations/",
  "scripts/check-boundaries.mjs",
];
const isAllowed = (file, allowlist) => allowlist.some((entry) => entry.endsWith("/") ? file.startsWith(entry) : file === entry);
const importPattern = /(?:import|export)\s+(?:type\s+)?(?:[^"']*?\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;

for (const source of sourceFiles) {
  const content = readFileSync(source, "utf8");
  const sourceRelative = relative(projectRoot, source).replaceAll("\\", "/");
  const production = !sourceRelative.endsWith(".test.ts") && !sourceRelative.endsWith(".test.tsx") && !sourceRelative.includes("/__tests__/");
  if (production && /(?:requirePermissionV2|hasPermission|hasAnyPermission)\s*\(|permissions\s*\.\s*includes\s*\(/.test(content) && !isAllowed(sourceRelative, permissionCheckAllowlist)) {
    errors.push(`${sourceRelative}: direct permission evaluation is outside the documented allowlist`);
  }
  if (production && /from\s+["']@\/permissions\/registry["']/.test(content) && !isAllowed(sourceRelative, permissionRegistryAllowlist)) {
    errors.push(`${sourceRelative}: imports permission registry outside the documented allowlist`);
  }
  if (production && !isAllowed(sourceRelative, permissionRegistryAllowlist)) {
    const rawPermission = permissionCodes.find((permission) =>
      content.includes(`"${permission}"`) || content.includes(`'${permission}'`));
    if (rawPermission) errors.push(`${sourceRelative}: raw permission literal ${rawPermission} is outside the documented allowlist`);
  }
  if (production && /\bpermission\s*\.\s*code\b/.test(content) && !isAllowed(sourceRelative, permissionCodeAccessAllowlist)) {
    errors.push(`${sourceRelative}: permission.code access is outside the documented allowlist`);
  }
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
    if (sourceRelative.startsWith("src/lib/authorization/") && targetRelative.startsWith("src/modules/authz/")) {
      errors.push(`${sourceRelative}: authorization kernel imports legacy authz module ${targetRelative}`);
    }
    if (isClient && targetRelative.startsWith("src/lib/authorization/") && targetRelative.endsWith(".server.ts")) {
      errors.push(`${sourceRelative}: client code imports authorization server module ${targetRelative}`);
    }
  }
}

for (const file of repositoryPermissionFiles) {
  const content = readFileSync(file, "utf8");
  const fileRelative = relative(projectRoot, file).replaceAll("\\", "/");
  const rawPermission = permissionCodes.find((permission) =>
    content.includes(`"${permission}"`) || content.includes(`'${permission}'`));
  if (rawPermission && !isAllowed(fileRelative, repositoryPermissionLiteralAllowlist)) {
    errors.push(`${fileRelative}: raw permission literal ${rawPermission} is outside the documented repository allowlist`);
  }
  if (/\bpermission\s*\.\s*code\b/.test(content) && !isAllowed(fileRelative, permissionCodeAccessAllowlist)) {
    errors.push(`${fileRelative}: permission.code access is outside the documented repository allowlist`);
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
