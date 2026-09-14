import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ sign: vi.fn(), cache: new Map<string, unknown>() }));
vi.mock("@/lib/supabaseServer", () => ({ supabaseAdmin: { storage: {
  from: () => ({ createSignedUrl: mocks.sign }),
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
    vi.useFakeTimers(); vi.setSystemTime(new Date("2026-09-14T00:00:00Z"));
    mocks.cache.clear(); mocks.sign.mockReset();
    mocks.sign.mockImplementation(async (path: string, ttl: number) => ({ data: { signedUrl: `https://storage.test/${path}?ttl=${ttl}&at=${Date.now()}` }, error: null }));
  });
  afterEach(() => vi.useRealTimers());
  it("reuses the original and thumbnail URLs across repeated authorized reads", async () => {
    const photos = [{ filePath: "original", thumbnailPath: "thumbnail" }];
    const first = await signPhotoPaths(photos);
    vi.advanceTimersByTime(60_000);
    expect(await signPhotoPaths(photos)).toEqual(first);
    expect(mocks.sign).toHaveBeenCalledTimes(2);
    expect(mocks.sign).toHaveBeenCalledWith("original", 3600);
  });
  it("does not return an expired stale cache entry", async () => {
    const first = await signPhotoPaths([{ filePath: "original" }]);
    vi.advanceTimersByTime(61 * 60_000);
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

});
