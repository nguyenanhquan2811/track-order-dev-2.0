import "server-only";

import { removeStorageObjectsVerified } from "@/infrastructure/storageObjects";
import { RECEIPT_BUCKET, RECEIPT_MAX_BYTES, receiptObjectPath, type ReceiptMimeType, type ReceiptObject } from "../application/commands/production/receipt/input";
import { readBoundedReceipt, receiptDigest } from "../application/commands/production/receipt/image";

export class ReceiptStorageError extends Error {
  constructor(readonly reason: "RECEIPT_BUCKET_MISSING" | "RECEIPT_BUCKET_NOT_PRIVATE_OR_CONFIGURED" | "RECEIPT_BUCKET_READ_FAILED" |
    "RECEIPT_FILE_TOO_LARGE" | "RECEIPT_SIGN_FAILED" | "RECEIPT_VERIFIER_BUSY" | "RECEIPT_INFO_FAILED" |
    "RECEIPT_DOWNLOAD_FAILED" | "RECEIPT_OBJECT_NOT_FOUND") {
    super(reason);
  }
}

function absent(error: { statusCode?: string | number; status?: number }) {
  return Number(error.status) === 404 || String(error.statusCode) === "404" ||
    error.statusCode === "NoSuchBucket" || error.statusCode === "NoSuchKey";
}

async function privateReceiptBucket(signal: AbortSignal) {
  const { createSupabaseAdminWithSignal } = await import("@/lib/supabaseServer");
  const { storage } = createSupabaseAdminWithSignal(signal);
  const { data: config, error } = await storage.getBucket(RECEIPT_BUCKET);
  if (error) throw new ReceiptStorageError(absent(error) ? "RECEIPT_BUCKET_MISSING" : "RECEIPT_BUCKET_READ_FAILED");
  if (!config || config.id !== RECEIPT_BUCKET || config.public !== false || (config.type && config.type !== "STANDARD")) {
    throw new ReceiptStorageError("RECEIPT_BUCKET_NOT_PRIVATE_OR_CONFIGURED");
  }
  const bucketLimit = config.file_size_limit;
  // A bucket may enforce a smaller limit; the app cap always applies.
  const limit = typeof bucketLimit === "number" && Number.isInteger(bucketLimit) && bucketLimit > 0
    ? Math.min(bucketLimit, RECEIPT_MAX_BYTES) : RECEIPT_MAX_BYTES;
  return { bucket: storage.from(RECEIPT_BUCKET), limit };
}

/** Check configuration before reserving a slot. The returned signer stays server-side. */
export async function prepareReceiptUpload(sizeBytes: number) {
  const { bucket, limit } = await privateReceiptBucket(AbortSignal.timeout(8_000));
  if (sizeBytes > limit) throw new ReceiptStorageError("RECEIPT_FILE_TOO_LARGE");
  return async (object: ReceiptObject) => {
    const path = receiptObjectPath(object);
    const { data, error } = await bucket.createSignedUploadUrl(path, { upsert: false });
    if (error || !data?.token || data.path !== path) throw new ReceiptStorageError("RECEIPT_SIGN_FAILED");
    return { bucket: RECEIPT_BUCKET, path, token: data.token };
  };
}

/** Call only for verified objects returned by the authorized receipt query. */
export async function signReceiptViewUrls(objects: ReceiptObject[]) {
  if (objects.length === 0) return [];
  const paths = objects.map(receiptObjectPath);
  try {
    const { bucket } = await privateReceiptBucket(AbortSignal.timeout(8_000));
    const { data, error } = await bucket.createSignedUrls(paths, 15 * 60);
    if (!error && data) {
      const urls = new Map(data.map((entry) => [entry.path, entry.error ? null : entry.signedUrl]));
      return paths.map((path) => urls.get(path) ?? null);
    }
  } catch {
    // A preview outage must not change the receipt's verified status.
  }
  return paths.map(() => null);
}

// Bound concurrent downloads and native decode buffers per server process.
let activeVerifications = 0;
export async function verifyReceiptObject(object: ReceiptObject, expected: { mimeType: ReceiptMimeType; sizeBytes: number }) {
  if (activeVerifications >= 2) throw new ReceiptStorageError("RECEIPT_VERIFIER_BUSY");
  activeVerifications++;
  try {
    return await verifyStoredReceipt(object, expected);
  } finally {
    activeVerifications--;
  }
}

async function verifyStoredReceipt(object: ReceiptObject, expected: { mimeType: ReceiptMimeType; sizeBytes: number }) {
  const path = receiptObjectPath(object);
  const signal = AbortSignal.timeout(8_000);
  const { bucket } = await privateReceiptBucket(signal);
  const { data: meta, error } = await bucket.info(path);
  if (error) {
    throw new ReceiptStorageError(absent(error) ? "RECEIPT_OBJECT_NOT_FOUND" : "RECEIPT_INFO_FAILED");
  }
  if (!meta || meta.bucketId !== RECEIPT_BUCKET || meta.name !== path ||
      meta.contentType !== expected.mimeType || meta.size !== expected.sizeBytes ||
      !Number.isInteger(meta.size) || meta.size < 1 || meta.size > RECEIPT_MAX_BYTES) return null;
  const downloaded = await bucket.download(path, {}, { cache: "no-store", signal }).asStream();
  if (downloaded.error) {
    throw new ReceiptStorageError(absent(downloaded.error) ? "RECEIPT_OBJECT_NOT_FOUND" : "RECEIPT_DOWNLOAD_FAILED");
  }
  if (!downloaded.data) return null;
  const bytes = await readBoundedReceipt(downloaded.data, meta.size);
  return bytes ? receiptDigest(bytes, expected.mimeType) : null;
}

export async function deleteReceiptObject(object: ReceiptObject, signal: AbortSignal) {
  const path = receiptObjectPath(object);
  const { bucket } = await privateReceiptBucket(signal);
  await removeStorageObjectsVerified(bucket, [path]);
}
