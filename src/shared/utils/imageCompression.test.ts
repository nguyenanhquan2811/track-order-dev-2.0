import { afterEach, describe, expect, it, vi } from "vitest";
import { canvasToBlob, dataUrlToBlob, getImageExtension } from "./imageCompression";

function canvasEncoder(overrides: {
  toBlob?: HTMLCanvasElement["toBlob"];
  toDataURL?: HTMLCanvasElement["toDataURL"];
}) {
  return {
    toBlob: overrides.toBlob,
    toDataURL: overrides.toDataURL ?? vi.fn(() => "data:image/png;base64,AP8Q"),
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe("canvas image encoding", () => {
  it("ưu tiên toBlob và không tạo Base64 khi browser hoạt động bình thường", async () => {
    const expected = new Blob(["jpeg"], { type: "image/jpeg" });
    const toDataURL = vi.fn(() => "data:image/png;base64,AP8Q");
    const canvas = canvasEncoder({
      toBlob: vi.fn((callback) => callback(expected)),
      toDataURL,
    });

    await expect(canvasToBlob(canvas, "image/jpeg", 0.4)).resolves.toBe(expected);
    expect(toDataURL).not.toHaveBeenCalled();
  });

  it("fallback trong bộ nhớ khi toBlob trả null", async () => {
    const canvas = canvasEncoder({
      toBlob: vi.fn((callback) => callback(null)),
    });

    const blob = await canvasToBlob(canvas, "image/webp", 0.4);

    expect(blob.type).toBe("image/png");
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual([0, 255, 16]);
  });

  it("fallback sau timeout nếu WebView không gọi callback toBlob", async () => {
    vi.useFakeTimers();
    const toDataURL = vi.fn(() => "data:image/jpeg;base64,/9g=");
    const canvas = canvasEncoder({
      toBlob: vi.fn(() => undefined),
      toDataURL,
    });

    const result = canvasToBlob(canvas, "image/jpeg", 0.4, 100);
    await vi.advanceTimersByTimeAsync(100);
    const blob = await result;

    expect(blob.type).toBe("image/jpeg");
    expect(toDataURL).toHaveBeenCalledOnce();
  });

  it("fallback khi browser không có toBlob", async () => {
    const blob = await canvasToBlob(canvasEncoder({}), "image/png", 0.4);
    expect(blob.type).toBe("image/png");
  });

  it("từ chối Data URL sai định dạng thay vì tạo file hỏng", () => {
    expect(() => dataUrlToBlob("not-a-data-url")).toThrow("Data URL không hợp lệ");
    expect(() => dataUrlToBlob("data:image/png,raw")).toThrow("không dùng Base64");
  });

  it("giữ phần mở rộng đồng nhất với MIME thực tế", () => {
    expect(getImageExtension("image/jpeg")).toBe(".jpg");
    expect(getImageExtension("image/png")).toBe(".png");
    expect(getImageExtension("image/webp")).toBe(".webp");
  });
});
