// Offline SQL contract fixture; pass the absolute entry of an already-installed
// @electric-sql/pglite. No network, app DB, project .env, or persistent data.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { isAbsolute } from "node:path";
import { pathToFileURL } from "node:url";
import { Prisma } from "@prisma/client";
import repository from "./repository.ts";

const supplied = process.argv[2];
if (!supplied || !isAbsolute(supplied)) throw new Error("Pass an absolute local PGlite module path");
const { PGlite } = await import(pathToFileURL(supplied).href);
const db = new PGlite();
const client = (conn) => ({
  async $queryRaw(parts, ...values) {
    const q = Prisma.sql(parts, ...values);
    return (await conn.query(q.text, q.values)).rows;
  },
  async $executeRaw(parts, ...values) {
    const q = Prisma.sql(parts, ...values);
    return (await conn.query(q.text, q.values)).affectedRows;
  },
});
const tx = client(db);
const sql = (dir) => readFile(`prisma/migrations/${dir}/migration.sql`, "utf8");
const {
  reserveReceipt, findReceipt, claimVerification, saveVerification, listVerifiedReceipts,
  discardUnconsumedReceipt, consumeReceiptEvidence, claimReceiptCleanup, forgetDeletedReceipt,
} = repository;
const caseId = (index) => `c${String(index).padStart(24, "0")}`;
const b = { orderId: 101, orderVersion: 10, caseId: caseId(1), cycle: 1, caseVersion: 3, actorId: 8 };
const input = (kind) => ({ kind, mimeType: "image/png", sizeBytes: 97 });
const reserve = (bound, kind) => db.transaction((c) => reserveReceipt(client(c), bound, input(kind)));
const reserveId = async (bound, kind) => (await reserve(bound, kind)).evidenceId;
const digest = "a".repeat(64);
const table = "public.production_receipt_evidence";

