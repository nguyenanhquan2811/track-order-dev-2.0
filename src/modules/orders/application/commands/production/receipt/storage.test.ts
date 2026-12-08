import { beforeEach, describe, expect, it, vi } from "vitest";
import sharp from "sharp";
import { deleteReceiptObject, signReceiptUpload, verifyReceiptObject } from "../../../../server/productionReceiptStorage";
import { RECEIPT_BUCKET, RECEIPT_MAX_BYTES, RECEIPT_MIME_TYPES, receiptObjectPath, type ReceiptObject } from "./input";
import { readBoundedReceipt, receiptDigest } from "./image";

const m = vi.hoisted(() => ({ getBucket: vi.fn(), from: vi.fn(), sign: vi.fn(), info: vi.fn(), download: vi.fn(), remove: vi.fn() }));
vi.mock("@/lib/supabaseServer", () => ({ createSupabaseAdminWithSignal: () => ({ storage: { getBucket: m.getBucket, from: m.from } }) }));

// Real encoded 2×2 fixture images, generated locally.
const samples = {
  "image/jpeg": Buffer.from(
    "/9j/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYa" +
    "KCgo".repeat(16) +
    "KCj/wAARCAACAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABgj/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCdABykX//Z", "base64"),
  "image/png": Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DwnwGM/zMwAAAf7gP9qS/A4gAAAABJRU5ErkJggg==", "base64"),
  "image/webp": Buffer.from("UklGRjwAAABXRUJQVlA4IDAAAADQAQCdASoCAAIAAUAmJaACdLoB+AADsAD+8ut//NgVzXPv9//S4P0uD9Lg/9KQAAA=", "base64"),
} as const;

