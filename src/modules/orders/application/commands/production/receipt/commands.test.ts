import { OrderStatus, Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { createClient } from "@supabase/supabase-js";
import {
  confirmProductionReceiptAction, discardProductionReceiptAction, finalizeProductionReceiptAction,
  getProductionReceiptStatusAction, issueProductionReceiptAction,
} from "../../../../productionReceiptActions";
import { retryProductionReceiptVerification, uploadProductionReceipt } from "../../../../client/uploadProductionReceipt";
import { PERMISSIONS } from "@/permissions/registry";
import type { Actor } from "@/modules/authz/domain/actor";
import type { ReceiptBinding, ReceiptKind } from "./input";
import { RECEIPT_BUCKET, RECEIPT_MAX_BYTES, RECEIPT_MIME_TYPES } from "./input";
import { sweepProductionReceiptOrphans } from "./cleanup";
import { logger } from "@/infrastructure/logger";
import { ReceiptStorageError } from "../../../../server/productionReceiptStorage";

const m = vi.hoisted(() => ({
  tx: vi.fn(), actor: vi.fn(), prepare: vi.fn(), sign: vi.fn(), verify: vi.fn(), upload: vi.fn(), bucket: vi.fn(),
  compress: vi.fn(),
  advance: vi.fn(), reserve: vi.fn(), find: vi.fn(), claim: vi.fn(), save: vi.fn(), list: vi.fn(),
  consume: vi.fn(), discard: vi.fn(), claimCleanup: vi.fn(), forget: vi.fn(), remove: vi.fn(), privateStorage: vi.fn(),
}));
vi.mock("@/infrastructure/db", () => ({ prisma: { $transaction: m.tx } }));
vi.mock("@/infrastructure/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/modules/authz", () => ({ requireActor: m.actor, AuthorizationError: class extends Error {} }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("../../mutationSupport", () => ({ publishCommittedOrderMutation: vi.fn() }));
vi.mock("@/modules/notifications/persistence/prepareNotifications", () => ({ prepareOrderNotifications: vi.fn() }));
vi.mock("../../../../server/productionReceiptStorage", async (actual) => ({
  ...await actual<typeof import("../../../../server/productionReceiptStorage")>(),
  prepareReceiptUpload: m.prepare, verifyReceiptObject: m.verify, deleteReceiptObject: m.remove,
}));
vi.mock("../commands", () => ({ advanceProductionCommand: m.advance }));
vi.mock("./repository", () => ({
  reserveReceipt: m.reserve, findReceipt: m.find, claimVerification: m.claim, saveVerification: m.save,
  listVerifiedReceipts: m.list, consumeReceiptEvidence: m.consume, discardUnconsumedReceipt: m.discard,
  claimReceiptCleanup: m.claimCleanup, forgetDeletedReceipt: m.forget,
}));
vi.mock("@/lib/supabaseBrowserClient", () => ({ getSupabaseBrowser: () => ({ storage: { from: m.bucket } }) }));
vi.mock(import("@/shared/utils/upload-photos-helper"), async (actual) => ({
  ...await actual(), compressImage: m.compress,
}));
vi.mock("@/lib/supabaseServer", () => ({ createSupabaseAdminWithSignal: () => ({ storage: m.privateStorage() }) }));

const P = PERMISSIONS.PRODUCTION;
const who = (id: number, roleSlug: string, permissions: string[]): Actor => ({ id, roleSlug, permissions, name: "fixture", isActive: true, roleId: 1, phone: "" });
const warehouse = who(8, "warehouse", [P.VIEW, P.UPLOAD_RECEIPT, P.CONFIRM_WAREHOUSE_RECEIPT]);
const wrongRole = who(9, "procurement", [P.VIEW, P.START_PULLING]);
const evidenceId = "00000000-0000-4000-8000-000000000008";
const scope = { orderId: 101, orderVersion: 10, case: { caseId: `c${"1".repeat(24)}`, cycle: 1, caseVersion: 3 } };
const bound: ReceiptBinding = { actorId: warehouse.id, orderId: 101, orderVersion: 10, ...scope.case };
const issue = { ...scope, kind: "GOODS", mimeType: "image/png", sizeBytes: 3 };
const finalize = { ...scope, evidenceId };
const reservation = { evidenceId, kind: "GOODS" as const, sizeBytes: 3, mimeType: "image/png" as const, valid: true, verified: false };
const path = `101/GOODS-${evidenceId}`;
const storageTicket = { path, token: "fixture-only", bucket: "production-receipts" };
const verified = { evidenceId, kind: "GOODS", status: "VERIFIED" };
const order = { id: 101, orderStatus: OrderStatus.NO_STOCK, version: 10, createdById: 2, deliveryPersonId: null };
const active = { id: scope.case.caseId, orderId: 101, cycle: 1, version: 3, stage: "PULLING", closedAt: null };
let currentOrder: typeof order;
let currentCase: typeof active | null;
let saved: boolean;
const tx = {
  $queryRaw: (_sql: TemplateStringsArray, id: number) => id === currentOrder.id ? [{ id }] : [],
  order: { findUnique: () => currentOrder },
  orderProductionCase: { findFirst: () => currentCase },
};

beforeEach(() => {
  vi.resetAllMocks();
  currentOrder = { ...order };
  currentCase = { ...active };
  saved = false;
  m.actor.mockResolvedValue(warehouse);
  m.tx.mockImplementation((callback) => callback(tx));
  m.reserve.mockResolvedValue({ evidenceId, expiresAt: new Date(Date.now() + 60_000) });
  m.prepare.mockResolvedValue(m.sign);
  m.sign.mockResolvedValue(storageTicket);
  m.find.mockImplementation(async (_tx, binding: ReceiptBinding, id: string) =>
    binding.actorId === bound.actorId && id === evidenceId ? { ...reservation, verified: saved } : undefined);
  m.claim.mockResolvedValue(true);
  m.save.mockImplementation(async () => { saved = true; return true; });
  m.verify.mockResolvedValue("a".repeat(64));
  m.bucket.mockReturnValue({ uploadToSignedUrl: m.upload });
  m.consume.mockResolvedValue(["GOODS", "DELIVERY_NOTE"] satisfies ReceiptKind[]);
});

describe("private production receipt actions", () => {
  it("authorizes, reserves a scoped ticket, signs, then checks it again before returning", async () => {
    await expect(issueProductionReceiptAction(issue)).resolves.toMatchObject({ success: true, data: { evidenceId, ...storageTicket } });
    expect(m.reserve).toHaveBeenCalledWith(tx, bound, issue);
    expect(m.sign).toHaveBeenCalledWith({ ...bound, evidenceId, kind: "GOODS" });
    expect(m.find).toHaveBeenCalledWith(tx, bound, evidenceId);
    expect(m.actor).toHaveBeenCalledTimes(3);
  });

  it.each([
    { kind: "RECEIPT" }, { sizeBytes: 5 * 1024 * 1024 + 1 }, { mimeType: "application/pdf" }, { path: "other-folder" },
  ])("rejects invalid issue input before authorization or signer: %j", async (change) => {
    await expect(issueProductionReceiptAction({ ...issue, ...change })).resolves.toMatchObject({ success: false, error: { code: "INVALID_UPLOAD" } });
    expect(m.tx).not.toHaveBeenCalled();
    expect(m.sign).not.toHaveBeenCalled();
  });

  it("does not return a bearer after permission revocation during signing", async () => {
    m.sign.mockImplementationOnce(async () => { m.actor.mockResolvedValue(wrongRole); return storageTicket; });
    await expect(issueProductionReceiptAction(issue)).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(m.sign).toHaveBeenCalledOnce();
  });

  it("does not inspect the bucket for an out-of-scope actor or reserve after revocation during the precheck", async () => {
    m.actor.mockResolvedValueOnce(wrongRole);
    await expect(issueProductionReceiptAction(issue)).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(m.prepare).not.toHaveBeenCalled();
    m.prepare.mockImplementationOnce(async () => { m.actor.mockResolvedValue(wrongRole); return m.sign; });
    await expect(issueProductionReceiptAction(issue)).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(m.reserve).not.toHaveBeenCalled();
    expect(m.sign).not.toHaveBeenCalled();
  });

  it.each(["RECEIPT_BUCKET_MISSING", "RECEIPT_BUCKET_NOT_PRIVATE_OR_CONFIGURED"] as const)("reports %s without using a reservation or leaking provider details", async (reason) => {
    m.prepare.mockRejectedValueOnce(new ReceiptStorageError(reason));
    await expect(issueProductionReceiptAction(issue)).resolves.toMatchObject({ success: false, error: { code: "RECEIPT_STORAGE_NOT_READY" } });
    expect(m.reserve).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith("Production receipt operation failed", { operation: "issue", reason });
  });

  it("releases the bound slot if signing fails, without returning a capability", async () => {
    m.sign.mockRejectedValueOnce(new ReceiptStorageError("RECEIPT_SIGN_FAILED"));
    await expect(issueProductionReceiptAction(issue)).resolves.toMatchObject({ success: false, error: { code: "RECEIPT_SIGN_FAILED" } });
    expect(m.discard).toHaveBeenCalledWith(tx, bound, evidenceId, { pendingOnly: true });
  });

  it.each(["42P01", "42501"])("classifies the DB prerequisite without returning SQL or its message (%s)", async (code) => {
    m.reserve.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("test-private-sql-message", {
      code: "P2010", clientVersion: "fixture", meta: { code, message: "test-private-metadata" },
    }));
    const result = await issueProductionReceiptAction(issue);
    expect(result).toMatchObject({ success: false, error: { code: "RECEIPT_DATABASE_NOT_READY" } });
    expect(JSON.stringify(result)).not.toContain("test-private");
    expect(logger.error).toHaveBeenCalledWith("Production receipt operation failed", { operation: "issue", reason: "RECEIPT_DATABASE_NOT_READY", sqlState: code });
    expect(m.sign).not.toHaveBeenCalled();
  });

  it("honors reservation limits without signing", async () => {
    m.reserve.mockResolvedValue(undefined);
    await expect(issueProductionReceiptAction(issue)).resolves.toMatchObject({ success: false, error: { code: "RECEIPT_UPLOAD_LIMIT" } });
    expect(m.sign).not.toHaveBeenCalled();
  });

  it("denies a wrong role, a different authorized warehouse actor, or closed case", async () => {
    m.actor.mockResolvedValue(wrongRole);
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    m.actor.mockResolvedValue(who(10, "warehouse", warehouse.permissions));
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "INVALID_UPLOAD" } });
    m.actor.mockResolvedValue(warehouse);
    currentCase = null;
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(m.verify).not.toHaveBeenCalled();
  });

  it("rejects expired pending, nonexistent, or wrong-snapshot tickets without storage reads", async () => {
    m.find.mockResolvedValueOnce({ ...reservation, valid: false });
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "RECEIPT_TICKET_EXPIRED" } });
    await expect(finalizeProductionReceiptAction({ ...finalize, evidenceId: evidenceId.replace(/8$/, "9") })).resolves.toMatchObject({ success: false, error: { code: "INVALID_UPLOAD" } });
    await expect(finalizeProductionReceiptAction({ ...finalize, case: { ...scope.case, cycle: 2 } })).resolves.toMatchObject({ success: false, error: { code: "VERSION_CONFLICT" } });
    await expect(finalizeProductionReceiptAction({ ...finalize, orderId: 999 })).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(m.verify).not.toHaveBeenCalled();
  });

  it("rechecks versions after the storage read and never persists stale verification", async () => {
    m.verify.mockImplementation(async () => { currentOrder.version++; return "a".repeat(64); });
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "VERSION_CONFLICT" } });
    expect(m.save).not.toHaveBeenCalled();
  });

  it("rejects fake or missing objects without publishing a proof", async () => {
    m.verify.mockResolvedValue(null);
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "INVALID_UPLOAD" } });
    expect(m.save).not.toHaveBeenCalled();
    expect(m.discard).toHaveBeenCalledWith(tx, bound, evidenceId, { pendingOnly: true });
  });

  it("returns a concurrently verified proof instead of discarding it", async () => {
    m.verify.mockImplementationOnce(async () => { saved = true; return null; });
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: true, data: verified });
    expect(m.discard).not.toHaveBeenCalled();
  });

  it("does not publish VERIFIED when real decoding rejects the stored image", async () => {
    const impl = await vi.importActual<typeof import("../../../../server/productionReceiptStorage")>("../../../../server/productionReceiptStorage");
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: "red" } }).png().toBuffer();
    const idat = bytes.indexOf("IDAT");
    bytes.fill(0, idat + 4, idat + 4 + bytes.readUInt32BE(idat - 4));
    m.find.mockResolvedValue({ ...reservation, sizeBytes: bytes.length });
    m.privateStorage.mockReturnValue({
      getBucket: async () => ({ data: {
        id: RECEIPT_BUCKET, public: false, file_size_limit: RECEIPT_MAX_BYTES, allowed_mime_types: RECEIPT_MIME_TYPES,
      } }),
      from: () => ({
        info: async () => ({ data: { name: path, size: bytes.length, contentType: "image/png", bucketId: RECEIPT_BUCKET } }),
        download: () => ({ asStream: async () => ({ data: new ReadableStream({
          start(controller) { controller.enqueue(bytes); controller.close(); },
        }) }) }),
      }),
    });
    m.verify.mockImplementation(impl.verifyReceiptObject);
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "INVALID_UPLOAD" } });
    expect(m.privateStorage).toHaveBeenCalledOnce();
    expect(m.save).not.toHaveBeenCalled();
    expect(saved).toBe(false);
  });

  it("checks stored metadata, permits a single in-flight verifier, and replays a verified proof", async () => {
    let done!: (digest: string) => void;
    let started!: () => void;
    const readStarted = new Promise<void>((resolve) => { started = resolve; });
    m.verify.mockImplementation(() => new Promise<string>((resolve) => { done = resolve; started(); }));
    m.claim.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const first = finalizeProductionReceiptAction(finalize);
    await readStarted;
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "RECEIPT_VERIFY_RETRY" } });
    done("a".repeat(64));
    await expect(first).resolves.toMatchObject({ success: true, data: verified });
    await expect(finalizeProductionReceiptAction(finalize)).resolves.toMatchObject({ success: true, data: verified });
    expect(m.verify).toHaveBeenCalledOnce();
    expect(m.verify).toHaveBeenCalledWith({ ...bound, evidenceId, kind: "GOODS" }, reservation);
    expect(m.save).toHaveBeenCalledOnce();
  });

  it("signs the scoped proof for viewing and discards it without deleting storage or changing the snapshot", async () => {
    const viewUrl = "https://storage.test/signed-receipt";
    const createSignedUrls = vi.fn().mockResolvedValue({ data: [{ path, signedUrl: viewUrl }], error: null });
    const from = vi.fn().mockReturnValue({ createSignedUrls });
    m.privateStorage.mockReturnValue({ getBucket: async () => ({ data: { id: RECEIPT_BUCKET, public: false } }), from });
    m.list.mockResolvedValueOnce([{ ...storageTicket, evidenceId, kind: "GOODS" }]).mockResolvedValueOnce([]);
    await expect(getProductionReceiptStatusAction(scope)).resolves.toMatchObject({
      success: true, data: [{ ...verified, viewUrl }],
    });
    expect(from).toHaveBeenCalledWith(RECEIPT_BUCKET);
    expect(createSignedUrls).toHaveBeenCalledWith([path], 15 * 60);

    m.actor.mockResolvedValueOnce(wrongRole);
    await expect(getProductionReceiptStatusAction(scope)).resolves.toMatchObject({ success: false });
    expect(createSignedUrls).toHaveBeenCalledOnce();
    expect(m.list).toHaveBeenCalledWith(tx, bound);
    m.discard.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(discardProductionReceiptAction(finalize)).resolves.toMatchObject({ success: true, data: { discarded: true } });
    expect(m.discard).toHaveBeenCalledWith(tx, bound, evidenceId);
    await expect(getProductionReceiptStatusAction(scope)).resolves.toMatchObject({ success: true, data: [] });
    await expect(discardProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "INVALID_UPLOAD" } });
    expect(currentOrder).toEqual(order);
    expect(currentCase).toEqual(active);
    expect(m.remove).not.toHaveBeenCalled();
    expect(m.verify).not.toHaveBeenCalled();
  });

  it("derives discard owner from the session and rejects a wrong role, stale snapshot, or advanced stage", async () => {
    m.actor.mockResolvedValueOnce(who(10, "warehouse", warehouse.permissions));
    m.discard.mockResolvedValue(false);
    await expect(discardProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "INVALID_UPLOAD" } });
    expect(m.discard).toHaveBeenCalledWith(tx, { ...bound, actorId: 10 }, evidenceId);
    m.actor.mockResolvedValueOnce(wrongRole);
    await expect(discardProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    await expect(discardProductionReceiptAction({ ...finalize, case: { ...scope.case, cycle: 2 } })).resolves.toMatchObject({ success: false, error: { code: "VERSION_CONFLICT" } });
    currentCase = { ...active, stage: "WAREHOUSE_RECEIVED" };
    await expect(discardProductionReceiptAction(finalize)).resolves.toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(m.discard).toHaveBeenCalledOnce();
  });

  it("confirm action rejects caller claims and passes only a server-side verifier to B2b", async () => {
    await expect(confirmProductionReceiptAction({ ...scope, verifiedReceiptKinds: ["GOODS", "DELIVERY_NOTE"] })).resolves.toMatchObject({ success: false });
    expect(m.advance).not.toHaveBeenCalled();
    m.advance.mockImplementation(async (_input, verify) => verify(tx, bound));
    await expect(confirmProductionReceiptAction(scope)).resolves.toEqual(["GOODS", "DELIVERY_NOTE"]);
    expect(m.advance).toHaveBeenCalledWith({ ...scope, action: "CONFIRM_WAREHOUSE_RECEIPT" }, m.consume);
    expect(m.consume).toHaveBeenCalledWith(tx, bound);
  });

  it("runs the real B2b command from the C1 action: one kind/audit failure roll back and both kinds advance once", async () => {
    const impl = await vi.importActual<typeof import("../commands")>("../commands");
    m.advance.mockImplementation(impl.advanceProductionCommand);
    let auditFails = false;
    const marks: string[] = [];
    m.tx.mockImplementation(async (callback) => {
      const draftOrder = { ...currentOrder };
      const draftCase = { ...currentCase! };
      const apply = {
        ...tx,
        // Prisma reads return snapshots, not references to the row mutated by updateMany.
        order: { findUnique: () => ({ ...draftOrder }), updateMany: ({ where }: { where: { version: number } }) => {
          if (where.version !== draftOrder.version) return { count: 0 };
          marks.push("order CAS");
          draftOrder.version++;
          return { count: 1 };
        } },
        orderProductionCase: { findFirst: () => ({ ...draftCase }), updateMany: ({ data }: { data: { stage: string } }) => {
          marks.push("case CAS");
          draftCase.version++;
          draftCase.stage = data.stage;
          return { count: 1 };
        } },
        orderProductionEvent: { create: ({ data }: { data: { action: string; actorId: number; version: number } }) => {
          expect(data).toMatchObject({ action: "CONFIRM_WAREHOUSE_RECEIPT", actorId: warehouse.id, version: 4 });
          marks.push("audit");
          if (auditFails) throw new Error("fixture audit failure");
        } },
      };
      const result = await callback(apply);
      currentOrder = draftOrder;
      currentCase = draftCase;
      return result;
    });
    m.consume.mockImplementationOnce(async () => { marks.push("verify:one"); return ["GOODS"]; });
    await expect(confirmProductionReceiptAction(scope)).resolves.toMatchObject({ success: false, error: { code: "RECEIPT_EVIDENCE_REQUIRED" } });
    expect(marks).toEqual(["order CAS", "verify:one"]);
    expect(currentOrder.version).toBe(scope.orderVersion);
    expect(currentCase?.stage).toBe("PULLING");

    // A duplicate-only set is rejected by the real SQL fixture and yields no
    // proof kinds to B2b, which must roll back its tentative CAS before audit.
    marks.length = 0;
    m.consume.mockImplementationOnce(async () => { marks.push("verify:none"); return []; });
    await expect(confirmProductionReceiptAction(scope)).resolves.toMatchObject({ success: false, error: { code: "RECEIPT_EVIDENCE_REQUIRED" } });
    expect(marks).toEqual(["order CAS", "verify:none"]);
    expect(currentOrder.version).toBe(scope.orderVersion);
    expect(currentCase).toEqual(active);

    marks.length = 0;
    m.consume.mockImplementation(async (_transaction, b) => {
      expect(b).toEqual(bound);
      marks.push("verify:both");
      return ["GOODS", "DELIVERY_NOTE"];
    });
    auditFails = true;
    await expect(confirmProductionReceiptAction(scope)).resolves.toMatchObject({ success: false });
    expect(marks).toEqual(["order CAS", "verify:both", "case CAS", "audit"]);
    expect(currentOrder.version).toBe(scope.orderVersion);
    expect(currentCase?.stage).toBe("PULLING");

    auditFails = false;
    marks.length = 0;
    await expect(confirmProductionReceiptAction(scope)).resolves.toMatchObject({
      success: true, data: { stage: "WAREHOUSE_RECEIVED", orderVersion: 11, caseVersion: 4 },
    });
    expect(marks).toEqual(["order CAS", "verify:both", "case CAS", "audit"]);
    await expect(confirmProductionReceiptAction(scope)).resolves.toMatchObject({ success: false, error: { code: "VERSION_CONFLICT" } });
    expect(m.consume).toHaveBeenCalledTimes(4);
  });
});