try {
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE TABLE "orders" (id integer PRIMARY KEY, version integer NOT NULL);
    CREATE TABLE "users" (id integer PRIMARY KEY);
    INSERT INTO "orders" VALUES (101, 10), (102, 10);
  `);
  await db.exec(await sql("20261207090000_add_order_production_foundation"));
  await db.exec(await sql("20261207090500_validate_order_production_case_identity"));
  const migration = await sql("20261207093000_add_production_receipt_evidence");
  await db.exec(migration);
  await db.exec(migration);
  await db.query(`INSERT INTO public.order_production_cases (id, "orderId", cycle, stage, version, "updatedAt")
    VALUES ($1, 101, 1, 'PULLING', 3, now()), ($2, 102, 1, 'PULLING', 3, now())`, [b.caseId, caseId(2)]);
  assert.equal((await db.query("SELECT relrowsecurity FROM pg_class WHERE oid = $1::regclass", [table])).rows[0].relrowsecurity, true);
  assert.equal((await db.query("SELECT count(*)::int AS n FROM pg_policies WHERE tablename = 'production_receipt_evidence'")).rows[0].n, 0);
  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec(`SET ROLE ${role}`);
    await assert.rejects(() => db.query(`SELECT id FROM ${table}`), (e) => e.code === "42501");
    await assert.rejects(() => db.query(`DELETE FROM ${table}`), (e) => e.code === "42501");
    await db.exec("RESET ROLE");
  }
  console.log("PASS apply + replay, RLS/no policy, client role read/write denied");

  const goods = await reserveId(b, "GOODS");
  const note = await reserveId(b, "DELIVERY_NOTE");
  assert.notEqual(goods, note);
  assert.match(goods, /^[0-9a-f-]{36}$/);
  const { verified, valid } = await findReceipt(tx, b, goods);
  assert.equal(verified, false);
  assert.equal(valid, true);
  const otherBindings = [
    { actorId: 9 }, { orderId: 102 }, { caseId: caseId(2) }, { cycle: 2 }, { caseVersion: 4 }, { orderVersion: 11 },
  ].map((crossed) => ({ ...b, ...crossed }));
  for (const other of otherBindings) {
    assert.equal(await findReceipt(tx, other, goods), undefined);
    assert.equal(await claimVerification(tx, other, goods), false);
    assert.equal(await saveVerification(tx, other, goods, digest), false);
    assert.equal(await discardUnconsumedReceipt(tx, other, goods), false);
    assert.equal(await discardUnconsumedReceipt(tx, other, goods, { pendingOnly: true }), false);
    assert.deepEqual(await consumeReceiptEvidence(tx, other), []);
  }
  assert.equal(await claimVerification(tx, b, goods), true);
  assert.equal(await claimVerification(tx, b, goods), false);
  assert.equal(await saveVerification(tx, b, goods, digest), true);
  assert.equal(await discardUnconsumedReceipt(tx, b, goods, { pendingOnly: true }), false);
  assert.equal(await saveVerification(tx, b, goods, digest), false);
  assert.deepEqual(await consumeReceiptEvidence(tx, b), []);
  assert.deepEqual(await listVerifiedReceipts(tx, b), [{ evidenceId: goods, kind: "GOODS" }]);
  assert.equal(await claimVerification(tx, b, note), true);
  assert.equal(await saveVerification(tx, b, note, digest), true);
  for (const kind of ["GOODS", "DELIVERY_NOTE"]) {
    for (let n = 0; n < 2; n++) {
      assert.equal(await saveVerification(tx, b, await reserveId(b, kind), digest), true);
    }
    assert.equal(await reserve(b, kind), undefined);
  }
  assert.equal((await listVerifiedReceipts(tx, b)).length, 6);
  assert.deepEqual(await db.transaction((c) => consumeReceiptEvidence(client(c), b)), []);
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE consumed_at IS NOT NULL`)).rows[0].n, 0);
  for (const other of otherBindings) {
    assert.equal(await discardUnconsumedReceipt(tx, other, note), false);
    assert.deepEqual(await db.transaction((c) => consumeReceiptEvidence(client(c), other)), []);
  }
  assert.equal(await discardUnconsumedReceipt(tx, b, note), true, "verified unconsumed proof must release a slot");
  assert.equal(await discardUnconsumedReceipt(tx, b, note), false);
  assert.equal(await findReceipt(tx, b, note), undefined);
  assert.equal((await listVerifiedReceipts(tx, b)).length, 5);
  const discardedDistinct = await reserveId(b, "DELIVERY_NOTE");
  assert.equal(await saveVerification(tx, b, discardedDistinct, "b".repeat(64)), true);
  assert.equal(await discardUnconsumedReceipt(tx, b, discardedDistinct), true);
  assert.deepEqual(await db.transaction((c) => consumeReceiptEvidence(client(c), b)), [], "discard first excludes the only distinct proof");
  assert.deepEqual(await claimReceiptCleanup(tx, 8), [], "discard does not bypass quarantine");
  const differentNote = await reserveId(b, "DELIVERY_NOTE");
  assert.equal(await saveVerification(tx, b, differentNote, "b".repeat(64)), true);
  const allKinds = ["DELIVERY_NOTE", "DELIVERY_NOTE", "DELIVERY_NOTE", "GOODS", "GOODS", "GOODS"];
  await assert.rejects(() => db.transaction(async (c) => {
    const inTx = client(c);
    assert.deepEqual((await consumeReceiptEvidence(inTx, b)).sort(), allKinds);
    throw new Error("simulated audit rollback");
  }), /simulated audit rollback/);
  assert.equal((await listVerifiedReceipts(tx, b)).length, 6);
  assert.deepEqual((await db.transaction((c) => consumeReceiptEvidence(client(c), b))).sort(), allKinds);
  assert.equal(await discardUnconsumedReceipt(tx, b, differentNote), false, "consume first protects the committed proof");
  assert.deepEqual(await consumeReceiptEvidence(tx, b), []);
  console.log("PASS exact binding, duplicate saturation and discard/replacement recovery, both discard/consume orders, verify CAS, tx rollback and replay");

  const alt = { ...b, orderId: 102, caseId: caseId(2) };
  const live = await reserveId(alt, "GOODS");
  assert.equal(await saveVerification(tx, alt, live, digest), true);
  const abandoned = await reserveId(alt, "DELIVERY_NOTE");
  const discarded = await reserveId(alt, "DELIVERY_NOTE");
  assert.equal(await discardUnconsumedReceipt(tx, alt, discarded), true);
  assert.equal(await saveVerification(tx, alt, discarded, digest), false);
  await db.query(`UPDATE ${table} SET created_at = now() - interval '26 hours'`);
  await db.query(`UPDATE ${table} SET expires_at = now() - interval '25 hours' WHERE id = ANY($1::uuid[])`, [[abandoned, discarded]]);
  assert.equal((await findReceipt(tx, alt, abandoned)).valid, false);
  assert.equal(await claimVerification(tx, alt, abandoned), false);
  assert.equal(await saveVerification(tx, alt, abandoned, digest), false);
  const first = await claimReceiptCleanup(tx, 1);
  assert.equal(first.length, 1);
  const second = await claimReceiptCleanup(tx, 8);
  assert.deepEqual([...first, ...second].map((r) => r.evidenceId).sort(), [abandoned, discarded, note, discardedDistinct].sort());
  assert.deepEqual(await claimReceiptCleanup(tx, 8), []);
  await forgetDeletedReceipt(tx, first[0].evidenceId);
  await db.query(`UPDATE ${table} SET retry_cleanup_at = now() - interval '1 minute' WHERE id = $1`, [second[0].evidenceId]);
  assert.deepEqual((await claimReceiptCleanup(tx, 8)).map((r) => r.evidenceId), [second[0].evidenceId]);
  // No later cycle can reclaim an old file; removing order/case preserves confirmed evidence.
  await db.query("DELETE FROM public.orders WHERE id = 101");
  await db.query("UPDATE public.orders SET version = 11 WHERE id = 102");
  assert.deepEqual((await claimReceiptCleanup(tx, 8)).map((r) => r.evidenceId), [live]);
  await forgetDeletedReceipt(tx, goods); // deletion helper is fail-closed for referenced rows too
  assert.equal((await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE consumed_at IS NOT NULL AND discarded_at IS NULL`)).rows[0].n, 6);
  console.log("PASS quarantine, expiry, cancel, bounded cleanup lease/retry, stale/hard-delete, committed references protected");

  for (let n = 0; n < 3; n++) assert.ok(await reserve({ ...b, orderVersion: 12 }, "GOODS"));
  assert.equal(await reserve({ ...b, orderVersion: 12 }, "GOODS"), undefined);
  for (let n = 0; n < 9; n++) assert.ok(await reserve({ ...b, orderVersion: 13 + n }, "DELIVERY_NOTE"));
  assert.equal(await reserve({ ...alt, orderVersion: 12 }, "DELIVERY_NOTE"), undefined);
  for (let n = 0; n < 12; n++) assert.ok(await reserve({ ...b, actorId: 9, orderVersion: 30 + n }, "GOODS"));
  assert.equal(await reserve({ ...b, actorId: 10, orderVersion: 50 }, "GOODS"), undefined);
  console.log("PASS exact slot cap, actor cross-order rate and order cross-actor rate");

  await db.query(`UPDATE ${table} SET created_at = now() - interval '26 hours'`);
  const retries = { ...alt, actorId: 88, orderVersion: 70 };
  for (let n = 0; n < 3; n++) {
    const pending = await reserveId(retries, "GOODS");
    assert.equal(await claimVerification(tx, retries, pending), true);
    assert.equal(await discardUnconsumedReceipt(tx, retries, pending, { pendingOnly: true }), true);
    assert.equal(await saveVerification(tx, retries, pending, digest), false, "late verifier cannot revive a rejected ticket");
  }
  const next = await reserveId(retries, "GOODS");
  assert.equal(await saveVerification(tx, retries, next, digest), true);
  assert.equal(await discardUnconsumedReceipt(tx, retries, next, { pendingOnly: true }), false);
  assert.equal((await listVerifiedReceipts(tx, retries)).length, 1);
  for (let n = 0; n < 8; n++) assert.ok(await reserve({ ...retries, orderVersion: 71 + n }, "GOODS"));
  assert.equal(await reserve(retries, "DELIVERY_NOTE"), undefined, "released slots still count toward the actor budget");
  console.log("PASS three rejected uploads release slots without dropping quota or reviving late proofs");
} finally {
  await db.close();
}
