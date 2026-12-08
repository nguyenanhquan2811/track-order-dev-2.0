// Run from the repo root: node scripts/test-production-grants.mjs /absolute/path/to/pglite/dist/index.cjs
// No Prisma client, seed execution, external database or network.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const [enginePath] = process.argv.slice(2);
assert(enginePath && isAbsolute(enginePath), 'Pass the absolute path to the installed PGlite module');
const { PGlite } = await import(pathToFileURL(enginePath).href);

const prefix = 'production:';
const codes = [
  'view', 'mark_no_stock', 'create_cut_order', 'view_suppliers', 'create_supplier',
  'confirm_supplier_order', 'start_pulling', 'upload_receipt', 'confirm_warehouse_receipt',
  'start_cutting', 'finish_cutting',
];
const expected = {
  admin: codes,
  sales: ['view', 'create_cut_order'],
  coordinator: ['view', 'mark_no_stock', 'start_cutting', 'finish_cutting'],
  procurement: ['view', 'view_suppliers', 'create_supplier', 'confirm_supplier_order', 'start_pulling'],
  warehouse: ['view', 'upload_receipt', 'confirm_warehouse_receipt'],
  delivery: [],
  accountant: [],
};
const newRoleSlugs = ['procurement', 'warehouse'];
const fullCodes = (suffixes) => suffixes.map((code) => prefix + code).sort();

// Inspect literal seed declarations via the TypeScript AST. Never import or evaluate the seed.
const seed = ts.createSourceFile('prisma/seed.ts', await readFile('prisma/seed.ts', 'utf8'), ts.ScriptTarget.Latest, true);
assert.deepEqual(seed.parseDiagnostics, []);
function declaration(name, source = seed) {
  const node = source.statements.filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((entry) => entry.name.getText(source) === name)?.initializer;
  assert(node, `Missing declaration ${name} in ${source.fileName}`);
  return ts.isAsExpression(node) ? node.expression : node;
}
function properties(node) {
  assert(ts.isObjectLiteralExpression(node));
  const entries = node.properties.map((p) => {
    assert(ts.isPropertyAssignment(p) && ts.isIdentifier(p.name));
    return [p.name.text, p.initializer];
  });
  assert.equal(new Set(entries.map(([name]) => name)).size, entries.length);
  return entries;
}
function text(node) {
  assert(ts.isStringLiteral(node));
  return node.text;
}
function literalRows(node) {
  assert(ts.isArrayLiteralExpression(node));
  return node.elements.map((entry) => Object.fromEntries(properties(entry).map(([name, value]) => [name, text(value)])));
}
const seedPermissions = literalRows(declaration('PERMISSIONS'));
const seedRoles = literalRows(declaration('ROLES'));
const seedCodes = seedPermissions.map(({ code }) => code);
const seedProduction = seedPermissions.filter(({ code, group }) => code.startsWith(prefix) || group === 'production');
const registryPath = 'src/permissions/registry.ts';
const registrySource = ts.createSourceFile(registryPath, await readFile(registryPath, 'utf8'), ts.ScriptTarget.Latest, true);
assert.deepEqual(registrySource.parseDiagnostics, []);
const registry = Object.fromEntries(properties(declaration('PERMISSIONS', registrySource)));
const broadOrderPermission = text(Object.fromEntries(properties(registry.ORDER)).VIEW_ENTIRE);
const production = Object.fromEntries(properties(registry.PRODUCTION).map(([name, value]) => [name, text(value)]));
const productionCodes = Object.values(production).sort();
assert(seedCodes.includes(broadOrderPermission));
assert.deepEqual(productionCodes, fullCodes(codes));
assert.deepEqual(seedProduction.map(({ code }) => code).sort(), productionCodes);
assert(seedProduction.every(({ group }) => group === 'production'));
assert.deepEqual(seedRoles.map(({ slug }) => slug).sort(), Object.keys(expected).sort());
const seedGrants = Object.fromEntries(properties(declaration('ROLE_PERMISSIONS')).map(([slug, initializer]) => {
  if (slug === 'admin') {
    assert.equal(initializer.getText(seed), 'PERMISSIONS.map((p) => p.code)');
    return [slug, seedCodes];
  }
  assert(ts.isArrayLiteralExpression(initializer));
  return [slug, initializer.elements.map(text)];
}));
assert.deepEqual(Object.keys(seedGrants).sort(), Object.keys(expected).sort());
for (const [slug, suffixes] of Object.entries(expected)) {
  assert.deepEqual(seedGrants[slug].filter((code) => code.startsWith(prefix)).sort(), fullCodes(suffixes), slug);
  if (newRoleSlugs.includes(slug)) assert.deepEqual([...seedGrants[slug]].sort(), fullCodes(suffixes));
}
const demoUsers = declaration('DEMO_USERS');
assert(ts.isArrayLiteralExpression(demoUsers));
for (const entry of demoUsers.elements) {
  const roleSlug = text(Object.fromEntries(properties(entry)).roleSlug);
  assert(!newRoleSlugs.includes(roleSlug), `Unexpected demo assignment: ${roleSlug}`);
}
console.log('PASS seed declarations: exact production codes/matrix, only production grants for new roles, no new demo assignments');

