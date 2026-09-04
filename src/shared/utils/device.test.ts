import { describe, expect, it } from "vitest";
import { isMobileCaptureDevice } from "./device";

describe("isMobileCaptureDevice", () => {
  it.each([
    ["Android", "Linux armv8l", 5],
    ["iPhone", "iPhone", 5],
    ["iPadOS dùng desktop User-Agent", "MacIntel", 5],
  ])("nhận diện %s để mở camera native", (_label, platform, maxTouchPoints) => {
    const userAgent = platform === "MacIntel" ? "Mozilla/5.0 (Macintosh) Version/18 Safari/605.1.15" : _label;
    expect(isMobileCaptureDevice({ userAgent, platform, maxTouchPoints })).toBe(true);
  });

  it("không nhận nhầm máy Mac thông thường", () => {
    expect(isMobileCaptureDevice({
      userAgent: "Mozilla/5.0 (Macintosh) Version/18 Safari/605.1.15",
      platform: "MacIntel",
      maxTouchPoints: 0,
    })).toBe(false);
  });
});