function withoutPixelData(mime: keyof typeof samples, original: Buffer) {
  const bytes = Buffer.from(original);
  if (mime === "image/jpeg") {
    // Keep the frame and scan headers but remove the quantization tables.
    return Buffer.concat([bytes.subarray(0, 2), bytes.subarray(bytes.indexOf(Buffer.of(0xff, 0xc0)))]);
  }
  if (mime === "image/png") {
    const idat = bytes.indexOf("IDAT");
    bytes.fill(0, idat + 4, idat + 4 + bytes.readUInt32BE(idat - 4));
  } else {
    // A recognized VP8 frame header with its compressed partition cut short.
    const truncated = bytes.subarray(0, 32);
    truncated.writeUInt32LE(truncated.length - 8, 4);
    truncated.writeUInt32LE(truncated.length - 20, 16);
    return truncated;
  }
  return bytes;
}
const config = { id: RECEIPT_BUCKET, public: false, file_size_limit: RECEIPT_MAX_BYTES, allowed_mime_types: RECEIPT_MIME_TYPES };
const ticket: ReceiptObject = { orderId: 101, caseId: `c${"1".repeat(24)}`, cycle: 1, actorId: 8, kind: "GOODS", evidenceId: "00000000-0000-4000-8000-000000000008" };
const path = receiptObjectPath(ticket);
const png = samples["image/png"];
const expected = { mimeType: "image/png" as const, sizeBytes: png.length };
const metadata = { name: path, size: png.length, contentType: "image/png", bucketId: RECEIPT_BUCKET };
function stream(bytes: Uint8Array) {
  return new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bytes); controller.close(); } });
}
function download(bytes: Uint8Array) {
  m.download.mockReturnValue({ asStream: async () => ({ data: stream(bytes), error: null }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  m.getBucket.mockResolvedValue({ data: config });
  m.from.mockReturnValue({ createSignedUploadUrl: m.sign, info: m.info, download: m.download, remove: m.remove });
  m.sign.mockResolvedValue({ data: { token: "fixture-bearer", path, signedUrl: "not-used" } });
  m.info.mockResolvedValue({ data: metadata });
  download(png);
});

describe("private receipt storage", () => {
  it("issues a non-upsert capability for the server-derived bucket/key only", async () => {
    expect(await signReceiptUpload(ticket)).toEqual({ bucket: RECEIPT_BUCKET, path, token: "fixture-bearer" });
    expect(m.from).toHaveBeenCalledWith(RECEIPT_BUCKET);
    expect(m.sign).toHaveBeenCalledWith(path, { upsert: false });
    expect(path).toBe(`receipts/101/${ticket.caseId}/1/8/GOODS/${ticket.evidenceId}`);
  });

  it.each([{ public: true }, { file_size_limit: RECEIPT_MAX_BYTES + 1 }, { allowed_mime_types: ["image/*"] }])(
    "refuses unsafe bucket configuration %j", async (change) => {
      m.getBucket.mockResolvedValue({ data: { ...config, ...change } });
      await expect(signReceiptUpload(ticket)).rejects.toThrow("RECEIPT_BUCKET_NOT_PRIVATE_OR_CONFIGURED");
      expect(m.sign).not.toHaveBeenCalled();
    },
  );

  it("rejects an invalid stored identity before any privileged I/O", async () => {
    await expect(signReceiptUpload({ ...ticket, caseId: "../invalid" })).rejects.toThrow("INVALID_RECEIPT_OBJECT_IDENTITY");
    expect(m.getBucket).not.toHaveBeenCalled();
  });

  it.each(Object.entries(samples))("reads metadata plus actual bytes and recognizes %s", async (mime, bytes) => {
    const mimeType = mime as keyof typeof samples;
    const sizeBytes = bytes.length;
    m.info.mockResolvedValue({ data: { ...metadata, size: sizeBytes, contentType: mimeType } });
    download(bytes);
    expect(await verifyReceiptObject(ticket, { mimeType, sizeBytes })).toMatch(/^[a-f0-9]{64}$/);
    expect(m.download).toHaveBeenCalledWith(path, {}, { cache: "no-store", signal: expect.any(AbortSignal) });
    expect(await receiptDigest(bytes.subarray(0, Math.floor(bytes.length / 2)), mimeType)).toBeNull();
  });

  it.each(Object.entries(samples))("does not verify an intact %s container without decodable pixels", async (mime, original) => {
    const mimeType = mime as keyof typeof samples;
    const bytes = withoutPixelData(mimeType, original);
    m.info.mockResolvedValue({ data: { ...metadata, size: bytes.length, contentType: mimeType } });
    download(bytes);
    await expect(verifyReceiptObject(ticket, { mimeType, sizeBytes: bytes.length })).resolves.toBeNull();
  });

  it("rejects a decodable image when the actual format differs from the claimed MIME", async () => {
    const bytes = samples["image/jpeg"];
    m.info.mockResolvedValue({ data: { ...metadata, size: bytes.length } });
    download(bytes);
    expect(await verifyReceiptObject(ticket, { mimeType: "image/png", sizeBytes: bytes.length })).toBeNull();
  });

  it.each([[4001, 4000], [8193, 1]])("rejects a real PNG larger than the pixel/side budget: %i × %i", async (width, height) => {
    const bytes = await sharp({ create: { width, height, channels: 3, background: "red" } }).png().toBuffer();
    expect(bytes.length).toBeLessThan(RECEIPT_MAX_BYTES);
    expect(await receiptDigest(bytes, "image/png")).toBeNull();
  });

  it("accepts a static lossless WebP but rejects animated WebP", async () => {
    const pixels = Buffer.from([255, 0, 0, 0, 255, 0]);
    const image = { width: 1, height: 2, channels: 3 } as const;
    const still = await sharp(pixels, { raw: image }).webp({ lossless: true }).toBuffer();
    expect(await receiptDigest(still, "image/webp")).toMatch(/^[a-f0-9]{64}$/);
    const animated = await sharp(pixels, { raw: { ...image, pageHeight: 1 } }).webp().toBuffer();
    expect((await sharp(animated).metadata()).pages).toBe(2);
    expect(await receiptDigest(animated, "image/webp")).toBeNull();
  });

  it("bounds concurrent verification and releases capacity on both success and failure", async () => {
    let release!: () => void;
    let started!: () => void;
    const blocked = new Promise<void>((resolve) => { release = resolve; });
    const entered = new Promise<void>((resolve) => { started = resolve; });
    m.info.mockImplementationOnce(async () => { started(); await blocked; return { data: metadata }; });
    m.info.mockImplementationOnce(async () => { await blocked; throw new Error("fixture read failure"); });
    const success = verifyReceiptObject(ticket, expected);
    await Promise.race([entered, success]);
    const failure = expect(verifyReceiptObject(ticket, expected)).rejects.toThrow("fixture read failure");
    try {
      await expect(verifyReceiptObject(ticket, expected)).rejects.toThrow("RECEIPT_VERIFIER_BUSY");
    } finally {
      release();
      await success;
      await failure;
    }
    expect(await verifyReceiptObject(ticket, expected)).toMatch(/^[a-f0-9]{64}$/);
    expect(m.info).toHaveBeenCalledTimes(3);
  });

  it.each([{ name: "other-object" }, { size: 0 }, { size: RECEIPT_MAX_BYTES + 1 }, { size: png.length - 1 },
    { contentType: "image/jpeg" }, { bucketId: "photos" }])("denies mismatched metadata before download: %j", async (change) => {
    m.info.mockResolvedValue({ data: { ...metadata, ...change } });
    expect(await verifyReceiptObject(ticket, expected)).toBeNull();
    expect(m.download).not.toHaveBeenCalled();
  });

  it("rejects missing object, fake bytes, and truncated/oversize stream despite plausible metadata", async () => {
    m.info.mockResolvedValueOnce({ error: { statusCode: "404" } });
    expect(await verifyReceiptObject(ticket, expected)).toBeNull();
    for (const bytes of [Buffer.alloc(png.length, 1), png.subarray(0, png.length - 1), Buffer.concat([png, Buffer.of(0)])]) {
      download(bytes);
      expect(await verifyReceiptObject(ticket, expected)).toBeNull();
    }
  });

  it("cancels the stream when actual bytes exceed the declared bound", async () => {
    const cancel = vi.fn();
    const over = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(8)); }, cancel });
    expect(await readBoundedReceipt(over, 2)).toBeNull();
    expect(cancel).toHaveBeenCalledOnce();
  });

  it("verifies absence after deletion and does not treat acknowledgement as proof", async () => {
    m.remove.mockResolvedValue({ data: [{ name: path }] });
    await expect(deleteReceiptObject(ticket, AbortSignal.timeout(10_000))).rejects.toThrow("STORAGE_DELETE_NOT_CONFIRMED");
    m.info.mockResolvedValue({ error: { status: 404 } });
    await expect(deleteReceiptObject(ticket, AbortSignal.timeout(10_000))).resolves.toBeUndefined();
    expect(m.remove).toHaveBeenCalledWith([path]);
  });
});
