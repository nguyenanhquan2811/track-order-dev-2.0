import { beforeEach, describe, expect, it, vi } from "vitest";
import { PhotoType } from "@prisma/client";

const mocks = vi.hoisted(() => ({
  issueUploadUrls: vi.fn(),
  uploadToSignedUrl: vi.fn(),
  finalizeUploads: vi.fn(),
  discardUploads: vi.fn(),
}));

vi.mock("../actions", () => ({
  issueUploadUrlsCommand: mocks.issueUploadUrls,
  finalizeUploadsCommand: mocks.finalizeUploads,
  discardUploadsCommand: mocks.discardUploads,
}));

vi.mock("@/lib/supabaseBrowserClient", () => ({
  getSupabaseBrowser: () => ({
    storage: {
      from: () => ({ uploadToSignedUrl: mocks.uploadToSignedUrl }),
    },
  }),
}));

import { uploadOrderPhotosDirect } from "./uploadOrderPhotos";

describe("uploadOrderPhotosDirect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.issueUploadUrls.mockResolvedValue([
      { path: "orders/1/a.jpg", token: "a" },
      { path: "orders/1/b.jpg", token: "b" },
      { path: "orders/1/c.jpg", token: "c" },
    ]);
    mocks.uploadToSignedUrl.mockResolvedValue({ error: null });
    mocks.finalizeUploads.mockResolvedValue({ success: true });
  });

  it("issues all upload tickets through one Server Action", async () => {
    const files = [
      { name: "a.jpg", type: "image/jpeg", size: 100 },
      { name: "b.jpg", type: "image/jpeg", size: 200 },
      { name: "c.jpg", type: "image/jpeg", size: 300 },
    ] as File[];

    await uploadOrderPhotosDirect({
      orderId: 1,
      photoType: PhotoType.BEFORE_DELIVERY,
      files,
    });

    expect(mocks.issueUploadUrls).toHaveBeenCalledOnce();
    expect(mocks.issueUploadUrls.mock.calls[0][0]).toHaveLength(3);
    expect(mocks.uploadToSignedUrl).toHaveBeenCalledTimes(3);
    expect(mocks.finalizeUploads).toHaveBeenCalledOnce();
  });
});
