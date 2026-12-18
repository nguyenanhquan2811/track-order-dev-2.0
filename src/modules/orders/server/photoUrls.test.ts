import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ sign: vi.fn(), bucket: vi.fn(), publicUrl: vi.fn(), cache: new Map<string, unknown>() }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseAdmin: { storage: {
  getBucket: mocks.bucket,
  from: () => ({ createSignedUrl: mocks.sign, getPublicUrl: mocks.publicUrl }),
} } }));
// Deliberately return stale entries too, as Next Data Cache may do after idle time.
vi.mock("next/cache", () => ({ unstable_cache: (fn: (...args: unknown[]) => Promise<unknown>) => async (...args: unknown[]) => {
  const key = JSON.stringify(args);
  if (!mocks.cache.has(key)) mocks.cache.set(key, await fn(...args));
  return mocks.cache.get(key);
} }));
import { signPhotoPaths } from "./photoUrls";

describe("signed photo reuse", () => {
  beforeEach(() => {
    vi.stubEnv("ORDER_PHOTO_URL_MODE", "auto");
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-09-14T00:00:00Z"));
    mocks.cache.clear(); mocks.sign.mockReset();
    mocks.bucket.mockReset().mockResolvedValue({ data: { public: false }, error: null });
    mocks.publicUrl.mockReset().mockImplementation((path: string) => ({ data: { publicUrl: `https://storage.test/public/photos/${path}` } }));
    mocks.sign.mockImplementation(async (path: string, ttl: number) => ({ data: { signedUrl: `https://storage.test/${path}?ttl=${ttl}&at=${Date.now()}` }, error: null }));
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
  it("reuses the original and thumbnail URLs across repeated authorized reads", async () => {
    const photos = [{ filePath: "original", thumbnailPath: "thumbnail" }];
    const first = await signPhotoPaths(photos);
    vi.advanceTimersByTime(6 * 24 * 60 * 60_000);
    expect(await signPhotoPaths(photos)).toEqual(first);
    expect(mocks.sign).toHaveBeenCalledTimes(2);
    expect(mocks.sign).toHaveBeenCalledWith("original", 604800);
  });
  it("does not return an expired stale cache entry", async () => {
    const first = await signPhotoPaths([{ filePath: "original" }]);
    vi.advanceTimersByTime(8 * 24 * 60 * 60_000);
    expect(await signPhotoPaths([{ filePath: "original" }])).not.toEqual(first);
    expect(mocks.sign).toHaveBeenCalledTimes(2);
  });
  it("caps public signing to the tracking grant lifetime", async () => {
    const result = await signPhotoPaths([{ filePath: "original" }], new Date(Date.now() + 120_000));
    expect(result.success).toBe(true);
    expect(mocks.sign).toHaveBeenLastCalledWith("original", 120);
  });
  it("rejects an expired grant", async () => {
    expect(await signPhotoPaths([{ filePath: "original" }], new Date(Date.now() - 1000))).toMatchObject({ success: false });
  });
  it("reuses a 15-minute URL for public links without an expiry", async () => {
    const photos = [{ filePath: "original" }];
    const first = await signPhotoPaths(photos, null);
    vi.advanceTimersByTime(1000);
    expect(await signPhotoPaths(photos, null)).toEqual(first);
    expect(mocks.sign).toHaveBeenCalledOnce();
    expect(mocks.sign).toHaveBeenCalledWith("original", 900);
  });

  it("does not share an internal week-long URL with public tracking", async () => {
    const photos = [{ filePath: "original", thumbnailPath: "thumbnail" }];
    const internal = await signPhotoPaths(photos);
    const publicPhotos = await signPhotoPaths(photos, null);
    expect(publicPhotos).not.toEqual(internal);
    expect(mocks.sign).toHaveBeenCalledWith("original", 900);
    expect(mocks.sign).toHaveBeenCalledWith("thumbnail", 900);
    expect(await signPhotoPaths(photos)).toEqual(internal);
    expect(mocks.sign).toHaveBeenCalledTimes(4);
  });

  it("renews a cached internal URL before its last minute", async () => {
    const photos = [{ filePath: "original" }];
    const first = await signPhotoPaths(photos);
    vi.advanceTimersByTime((604800 - 30) * 1000);
    expect(await signPhotoPaths(photos)).not.toEqual(first);
    expect(mocks.sign).toHaveBeenCalledTimes(2);
  });

  it("does not reuse a public URL beyond a shorter tracking grant", async () => {
    const photos = [{ filePath: "original" }];
    await signPhotoPaths(photos, null);
    vi.advanceTimersByTime(1000);
    const result = await signPhotoPaths(photos, new Date(Date.now() + 120_000));
    expect(result.success).toBe(true);
    expect(mocks.sign).toHaveBeenLastCalledWith("original", 120);
  });

  it("shares stable public original/thumbnail URLs across internal and tracking views", async () => {
    mocks.bucket.mockResolvedValue({ data: { public: true }, error: null });
    const photos = [{ id: 1, filePath: "original", thumbnailPath: "thumbnail" }];
    const first = await signPhotoPaths(photos);
    expect(first).toMatchObject({ success: true, data: [{ id: 1, filePath: "https://storage.test/public/photos/original", thumbnailPath: "https://storage.test/public/photos/thumbnail" }] });
    vi.advanceTimersByTime(1000);
    expect(await signPhotoPaths(photos, new Date(Date.now() + 120_000))).toEqual(first);
    expect(mocks.sign).not.toHaveBeenCalled();
    expect(mocks.bucket).toHaveBeenCalledOnce();
  });

  it("still rejects an expired tracking grant when the bucket is public", async () => {
    mocks.bucket.mockResolvedValue({ data: { public: true }, error: null });
    expect(await signPhotoPaths([{ filePath: "original" }], new Date(Date.now() - 1000)))
      .toMatchObject({ success: false, error: { code: "FORBIDDEN" } });
    expect(mocks.publicUrl).not.toHaveBeenCalled();
  });

  it("can force signed URLs even with cached public bucket metadata", async () => {
    mocks.bucket.mockResolvedValue({ data: { public: true }, error: null });
    await signPhotoPaths([{ filePath: "original" }]);
    vi.stubEnv("ORDER_PHOTO_URL_MODE", "signed");
    expect(await signPhotoPaths([{ filePath: "original" }])).toMatchObject({ success: true });
    expect(mocks.sign).toHaveBeenCalledWith("original", 604800);
    expect(mocks.bucket).toHaveBeenCalledOnce();
  });

  it.each(["returned error", "network exception"])("falls back to signed URLs after a bucket %s", async (mode) => {
    if (mode === "returned error") mocks.bucket.mockResolvedValue({ data: null, error: new Error("unavailable") });
    else mocks.bucket.mockRejectedValue(new Error("network"));
    expect(await signPhotoPaths([{ filePath: "original" }])).toMatchObject({ success: true });
    expect(mocks.sign).toHaveBeenCalledWith("original", 604800);
    expect(mocks.publicUrl).not.toHaveBeenCalled();
  });

  it("preserves legacy external URLs and skips metadata for empty galleries", async () => {
    expect(await signPhotoPaths([])).toMatchObject({ success: true, data: [] });
    expect(await signPhotoPaths([{ filePath: "https://legacy.test/photo.jpg" }])).toMatchObject({
      success: true, data: [{ filePath: "https://legacy.test/photo.jpg", thumbnailPath: null }],
    });
    expect(mocks.bucket).not.toHaveBeenCalled();
    expect(mocks.sign).not.toHaveBeenCalled();
  });

});
