import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoType } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  issueUploadUrls: vi.fn(),
  compress: vi.fn(),
  from: vi.fn(),
  uploadToSignedUrl: vi.fn(),
  finalizeUploads: vi.fn(),
  discardUploads: vi.fn(),
}));

vi.mock(import("@/shared/utils/upload-photos-helper"), async (importOriginal) => ({
  ...await importOriginal(),
  compressImage: mocks.compress,
}));

vi.mock("../actions", () => ({
  issueUploadUrlsCommand: mocks.issueUploadUrls,
  finalizeUploadsCommand: mocks.finalizeUploads,
  discardUploadsCommand: mocks.discardUploads,
}));

vi.mock("@/lib/supabaseBrowserClient", () => ({
  getSupabaseBrowser: () => ({
    storage: {
      from: mocks.from,
    },
  }),
}));

import { uploadOrderPhotosDirect } from "./uploadOrderPhotos";

describe("uploadOrderPhotosDirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue({ uploadToSignedUrl: mocks.uploadToSignedUrl });
    mocks.compress.mockImplementation(async (file: File) => file);
    mocks.issueUploadUrls.mockResolvedValue({
      success: true,
      message: "Đã cấp quyền tải ảnh lên.",
      data: [
        { path: "orders/1/a.jpg", token: "a" },
        { path: "orders/1/b.jpg", token: "b" },
        { path: "orders/1/c.jpg", token: "c" },
      ],
    });
    mocks.uploadToSignedUrl.mockResolvedValue({ error: null });
    mocks.finalizeUploads.mockResolvedValue({
      success: true,
      message: "Tải ảnh minh chứng thành công.",
      data: { version: 2 },
    });
    mocks.discardUploads.mockResolvedValue({
      success: true,
      message: "Đã dọn ảnh tải lên.",
      data: { removed: 0 },
    });
  });

  it("issues all upload tickets through one Server Action", async () => {
    const files = [
      { name: "a.jpg", type: "image/jpeg", size: 100 },
      { name: "b.jpg", type: "image/jpeg", size: 200 },
      { name: "c.jpg", type: "image/jpeg", size: 300 },
    ] as File[];

    const result = await uploadOrderPhotosDirect({
      orderId: 1,
      photoType: PhotoType.BEFORE_DELIVERY,
      files,
    });

    expect(result).toEqual({
      success: true,
      message: "Tải ảnh minh chứng thành công.",
      data: { version: 2 },
    });
    expect(mocks.issueUploadUrls).toHaveBeenCalledOnce();
    expect(mocks.issueUploadUrls.mock.calls[0][0]).toHaveLength(3);
    expect(mocks.uploadToSignedUrl).toHaveBeenCalledTimes(3);
    expect(mocks.finalizeUploads).toHaveBeenCalledOnce();
  });

  it("returns a structured server validation failure without attempting storage upload", async () => {
    mocks.issueUploadUrls.mockResolvedValue({
      success: false,
      error: { code: "INVALID_INPUT", message: "Tệp tải lên không hợp lệ." },
    });

    const result = await uploadOrderPhotosDirect({
      orderId: 1,
      photoType: PhotoType.BEFORE_DELIVERY,
      files: [{ name: "a.jpg", type: "image/jpeg", size: 100 }] as File[],
    });

    expect(result).toEqual({
      success: false,
      error: { code: "INVALID_INPUT", message: "Tệp tải lên không hợp lệ." },
    });
    expect(mocks.uploadToSignedUrl).not.toHaveBeenCalled();
    expect(mocks.finalizeUploads).not.toHaveBeenCalled();
  });
  it("uploads a small companion and includes its metadata when finalizing", async () => {
    const file = { name: "a.jpg", type: "image/jpeg", size: 1000 } as File;
    const thumb = { name: "thumb.jpg", type: "image/jpeg", size: 50 } as File;
    mocks.compress.mockResolvedValue(thumb);
    mocks.issueUploadUrls.mockResolvedValue({ success: true, data: [
      { path: "orders/1/a.jpg", token: "full", thumbnail: { path: "orders/1/a.jpg.thumb", token: "thumb" } },
    ] });
    expect(await uploadOrderPhotosDirect({ orderId: 1, photoType: PhotoType.BEFORE_DELIVERY, files: [file] })).toMatchObject({ success: true });
    expect(mocks.uploadToSignedUrl).toHaveBeenCalledTimes(2);
    expect(mocks.from.mock.calls).toEqual([["photos"], ["photos"]]);
    const options = { contentType: "image/jpeg", cacheControl: "604800", upsert: false };
    expect(mocks.uploadToSignedUrl).toHaveBeenNthCalledWith(1, "orders/1/a.jpg", "full", file, options);
    expect(mocks.uploadToSignedUrl).toHaveBeenNthCalledWith(2, "orders/1/a.jpg.thumb", "thumb", thumb, options);
    expect(mocks.finalizeUploads).toHaveBeenCalledWith(expect.objectContaining({ uploads: [expect.objectContaining({
      thumbnail: { mimeType: "image/jpeg", sizeBytes: 50 },
    })] }));
  });
  it("asks the server to reconcile an uncertain thumbnail upload without discarding the original", async () => {
    mocks.compress.mockResolvedValue({ name: "thumb.jpg", type: "image/jpeg", size: 50 });
    mocks.issueUploadUrls.mockResolvedValue({ success: true, data: [
      { path: "orders/1/a.jpg", token: "full", thumbnail: { path: "orders/1/a.jpg.thumb", token: "thumb" } },
    ] });
    mocks.uploadToSignedUrl.mockResolvedValueOnce({ error: null }).mockRejectedValueOnce(new Error("offline"));
    expect(await uploadOrderPhotosDirect({ orderId: 1, photoType: PhotoType.BEFORE_DELIVERY, files: [
      { name: "a.jpg", type: "image/jpeg", size: 1000 } as File,
    ] })).toMatchObject({ success: true });
    expect(mocks.discardUploads).not.toHaveBeenCalled();
    expect(mocks.finalizeUploads).toHaveBeenCalledWith(expect.objectContaining({ uploads: [expect.objectContaining({
      thumbnail: { mimeType: "image/jpeg", sizeBytes: 50 },
    })] }));
  });

  it("limits active uploads and waits for the current pair before discarding after failure", async () => {
    const settle: Array<(value: { error: unknown }) => void> = [];
    mocks.uploadToSignedUrl.mockImplementation(() => new Promise(resolve => settle.push(resolve)));
    const result = uploadOrderPhotosDirect({ orderId: 1, photoType: PhotoType.BEFORE_DELIVERY,
      files: ["a", "b", "c"].map(name => ({ name, type: "image/jpeg", size: 100 })) as File[] });
    await vi.waitFor(() => expect(settle).toHaveLength(2));
    settle[0]({ error: new Error("offline") });
    await Promise.resolve();
    expect(mocks.discardUploads).not.toHaveBeenCalled();
    settle[1]({ error: null });
    expect(await result).toMatchObject({ success: false });
    expect(mocks.uploadToSignedUrl).toHaveBeenCalledTimes(2);
    expect(mocks.discardUploads).toHaveBeenCalledOnce();
    expect(mocks.finalizeUploads).not.toHaveBeenCalled();
  });

  it("only decodes one thumbnail at a time", async () => {
    const settle: Array<(file: File) => void> = [];
    const files = ["a", "b", "c"].map(name => ({ name, type: "image/jpeg", size: 100 })) as File[];
    mocks.compress.mockImplementation(() => new Promise(resolve => settle.push(resolve)));
    const result = uploadOrderPhotosDirect({ orderId: 1, photoType: PhotoType.BEFORE_DELIVERY, files });
    expect(settle).toHaveLength(1);
    settle[0](files[0]);
    await vi.waitFor(() => expect(settle).toHaveLength(2));
    settle[1](files[1]);
    await vi.waitFor(() => expect(settle).toHaveLength(3));
    settle[2](files[2]);
    expect(await result).toMatchObject({ success: true });
  });

  it("reports uncertain confirmation instead of claiming nothing was saved", async () => {
    mocks.finalizeUploads.mockRejectedValueOnce(new Error("connection lost after commit"));
    expect(await uploadOrderPhotosDirect({ orderId: 1, photoType: PhotoType.BEFORE_DELIVERY,
      files: ["a", "b", "c"].map(name => ({ name, type: "image/jpeg", size: 100 })) as File[],
    })).toMatchObject({ success: false, error: { code: "UPLOAD_CONFIRMATION_UNKNOWN" } });
    expect(mocks.finalizeUploads).toHaveBeenCalledOnce();
  });

});