describe("C2 browser helper", () => {
  it("uses the scoped ticket on the wire and returns only the server proof, even if upload acknowledgement is uncertain", async () => {
    const file = new File(["abc"], "ignored.png", { type: "image/png" });
    m.upload.mockRejectedValue(new Error("ack lost"));
    const phases = vi.fn();
    const result = await uploadProductionReceipt(scope, "GOODS", file, phases);
    expect(m.compress).not.toHaveBeenCalled();
    expect(m.bucket).toHaveBeenCalledWith("production-receipts");
    expect(m.upload).toHaveBeenCalledWith(path, "fixture-only", file, { upsert: false, cacheControl: "0", contentType: "image/png" });
    expect(m.save).toHaveBeenCalledOnce();
    expect(result).toMatchObject({ success: true, data: verified });
    expect(result.success && result.data).toEqual(verified);
    expect(phases.mock.calls.flat()).toEqual(["issuing", "uploading", "verifying"]);
  });

  it("requests a ticket for the compressed bytes and uploads that same file", async () => {
    const source = new File([new Uint8Array(RECEIPT_MAX_BYTES + 1)], "large.png", { type: "image/png" });
    const compressed = new File(["webp-fixture"], "large.webp", { type: "image/webp" });
    const meta = { mimeType: compressed.type, sizeBytes: compressed.size };
    m.compress.mockResolvedValue(compressed);
    m.find.mockResolvedValue({ ...reservation, ...meta });
    m.upload.mockResolvedValue({ error: null });

    await expect(uploadProductionReceipt(scope, "GOODS", source)).resolves.toMatchObject({ success: true, data: verified });
    expect(m.compress).toHaveBeenCalledWith(source, 1920);
    expect(m.reserve).toHaveBeenCalledWith(tx, bound, { ...issue, ...meta });
    expect(m.upload).toHaveBeenCalledExactlyOnceWith(path, "fixture-only", compressed, { cacheControl: "0", contentType: compressed.type, upsert: false });
    expect(m.verify).toHaveBeenCalledWith({ ...bound, evidenceId, kind: "GOODS" }, expect.objectContaining(meta));
  });

  it("does not request a ticket if the file is still oversized after compression", async () => {
    const source = new File([new Uint8Array(RECEIPT_MAX_BYTES + 1)], "large.png", { type: "image/png" });
    m.compress.mockResolvedValue(source);

    await expect(uploadProductionReceipt(scope, "GOODS", source)).resolves.toMatchObject({ success: false, error: { code: "RECEIPT_FILE_TOO_LARGE" } });
    expect(m.tx).not.toHaveBeenCalled();
    expect(m.upload).not.toHaveBeenCalled();
  });

  it("does not convert unsupported files into receipt photos", async () => {
    const source = new File([new Uint8Array(RECEIPT_MAX_BYTES + 1)], "large.gif", { type: "image/gif" });
    await expect(uploadProductionReceipt(scope, "GOODS", source)).resolves.toMatchObject({ success: false, error: { code: "INVALID_UPLOAD" } });
    expect(m.compress).not.toHaveBeenCalled();
    expect(m.tx).not.toHaveBeenCalled();
    expect(m.upload).not.toHaveBeenCalled();
  });

  it("handles an SDK error result as a transfer failure only if no stored object is confirmed", async () => {
    const file = new File(["abc"], "fixture.png", { type: "image/png" });
    m.upload.mockResolvedValue({ data: null, error: { message: "fixture-no-ack" } });
    m.verify.mockRejectedValueOnce(new ReceiptStorageError("RECEIPT_OBJECT_NOT_FOUND"));
    await expect(uploadProductionReceipt(scope, "GOODS", file)).resolves.toMatchObject({ success: false, error: { code: "UPLOAD_FAILED" } });
    expect(m.save).not.toHaveBeenCalled();
    await expect(uploadProductionReceipt(scope, "GOODS", file)).resolves.toMatchObject({ success: true, data: verified });
    expect(m.save).toHaveBeenCalledOnce();
  });

  it("three failed transfers release pending slots so the next good upload verifies without waiting", async () => {
    let serial = 0;
    const pending = new Set<string>();
    m.reserve.mockImplementation(async () => {
      if (pending.size >= 3) return undefined;
      const id = `00000000-0000-4000-8000-${String(++serial).padStart(12, "0")}`;
      pending.add(id);
      return { evidenceId: id, expiresAt: new Date(Date.now() + 60_000) };
    });
    m.find.mockImplementation(async (_tx, binding: ReceiptBinding, id: string) =>
      binding.actorId === bound.actorId && pending.has(id) ? { ...reservation, evidenceId: id, verified: false } : undefined);
    m.discard.mockImplementation(async (_tx, binding: ReceiptBinding, id: string, options: { pendingOnly?: boolean }) =>
      binding.actorId === bound.actorId && options.pendingOnly && pending.delete(id));
    m.upload.mockResolvedValue({ data: null, error: { message: "fixture-upload-failed" } });
    for (let n = 0; n < 3; n++) {
      m.verify.mockRejectedValueOnce(new ReceiptStorageError("RECEIPT_OBJECT_NOT_FOUND"));
      await expect(uploadProductionReceipt(scope, "GOODS", new File(["abc"], "fixture.png", { type: "image/png" })))
        .resolves.toMatchObject({ success: false, error: { code: "UPLOAD_FAILED" } });
      expect(pending.size).toBe(0);
    }
    m.upload.mockResolvedValue({ data: { path }, error: null });
    await expect(uploadProductionReceipt(scope, "GOODS", new File(["abc"], "good.png", { type: "image/png" })))
      .resolves.toMatchObject({ success: true, data: { status: "VERIFIED", kind: "GOODS" } });
    expect(m.reserve).toHaveBeenCalledTimes(4);
    expect(m.discard).toHaveBeenCalledTimes(3);
    expect(m.save).toHaveBeenCalledOnce();
    expect(m.remove).not.toHaveBeenCalled();
  });

  it.each(["info", "download"])("uses the same ticket after a real SDK %s error, without uploading twice", async (failedStep) => {
    const storage = await vi.importActual<typeof import("../../../../server/productionReceiptStorage")>("../../../../server/productionReceiptStorage");
    const bytes = new Uint8Array(await sharp({ create: { width: 2, height: 2, channels: 3, background: "blue" } }).png().toBuffer());
    let unavailable = true;
    const client = createClient("https://receipt.fixture.invalid", "fixture-only", {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { fetch: async (input) => {
        const u = new URL(String(input));
        if (u.pathname === `/storage/v1/bucket/${RECEIPT_BUCKET}`) return Response.json({
          id: RECEIPT_BUCKET, public: false, file_size_limit: RECEIPT_MAX_BYTES, allowed_mime_types: RECEIPT_MIME_TYPES,
        });
        const fixtureError = () => Response.json({ code: "InternalError", message: "private-provider-fixture" }, { status: 503 });
        if (u.pathname === `/storage/v1/object/info/${RECEIPT_BUCKET}/${path}`) {
          if (unavailable && failedStep === "info") return fixtureError();
          return Response.json({ name: path, size: bytes.length, bucket_id: RECEIPT_BUCKET, content_type: "image/png" });
        }
        if (u.pathname !== `/storage/v1/object/${RECEIPT_BUCKET}/${path}`) throw new Error("unexpected fixture route");
        return unavailable && failedStep === "download" ? fixtureError() : new Response(bytes);
      } },
    });
    m.privateStorage.mockReturnValue(client.storage);
    m.find.mockImplementation(async () => ({ ...reservation, sizeBytes: bytes.length, verified: saved }));
    m.verify.mockImplementation(storage.verifyReceiptObject);
    m.upload.mockResolvedValue({ data: { path }, error: null });
    const first = await uploadProductionReceipt(scope, "GOODS", new File([bytes], "fixture.png", { type: "image/png" }));
    expect(first).toMatchObject({ success: false, pendingEvidenceId: evidenceId, error: {
      code: "RECEIPT_VERIFY_UNAVAILABLE", message: expect.stringContaining("Kiểm lại ảnh"),
    } });
    expect(JSON.stringify(first)).not.toContain("private-provider-fixture");
    expect(logger.error).toHaveBeenCalledWith("Production receipt operation failed", {
      operation: "finalize", reason: failedStep === "download" ? "RECEIPT_DOWNLOAD_FAILED" : "RECEIPT_INFO_FAILED",
    });
    expect(m.discard).not.toHaveBeenCalled();
    expect(m.save).not.toHaveBeenCalled();
    unavailable = false;
    m.claim.mockResolvedValueOnce(false);
    await expect(retryProductionReceiptVerification(scope, evidenceId)).resolves.toMatchObject({
      success: false, pendingEvidenceId: evidenceId, error: { code: "RECEIPT_VERIFY_RETRY" },
    });
    await expect(retryProductionReceiptVerification(scope, evidenceId)).resolves.toMatchObject({ success: true, data: verified });
    expect(m.reserve).toHaveBeenCalledOnce();
    expect(m.upload).toHaveBeenCalledOnce();
    expect(m.save).toHaveBeenCalledOnce();
  });
});

describe("bounded cleanup", () => {
  it("forgets only claimed keys with verified absence and leaves failures for retry", async () => {
    const good = { ...bound, evidenceId, kind: "GOODS" };
    const uncertain = { ...good, evidenceId: evidenceId.replace(/8$/, "9") };
    m.claimCleanup.mockResolvedValue([good, uncertain]);
    m.remove.mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("not confirmed"));
    await expect(sweepProductionReceiptOrphans(Date.now() + 5_000)).resolves.toEqual({ deleted: 1, deferred: 1 });
    expect(m.claimCleanup).toHaveBeenCalledWith(expect.anything(), 8);
    expect(m.forget).toHaveBeenCalledOnce();
    expect(m.forget).toHaveBeenCalledWith(expect.anything(), evidenceId);
  });

  it("does not claim any deletion work outside the deadline", async () => {
    await expect(sweepProductionReceiptOrphans(Date.now())).resolves.toEqual({ deleted: 0, deferred: 0 });
    expect(m.claimCleanup).not.toHaveBeenCalled();
  });
});
