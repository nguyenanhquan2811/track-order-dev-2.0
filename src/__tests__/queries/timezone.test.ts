import { describe, expect, it } from "vitest";
import { isValidVietnamDate, vietnamDateRange, vietnamDateString } from "@/shared/utils/timezone";

describe("Vietnam date helpers", () => {
  it("computes today independently of the server timezone", () => {
    expect(vietnamDateString(new Date("2026-08-16T18:30:00.000Z"))).toBe("2026-08-17");
  });

  it("returns start-inclusive and end-exclusive UTC bounds", () => {
    expect(vietnamDateRange("2026-08-17", "2026-08-18")).toMatchObject({
      startInclusive: new Date("2026-08-16T17:00:00.000Z"),
      endExclusive: new Date("2026-08-18T17:00:00.000Z"),
    });
  });

  it("rejects calendar rollovers", () => {
    expect(isValidVietnamDate("2026-02-28")).toBe(true);
    expect(isValidVietnamDate("2026-02-31")).toBe(false);
  });
});
