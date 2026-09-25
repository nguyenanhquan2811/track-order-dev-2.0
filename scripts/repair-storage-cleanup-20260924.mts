/** Repair the verified September 22-24 incident only. Never deletes orders. */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { Prisma, PrismaClient } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";
import { normalizeStoragePath, verifyStorageObjectsAbsent } from "../src/infrastructure/storageObjects";

const db = new PrismaClient({ log: [] });
const project = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).origin;
const storage = createClient(project, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
  global: { fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(15000) }) },
});
const [mode, filename] = process.argv.slice(2);
type Target = { bucket: string; path: string; sizeBytes: number; completed?: boolean };
type Item = { id: string; runId: string; orderId: number; targets: Target[]; confirmedBytesBefore: string };
type ObjectRow = { id: string; bucket: string; path: string; bytes: string; version: string | null };
type Manifest = { version: 2; project: string; createdAt: string; items: Item[]; objects: ObjectRow[]; storageBytesBefore: string };
const key = (t: { bucket: string; path: string }) => `${t.bucket}/${t.path}`;
const normalize = (t: Target): Target => ({ ...t, path: normalizeStoragePath(t.bucket, t.path, project), completed: true });
const flat = (items: Item[]) => items.flatMap(i => i.targets.map(normalize));
function validate(items: Item[]) {
  const keys = new Set<string>();
  for (const item of items) for (const raw of item.targets) {
    const t = normalize(raw);
    // This repair is deliberately limited to the confirmed legacy photos incident.
    if (t.bucket !== "photos" || !t.path.startsWith(`orders/${item.orderId}/`) ||
        !/^[\w/.-]+$/.test(t.path) || !Number.isSafeInteger(t.sizeBytes) || t.sizeBytes < 0 || keys.has(key(t))) {
      throw new Error("MANIFEST_TARGET_OUT_OF_SCOPE");
    }
    keys.add(key(t));
  }
}
async function assertUnreferenced(tx: Prisma.TransactionClient, items: Item[]) {
  const orderCount = await tx.order.count({ where: { id: { in: items.map(i => i.orderId) } } });
  if (orderCount) throw new Error("ORDER_STILL_EXISTS");
  const orderIds = items.map(i => i.orderId);
  const relations = await Promise.all([
    tx.deliveryPhoto.count({ where: { orderId: { in: orderIds } } }),
    tx.orderStatusLog.count({ where: { orderId: { in: orderIds } } }),
    tx.trackingToken.count({ where: { orderId: { in: orderIds } } }),
    tx.paymentIntent.count({ where: { orderId: { in: orderIds } } }),
    tx.paymentReviewCase.count({ where: { orderId: { in: orderIds } } }),
    tx.notificationEvent.count({ where: { orderId: { in: orderIds } } }),
  ]);
  if (relations.some(count => count !== 0)) throw new Error("DATABASE_RELATIONS_REMAIN");
  const targets = JSON.stringify(flat(items));
  const refs = await tx.$queryRaw<{ count: bigint }[]>`
    WITH t AS (SELECT value->>'bucket' AS bucket, value->>'path' AS path FROM jsonb_array_elements(${targets}::jsonb)),
    refs AS MATERIALIZED (
      SELECT 'photos' AS bucket, "filePath" AS path FROM delivery_photos
      UNION ALL SELECT 'photos', "thumbnailPath" FROM delivery_photos WHERE "thumbnailPath" IS NOT NULL
      UNION ALL SELECT "storageBucket", "storageKey" FROM payment_evidence_files WHERE "storageKey" IS NOT NULL
      UNION ALL SELECT "storageBucket", "storageKey" FROM payment_evidence_upload_tickets
    ), normalized AS MATERIALIZED (
      SELECT bucket, CASE WHEN path ~ '^https?://' THEN regexp_replace(split_part(path,'?',1),'^https?://[^/]+/storage/v1/object/(public|sign|authenticated)/[^/]+/','') ELSE path END AS path FROM refs
    )
    SELECT COUNT(*)::bigint AS count FROM normalized r JOIN t ON r.bucket=t.bucket AND r.path=t.path
  `;
  if (refs[0].count !== BigInt(0)) throw new Error("LIVE_STORAGE_REFERENCE");
}
async function objects(tx: Prisma.TransactionClient, items: Item[]) {
  return tx.$queryRaw<ObjectRow[]>`
    WITH t AS (SELECT value->>'bucket' AS bucket, value->>'path' AS path FROM jsonb_array_elements(${JSON.stringify(flat(items))}::jsonb))
    SELECT o.id::text AS id, o.bucket_id AS bucket, o.name AS path, (o.metadata->>'size') AS bytes, o.version
    FROM storage.objects o JOIN t ON o.bucket_id=t.bucket AND o.name=t.path
  `;
}
async function totalStorage(tx: Prisma.TransactionClient) {
  const rows = await tx.$queryRaw<{ bytes: string }[]>`SELECT COALESCE(SUM((metadata->>'size')::bigint),0)::text AS bytes FROM storage.objects`;
  return rows[0].bytes;
}
async function audit() {
  if (existsSync(filename)) throw new Error("MANIFEST_ALREADY_EXISTS");
  const manifest = await db.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    await tx.$executeRawUnsafe("SET LOCAL statement_timeout = '15000ms'");
    const rows = await tx.storageCleanupItem.findMany({ where: {
      status: "COMPLETED", databaseDeletedAt: { not: null },
      run: { runDate: { gte: new Date("2026-09-22T00:00:00Z"), lte: new Date("2026-09-24T00:00:00Z") } },
    }, orderBy: { id: "asc" } });
    const items: Item[] = rows.map(r => ({ id: r.id, runId: r.runId, orderId: r.orderIdSnapshot,
      targets: r.storageTargets as unknown as Target[], confirmedBytesBefore: r.confirmedFreedBytes.toString() }));
    validate(items);
    if (items.length !== 600 || flat(items).length !== 2153) throw new Error("INCIDENT_SCOPE_CHANGED");
    console.log(JSON.stringify({ phase: "audit-references", items: items.length }));
    await assertUnreferenced(tx, items);
    const existing = await objects(tx, items);
    if (existing.length !== 2151) throw new Error("INCIDENT_OBJECT_COUNT_CHANGED");
    const expected = new Map(flat(items).map(t => [key(t), t.sizeBytes]));
    if (existing.some(o => Number(o.bytes) !== expected.get(key(o)))) throw new Error("OBJECT_SIZE_CHANGED");
    return { version: 2 as const, project, createdAt: new Date().toISOString(), items, objects: existing, storageBytesBefore: await totalStorage(tx) };
  }, { timeout: 45000 });
  for (const runId of new Set(manifest.items.map(i => i.runId))) {
    const objectKeys = new Set(manifest.objects.map(key));
    const t = flat(manifest.items.filter(i => i.runId === runId)).find(t => objectKeys.has(key(t)))!;
    const result = await storage.storage.from(t.bucket).info(t.path);
    if (result.error || result.data?.size !== t.sizeBytes) throw new Error("STORAGE_API_VERIFICATION_FAILED");
  }
  writeFileSync(filename, JSON.stringify(manifest, null, 2), { mode: 0o600, flag: "wx" });
  console.log(JSON.stringify({ auditedItems: manifest.items.length, files: manifest.objects.length,
    bytes: manifest.objects.reduce((n,o) => n + Number(o.bytes), 0), liveReferences: 0, storageBytesBefore: manifest.storageBytesBefore, storageApiSamplesVerified: 3 }));
}
async function apply() {
  const manifest = JSON.parse(readFileSync(filename, "utf8")) as Manifest;
  if (manifest.version !== 2 || manifest.project !== project || manifest.items.length !== 600 || manifest.objects.length !== 2151) throw new Error("INVALID_MANIFEST");
  validate(manifest.items);
  const expected = new Map(manifest.objects.map(o => [key(o), o]));
  const journal = `${filename}.journal.jsonl`;
  const acknowledged = new Set<string>();
  if (existsSync(journal)) for (const line of readFileSync(journal, "utf8").trim().split("\n").filter(Boolean)) {
    const row = JSON.parse(line) as { removed?: string[] };
    for (const name of row.removed ?? []) acknowledged.add(name);
  }
  for (let offset = 0; offset < manifest.items.length; offset += 20) {
    const batch = manifest.items.slice(offset, offset + 20);
    await db.$transaction(async tx => {
      // Lock incident rows; completed rows are never claimed by the normal worker.
      await tx.$queryRaw`SELECT id FROM storage_cleanup_items WHERE id IN (${Prisma.join(batch.map(i => Prisma.sql`${i.id}::uuid`))}) ORDER BY id FOR UPDATE`;
      const rows = await tx.storageCleanupItem.findMany({ where: { id: { in: batch.map(i => i.id) } } });
      for (const item of batch) {
        const row = rows.find(r => r.id === item.id);
        if (!row || row.status !== "COMPLETED" || !row.databaseDeletedAt || row.orderIdSnapshot !== item.orderId || row.runId !== item.runId ||
            JSON.stringify((row.storageTargets as unknown as Target[]).map(normalize)) !== JSON.stringify(item.targets.map(normalize))) throw new Error("ITEM_CHANGED");
      }
      await assertUnreferenced(tx, batch);
      const before = await objects(tx, batch);
      if (before.some(o => o.id !== expected.get(key(o))?.id || o.bytes !== expected.get(key(o))?.bytes || o.version !== expected.get(key(o))?.version)) throw new Error("STORAGE_OBJECT_REPLACED");
      if (before.length) {
        const paths = before.map(o => o.path);
        const { data, error } = await storage.storage.from("photos").remove(paths);
        if (error) throw new Error("STORAGE_REMOVE_FAILED");
        const names = (data ?? []).filter(o => paths.includes(o.name)).map(o => `photos/${o.name}`);
        // Durable acknowledgement before DB commit makes retries avoid double-counting.
        appendFileSync(journal, JSON.stringify({ at: new Date().toISOString(), removed: names }) + "\n", { mode: 0o600, flush: true });
        names.forEach(p => acknowledged.add(p));
      }
      await verifyStorageObjectsAbsent(storage.storage.from("photos"), flat(batch).map(t => t.path));
      if ((await objects(tx, batch)).length) throw new Error("OBJECTS_STILL_PRESENT");
      for (const item of batch) {
        const targets = item.targets.map(normalize);
        const freed = targets.reduce((n,t) => n + (acknowledged.has(key(t)) ? BigInt(expected.get(key(t))!.bytes) : BigInt(0)), BigInt(item.confirmedBytesBefore));
        await tx.storageCleanupItem.update({ where: { id: item.id }, data: {
          storageTargets: targets as unknown as Prisma.InputJsonValue, confirmedFreedBytes: freed,
          storageCompletedAt: item.targets.length ? new Date() : undefined, lastError: null,
        } });
      }
      for (const runId of new Set(batch.map(i => i.runId))) {
        const totals = await tx.storageCleanupItem.aggregate({ where: { runId }, _sum: { confirmedFreedBytes: true } });
        await tx.storageCleanupRun.update({ where: { id: runId }, data: {
          confirmedFreedBytes: totals._sum.confirmedFreedBytes ?? BigInt(0), storageBytesAfter: BigInt(await totalStorage(tx)),
        } });
      }
    }, { timeout: 60000, maxWait: 10000 });
    console.log(JSON.stringify({ processed: Math.min(offset + 20, manifest.items.length), total: manifest.items.length, acknowledgedFiles: acknowledged.size }));
  }
  const verification = await db.$transaction(async tx => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");
    await assertUnreferenced(tx, manifest.items);
    const remaining = await objects(tx, manifest.items);
    const totals = await tx.storageCleanupItem.aggregate({ where: { id: { in: manifest.items.map(i => i.id) } }, _sum: { confirmedFreedBytes: true } });
    return { remainingOrders: 0, remainingDatabaseRelations: 0, liveFileReferences: 0, remainingObjects: remaining.length,
      acknowledgedFiles: acknowledged.size, reclaimedBytes: [...acknowledged].reduce((n,k) => n + BigInt(expected.get(k)!.bytes), BigInt(0)).toString(),
      confirmedFreedBytes: totals._sum.confirmedFreedBytes?.toString(), storageBytesAfter: await totalStorage(tx) };
  }, { timeout: 30000 });
  if (verification.remainingObjects) throw new Error("INCOMPLETE_REPAIR");
  const verifiedAt = new Date();
  await db.storageCleanupRun.updateMany({
    where: { id: { in: [...new Set(manifest.items.map(item => item.runId))] }, status: "COMPLETED" },
    data: { finishedAt: verifiedAt, storageBytesAfter: BigInt(verification.storageBytesAfter), lastError: null },
  });
  writeFileSync(`${filename}.result.json`, JSON.stringify({ verifiedAt: verifiedAt.toISOString(), ...verification }, null, 2), { mode: 0o600 });
  console.log(JSON.stringify(verification));
}
try {
  if (!filename || !["--audit", "--apply"].includes(mode)) throw new Error("Use --audit manifest.json or --apply manifest.json");
  await (mode === "--audit" ? audit() : apply());
} catch (error) {
  // Never print client initialization messages: they may contain connection details.
  console.error(JSON.stringify({ failed: true, reason: error instanceof Error && /^[A-Z_]+$/.test(error.message) ? error.message : "REPAIR_FAILED", errorType: error instanceof Error ? error.name : "unknown" }));
  process.exitCode = 1;
} finally { await db.$disconnect(); }
