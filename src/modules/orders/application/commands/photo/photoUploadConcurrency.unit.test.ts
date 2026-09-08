import { describe, expect, it, vi } from "vitest";
import { lockPhotoUploadPaths } from "./photoUploadConcurrency";

describe("lockPhotoUploadPaths", () => {
  it("locks each distinct path in stable order", async () => {
    const queryRaw = vi.fn().mockResolvedValue([]);

    await lockPhotoUploadPaths({ $queryRaw: queryRaw } as never, ["z-path", "a-path", "z-path"]);

    expect(queryRaw).toHaveBeenCalledTimes(2);
    expect(queryRaw.mock.calls.map((call) => call[1])).toEqual(["a-path", "z-path"]);
  });
});
