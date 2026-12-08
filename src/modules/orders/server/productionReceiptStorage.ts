import "server-only";

import { removeStorageObjectsVerified } from "@/infrastructure/storageObjects";
import { RECEIPT_BUCKET, RECEIPT_MAX_BYTES, RECEIPT_MIME_TYPES, receiptObjectPath, type ReceiptMimeType, type ReceiptObject } from "../application/commands/production/receipt/input";
import { readBoundedReceipt, receiptDigest } from "../application/commands/production/receipt/image";

async function privateReceiptBucket(signal: AbortSignal) {
  const { createSupabaseAdminWithSignal } = await import("@/lib/supabaseServer");
  const { storage } = createSupabaseAdminWithSignal(signal);
  const { data: config, error } = await storage.getBucket(RECEIPT_BUCKET);
  if (error || !config || config.id !== RECEIPT_BUCKET || config.public !== false || (config.type && config.type !== "STANDARD") ||
      config.file_size_limit !== RECEIPT_MAX_BYTES || !Array.isArray(config.allowed_mime_types) ||
      config.allowed_mime_types.length !== RECEIPT_MIME_TYPES.length ||
      !RECEIPT_MIME_TYPES.every((mime) => config.allowed_mime_types?.includes(mime))) {
    throw new Error("RECEIPT_BUCKET_NOT_PRIVATE_OR_CONFIGURED");
  }
  return storage.from(RECEIPT_BUCKET);
}

export async function signReceiptUpload(object: ReceiptObject) {
  const path = receiptObjectPath(object);
  const bucket = await privateReceiptBucket(AbortSignal.timeout(5_000));
  const { data, error } = await bucket.createSignedUploadUrl(path, { upsert: false });
  if (error || !data?.token || data.path !== path) throw new Error("RECEIPT_SIGN_FAILED");
  return { bucket: RECEIPT_BUCKET, path, token: data.token };
}

function absent(error: { statusCode?: string | number; status?: number }) {
  return String(error.statusCode ?? error.status) === "404";
}

// Bound concurrent downloads and native decode buffers per server process.
let activeVerifications = 0;
export async function verifyReceiptObject(object: ReceiptObject, expected: { mimeType: ReceiptMimeType; sizeBytes: number }) {
  if (activeVerifications >= 2) throw new Error("RECEIPT_VERIFIER_BUSY");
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
  const bucket = await privateReceiptBucket(signal);
  const { data: meta, error } = await bucket.info(path);
  if (error) {
    if (absent(error)) return null;
    throw new Error("RECEIPT_INFO_FAILED");
  }
  if (!meta || meta.bucketId !== RECEIPT_BUCKET || meta.name !== path ||
      meta.contentType !== expected.mimeType || meta.size !== expected.sizeBytes ||
      !Number.isInteger(meta.size) || meta.size < 1 || meta.size > RECEIPT_MAX_BYTES) return null;
  const downloaded = await bucket.download(path, {}, { cache: "no-store", signal }).asStream();
  if (downloaded.error) {
    if (absent(downloaded.error)) return null;
    throw new Error("RECEIPT_DOWNLOAD_FAILED");
  }
  if (!downloaded.data) return null;
  const bytes = await readBoundedReceipt(downloaded.data, meta.size);
  return bytes ? receiptDigest(bytes, expected.mimeType) : null;
}

export async function deleteReceiptObject(object: ReceiptObject, signal: AbortSignal) {
  const path = receiptObjectPath(object);
  const bucket = await privateReceiptBucket(signal);
  await removeStorageObjectsVerified(bucket, [path]);
}
