import "server-only";

import { createHash } from "node:crypto";
import sharp from "sharp";
import type { ReceiptMimeType } from "./input";
import { RECEIPT_MAX_BYTES } from "./input";

export async function readBoundedReceipt(stream: ReadableStream<Uint8Array>, size: number) {
  const reader = stream.getReader();
  let ended = false;
  try {
    if (!Number.isInteger(size) || size < 1 || size > RECEIPT_MAX_BYTES) return null;
    const bytes = Buffer.alloc(size);
    let offset = 0;
    for (;;) {
      const result = await reader.read();
      if (result.done) {
        ended = true;
        return offset === size ? bytes : null;
      }
      if (result.value.byteLength > size - offset) return null;
      bytes.set(result.value, offset);
      offset += result.value.byteLength;
    }
  } finally {
    if (!ended) void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_PIXELS = 16_000_000;
const MAX_SIDE = 8192;
const DECODE_SECONDS = 3;
const withinDimensions = (width: number, height: number) =>
  width > 0 && height > 0 && width <= MAX_SIDE && height <= MAX_SIDE && width * height <= MAX_PIXELS;

function isPng(bytes: Buffer) {
  if (bytes.length < 45 || !bytes.subarray(0, 8).equals(pngSignature)) return false;
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString("latin1", 12, 16) !== "IHDR" ||
      !withinDimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20))) return false;
  let data = false;
  for (let off = 33; off + 12 <= bytes.length;) {
    const size = bytes.readUInt32BE(off);
    const type = bytes.toString("latin1", off + 4, off + 8);
    const end = off + 12 + size;
    if (end > bytes.length) return false;
    // libpng can expose only the default frame of APNG as ordinary PNG.
    if (type === "acTL" || type === "fcTL" || type === "fdAT") return false;
    if (type === "IDAT" && size > 0) data = true;
    if (type === "IEND") return data && size === 0 && end === bytes.length;
    off = end;
  }
  return false;
}

function isJpeg(bytes: Buffer) {
  if (bytes.length < 20 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
  let frame = false;
  for (let off = 2; off + 4 < bytes.length;) {
    if (bytes[off++] !== 0xff) return false;
    while (bytes[off] === 0xff) off++;
    if (off + 3 > bytes.length) return false;
    const marker = bytes[off++];
    const size = bytes.readUInt16BE(off);
    if (size < 2 || off + size > bytes.length - 2) return false;
    if ([0xc0, 0xc1, 0xc2].includes(marker)) {
      frame = size >= 11 && withinDimensions(bytes.readUInt16BE(off + 5), bytes.readUInt16BE(off + 3));
      if (!frame) return false;
    }
    if (marker === 0xda) return frame && size >= 8 && off + size < bytes.length - 2;
    if (marker < 0xc0 || [0xd8, 0xd9].includes(marker)) return false;
    off += size;
  }
  return false;
}

function isWebp(bytes: Buffer) {
  if (bytes.length < 26 || bytes.toString("latin1", 0, 4) !== "RIFF" ||
      bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.toString("latin1", 8, 12) !== "WEBP") return false;
  let data = false;
  for (let off = 12; off + 8 <= bytes.length;) {
    const type = bytes.toString("latin1", off, off + 4);
    const size = bytes.readUInt32LE(off + 4);
    const start = off + 8;
    const end = start + size + (size % 2);
    if (end > bytes.length) return false;
    if (type === "ANIM" || type === "ANMF") return false;
    if (type === "VP8X" && (size !== 10 || (bytes[start] & 2) !== 0 ||
      !withinDimensions(1 + bytes.readUIntLE(start + 4, 3), 1 + bytes.readUIntLE(start + 7, 3)))) return false;
    if (type === "VP8 " && size > 10 && (bytes[start] & 1) === 0 &&
        bytes[start + 3] === 0x9d && bytes[start + 4] === 1 && bytes[start + 5] === 0x2a) {
      if (!withinDimensions(bytes.readUInt16LE(start + 6) & 0x3fff, bytes.readUInt16LE(start + 8) & 0x3fff)) return false;
      data = true;
    }
    if (type === "VP8L" && size > 5 && bytes[start] === 0x2f) {
      const dimensions = bytes.readUInt32LE(start + 1);
      if (!withinDimensions(1 + (dimensions & 0x3fff), 1 + ((dimensions >>> 14) & 0x3fff))) return false;
      data = true;
    }
    if (end === bytes.length) return data;
    off = end;
  }
  return false;
}

/** A proof of decodable original bytes, not of what the image depicts. */
export async function receiptDigest(bytes: Buffer, mimeType: ReceiptMimeType) {
  if (bytes.length === 0 || bytes.length > RECEIPT_MAX_BYTES) return null;
  const deadline = performance.now() + DECODE_SECONDS * 1_000;
  const valid = mimeType === "image/png" ? isPng(bytes)
    : mimeType === "image/jpeg" ? isJpeg(bytes)
      : mimeType === "image/webp" && isWebp(bytes);
  if (!valid) return null;
  try {
    const decoder = sharp(bytes, { failOn: "warning", limitInputPixels: MAX_PIXELS, pages: 1, sequentialRead: true });
    const meta = await decoder.metadata();
    if (meta.format !== mimeType.slice("image/".length) || (meta.pages ?? 1) !== 1 ||
        !withinDimensions(meta.width, meta.height) || performance.now() >= deadline) return null;
    // Materialize every pixel; metadata alone does not validate scan/image data.
    // The native timeout requests libvips cancellation during pixel evaluation.
    const { info, data } = await decoder.timeout({ seconds: DECODE_SECONDS })
      .toColourspace("srgb").raw({ depth: "uchar" }).toBuffer({ resolveWithObject: true });
    if (performance.now() >= deadline || info.width !== meta.width || info.height !== meta.height ||
        info.channels < 1 || info.channels > 4 || data.length !== info.width * info.height * info.channels) return null;
    return createHash("sha256").update(bytes).digest("hex");
  } catch {
    return null;
  }
}
