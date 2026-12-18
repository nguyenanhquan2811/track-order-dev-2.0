import { describe, expect, it } from "vitest";
import { isValidVietnamDate, vietnamDashboardDateRange, vietnamDateRange, vietnamDateString } from "@/shared/utils/timezone";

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

  it("uses Monday-Sunday weeks across month boundaries and half-open Vietnam bounds", () => {
    expect(vietnamDashboardDateRange("week", undefined, undefined, new Date("2026-09-01T05:00:00.000Z"))).toMatchObject({
      period: "week", startDate: "2026-08-31", endDate: "2026-09-06",
      startInclusive: new Date("2026-08-30T17:00:00.000Z"),
      endExclusive: new Date("2026-09-06T17:00:00.000Z"),
    });
  });

  it("handles month rollover and invalid presets fail closed to today", () => {
    expect(vietnamDashboardDateRange("month", undefined, undefined, new Date("2026-12-31T18:00:00.000Z"))).toMatchObject({
      period: "month", startDate: "2027-01-01", endDate: "2027-01-31",
    });
    expect(vietnamDashboardDateRange("nonsense", undefined, undefined, new Date("2026-12-31T18:00:00.000Z")))
      .toMatchObject({ period: "today", startDate: "2027-01-01", endDate: "2027-01-01" });
  });

  it("handles cross-year week and preserves old date-only dashboard URLs", () => {
    const now = new Date("2026-12-31T17:00:00.000Z");
    expect(vietnamDashboardDateRange("week", undefined, undefined, now)).toMatchObject({
      startDate: "2026-12-28", endDate: "2027-01-03",
      startInclusive: new Date("2026-12-27T17:00:00.000Z"), endExclusive: new Date("2027-01-03T17:00:00.000Z"),
    });
    expect(vietnamDashboardDateRange(undefined, "2026-12-25", "2027-01-01", now)).toMatchObject({
      period: "custom", startInclusive: new Date("2026-12-24T17:00:00.000Z"), endExclusive: new Date("2027-01-01T17:00:00.000Z"),
    });
  });
});
