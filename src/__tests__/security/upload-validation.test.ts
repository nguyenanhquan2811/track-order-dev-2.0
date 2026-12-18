import { describe, expect, it } from "vitest";
import { sanitizeFileName, UploadMetaSchema, MAX_FILE_SIZE_BYTES } from "@/modules/orders/application/commands/photo/validateUpload";

function upload(overrides: Record<string, unknown> = {}) {
  return {
    fileName: "proof.jpg",
    mimeType: "image/jpeg",
    sizeBytes: 1024,
    orderId: 1,
    photoType: "CONFIRM_RECEIPT_PAYMENT",
    ...overrides,
  };
}

describe("direct-upload metadata validation", () => {
  it.each(["image/jpeg", "image/png", "image/webp", "image/heic"])("accepts %s", (mimeType) => {
    expect(UploadMetaSchema.safeParse(upload({ mimeType })).success).toBe(true);
  });

  it.each(["application/pdf", "application/x-executable", "image/svg+xml", "image/gif"])("rejects %s", (mimeType) => {
    expect(UploadMetaSchema.safeParse(upload({ mimeType })).success).toBe(false);
  });

  it(`enforces a positive ${MAX_FILE_SIZE_BYTES / (1024 * 1024)} MiB maximum`, () => {
    expect(UploadMetaSchema.safeParse(upload({ sizeBytes: MAX_FILE_SIZE_BYTES })).success).toBe(true);
    expect(UploadMetaSchema.safeParse(upload({ sizeBytes: MAX_FILE_SIZE_BYTES + 1 })).success).toBe(false);
    expect(UploadMetaSchema.safeParse(upload({ sizeBytes: 0 })).success).toBe(false);
  });

  it("sanitizes traversal, null bytes, spaces, unicode and excessive length", () => {
    expect(sanitizeFileName("../../etc/passwd")).not.toMatch(/\.{2}|\//);
    expect(sanitizeFileName("file\0.jpg")).not.toContain("\0");
    expect(sanitizeFileName("my ảnh.jpg")).toBe("my__nh.jpg");
    expect(sanitizeFileName("a".repeat(300))).toHaveLength(200);
  });
});
