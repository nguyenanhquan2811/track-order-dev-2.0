import { describe, expect, it, vi } from "vitest";
import {
  resolvePushDeviceState,
  unsubscribeThenDeactivate,
  urlBase64ToUint8Array,
} from "./client";

describe("Web Push client state machine", () => {
  it("phân loại unsupported/iOS/denied/subscribed theo đúng ưu tiên", () => {
    expect(resolvePushDeviceState({
      supported: false, ios: false, standalone: false, permission: "default", subscribed: false,
    })).toBe("unsupported");
    expect(resolvePushDeviceState({
      supported: true, ios: true, standalone: false, permission: "default", subscribed: false,
    })).toBe("ios-not-installed");
    expect(resolvePushDeviceState({
      supported: true, ios: false, standalone: false, permission: "denied", subscribed: false,
    })).toBe("denied");
    expect(resolvePushDeviceState({
      supported: true, ios: false, standalone: false, permission: "granted", subscribed: true,
    })).toBe("subscribed");
  });

  it("chuyển VAPID URL-safe base64 thành applicationServerKey", () => {
    expect(Array.from(urlBase64ToUint8Array("AQIDBA"))).toEqual([1, 2, 3, 4]);
  });

  it("explicit logout unsubscribe browser trước khi deactivate server", async () => {
    const order: string[] = [];
    const subscription = {
      endpoint: "https://push.example.test/private",
      unsubscribe: vi.fn(async () => { order.push("unsubscribe"); return true; }),
    };
    const deactivate = vi.fn(async () => { order.push("deactivate"); });

    await expect(unsubscribeThenDeactivate(subscription, deactivate)).resolves.toMatchObject({
      success: true,
    });

    expect(order).toEqual(["unsubscribe", "deactivate"]);
    expect(deactivate).toHaveBeenCalledWith(subscription.endpoint);
  });

  it("vẫn deactivate server nếu browser unsubscribe báo lỗi", async () => {
    const deactivate = vi.fn().mockResolvedValue(undefined);
    const browserError = new Error("browser unsubscribe failed");

    await expect(unsubscribeThenDeactivate({
      endpoint: "https://push.example.test/private",
      unsubscribe: vi.fn().mockRejectedValue(browserError),
    }, deactivate)).resolves.toEqual({
      success: false,
      error: "Không thể tắt đăng ký thông báo trên trình duyệt.",
    });

    expect(deactivate).toHaveBeenCalledTimes(1);
  });
});
