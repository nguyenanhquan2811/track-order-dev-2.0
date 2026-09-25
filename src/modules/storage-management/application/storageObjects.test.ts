import { createClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { normalizeStoragePath, removeStorageObjectsVerified } from "./storageObjects";

const project = "https://project.supabase.co";
describe("cleanup storage paths", () => {
  it.each(["public", "sign", "authenticated"])("normalizes %s URLs and decodes the key once", (kind) => {
    expect(normalizeStoragePath("photos", `${project}/storage/v1/object/${kind}/photos/orders/1/a%20b.jpg?token=old`, project))
      .toBe("orders/1/a b.jpg");
  });
  it("preserves raw keys including literal percent escapes", () => {
    expect(normalizeStoragePath("photos", "orders/1/a%20b.jpg", project)).toBe("orders/1/a%20b.jpg");
  });
  it.each([
    "https://other.supabase.co/storage/v1/object/public/photos/a.jpg",
    `${project}/storage/v1/object/public/other/a.jpg`,
    `${project}/unrelated/photos/a.jpg`,
    `${project}/storage/v1/object/public/photos/%2E%2E%2Fsecret`,
    `${project}/storage/v1/object/public/photos/bad%ZZ`,
    "", "/absolute.jpg", "../secret", "s3://photos/a.jpg",
  ])("rejects invalid or foreign target %s", (path) => {
    expect(() => normalizeStoragePath("photos", path, project)).toThrow();
  });
});

describe("verified deletion with the installed Supabase SDK", () => {
  function storage(infoStatus: number, deleted: { name: string }[] = []) {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "DELETE") return new Response(JSON.stringify(deleted), { status: 200 });
      return new Response(JSON.stringify(infoStatus === 200 ? { size: 500, contentType: "image/jpeg" }
        : { statusCode: String(infoStatus), error: "error", message: "storage error" }), { status: infoStatus });
    });
    const client = createClient(project, "test-service-key", { global: { fetch: fetcher }, auth: { persistSession: false } });
    return { api: client.storage.from("photos"), fetcher };
  }
  it("accepts acknowledged deletion and sends an object key", async () => {
    const { api, fetcher } = storage(404, [{ name: "orders/1/a.jpg" }]);
    expect(await removeStorageObjectsVerified(api, ["orders/1/a.jpg"])).toEqual(new Set(["orders/1/a.jpg"]));
    expect(JSON.parse(String(fetcher.mock.calls[0][1]?.body))).toEqual({ prefixes: ["orders/1/a.jpg"] });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("accepts empty deletion only when info confirms 404", async () => {
    const { api, fetcher } = storage(404);
    expect(await removeStorageObjectsVerified(api, ["missing.jpg"])).toEqual(new Set());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each([200, 403, 500])("does not mark empty deletion complete when info returns %i", async (status) => {
    await expect(removeStorageObjectsVerified(storage(status).api, ["a.jpg"]))
      .rejects.toThrow("STORAGE_DELETE_NOT_CONFIRMED");
  });
  it("does not trust a deletion acknowledgement if a subsequent read still finds the object", async () => {
    await expect(removeStorageObjectsVerified(storage(200, [{ name: "a.jpg" }]).api, ["a.jpg"]))
      .rejects.toThrow("STORAGE_DELETE_NOT_CONFIRMED");
  });
});