const migration = (dir) => readFile(`prisma/migrations/${dir}/migration.sql`, 'utf8');
const grantSQL = await migration('20261207091000_add_order_production_grants');
const db = new PGlite('memory://');
const sortPairs = (pairs) => pairs.map(([slug, code]) => `${slug} ${code}`).sort();
async function snapshot() {
  return {
    roles: (await db.query('SELECT * FROM "roles" ORDER BY "id"')).rows,
    permissions: (await db.query('SELECT * FROM "permissions" ORDER BY "id"')).rows,
    grants: (await db.query('SELECT r."slug", p."code" FROM "role_permissions" rp JOIN "roles" r ON r."id" = rp."roleId" JOIN "permissions" p ON p."id" = rp."permissionId"')).rows.map(({ slug, code }) => [slug, code]),
    users: (await db.query('SELECT * FROM "users" ORDER BY "id"')).rows,
  };
}
try {
  // Replay the real RBAC table DDL and safe prerequisite migrations. Only the
  // authorizationVersion column is reproduced locally (no Supabase Realtime schemas).
  for (const dir of [
    '20250625142200_init',
    '20260702104819_make_role_optional_and_inactive_default',
    '20260825043000_add_user_session_version',
  ]) await db.exec(await migration(dir));
  await db.exec(`
    ALTER TABLE "users" ADD COLUMN "authorizationVersion" INTEGER NOT NULL DEFAULT 0;
    INSERT INTO "roles" ("slug", "name", "description", "updatedAt") VALUES
      ('admin', 'Admin', NULL, '2000-01-01'),
      ('sales', 'Sales', NULL, '2000-01-01'),
      ('coordinator', 'Coordinator', NULL, '2000-01-01'),
      ('procurement', 'Existing procurement', 'Keep this role', '2000-01-01'),
      ('delivery', 'Delivery', NULL, '2000-01-01'),
      ('accountant', 'Accountant', NULL, '2000-01-01'),
      ('custom', 'Custom', NULL, '2000-01-01');
  `);
  await db.query(`INSERT INTO "permissions" ("code", "description", "group") VALUES
      ($1, 'Existing broad permission', 'order'),
      ('custom:keep', 'Existing custom permission', 'custom'),
      ($2, 'Existing description', 'production'),
      ($3, 'Existing description', 'production')`, [broadOrderPermission, production.VIEW, production.CREATE_CUT_ORDER]);
  await db.query(`INSERT INTO "role_permissions" ("roleId", "permissionId")
    SELECT r."id", p."id" FROM (VALUES
      ('admin', $1), ('coordinator', $1),
      ('procurement', 'custom:keep'), ('custom', $2)
    ) AS g(slug, code)
    JOIN "roles" r ON r."slug" = g.slug JOIN "permissions" p ON p."code" = g.code`, [broadOrderPermission, production.VIEW]);
  await db.exec(`
    INSERT INTO "users" ("name", "phone_number", "password", "roleId", "isActive", "sessionVersion", "authorizationVersion", "updatedAt")
    SELECT r."slug", r."id"::text, 'fixture', r."id", true, 3, 7, '2000-01-01' FROM "roles" r;
    INSERT INTO "users" ("name", "phone_number", "password", "roleId", "isActive", "sessionVersion", "authorizationVersion", "updatedAt")
    VALUES ('inactive coordinator', 'inactive', 'fixture', (SELECT "id" FROM "roles" WHERE "slug" = 'coordinator'), false, 5, 9, '2000-01-01'),
           ('unassigned', 'unassigned', 'fixture', NULL, false, 8, 4, '2000-01-01');
  `);
  const before = await snapshot();
  await db.exec(grantSQL);
  const after = await snapshot();

  assert.deepEqual(after.roles.slice(0, before.roles.length), before.roles, 'existing role rows must not change');
  assert.deepEqual(after.roles.slice(before.roles.length).map(({ slug, name, description }) => ({ slug, name, description })),
    seedRoles.filter(({ slug }) => slug === 'warehouse').map(({ slug, name, description }) => ({ slug, name, description })));
  assert.deepEqual(after.permissions.slice(0, before.permissions.length), before.permissions, 'existing permission rows must not change');
  const newPermissions = after.permissions.slice(before.permissions.length).map(({ code, description, group }) => ({ code, description, group }));
  const existingCodes = new Set(before.permissions.map(({ code }) => code));
  const byCode = (a, b) => a.code.localeCompare(b.code);
  assert.deepEqual(newPermissions.sort(byCode), seedProduction.filter(({ code }) => !existingCodes.has(code)).sort(byCode));
  // Every matrix pair must be newly inserted; custom production grants are separate.
  const matrixPairs = Object.entries(expected).flatMap(([slug, suffixes]) =>
    fullCodes(suffixes).map((code) => [slug, code]));
  assert.deepEqual(sortPairs(after.grants), sortPairs([...before.grants, ...matrixPairs]));

  const changedIds = new Set(before.roles.filter(({ slug }) => ['admin', 'sales', 'coordinator', 'procurement'].includes(slug)).map(({ id }) => id));
  assert.deepEqual(after.users.map(({ updatedAt, ...user }, i) => {
    const changed = changedIds.has(user.roleId);
    if (changed) assert.notDeepEqual(updatedAt, before.users[i].updatedAt);
    else assert.deepEqual(updatedAt, before.users[i].updatedAt);
    return { ...user, authorizationVersion: user.authorizationVersion - Number(changed), updatedAt: before.users[i].updatedAt };
  }), before.users, 'only actual grant recipients change authorizationVersion; assignments and sessions remain unchanged');
  const bumped = after.users.filter((user, i) => user.authorizationVersion !== before.users[i].authorizationVersion).length;
  console.log(`PASS SQL apply: ${newPermissions.length} codes, ${matrixPairs.length} grants, ${bumped} authorizationVersion bumps; existing roles/grants and assignments preserved`);

  await db.exec(grantSQL);
  const replay = await snapshot();
  assert.deepEqual({ ...replay, grants: sortPairs(replay.grants) }, { ...after, grants: sortPairs(after.grants) });
  console.log('PASS SQL replay: no duplicate rows, grant/role/user changes or authorizationVersion bump');
} finally {
  await db.close();
}
