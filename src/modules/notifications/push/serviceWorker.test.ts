import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";

type WorkerHandler = (event: Record<string, unknown>) => void;

function loadWorker() {
  const handlers = new Map<string, WorkerHandler>();
  const showNotification = vi.fn().mockResolvedValue(undefined);
  const matchAll = vi.fn();
  const openWindow = vi.fn();
  const worker = {
    location: { origin: "https://app.example.test" },
    registration: { showNotification },
    clients: { matchAll, openWindow },
    addEventListener: (name: string, handler: WorkerHandler) => handlers.set(name, handler),
  };
  const source = readFileSync(resolve(process.cwd(), "public/sw.js"), "utf8");
  new Function("self", source)(worker);
  return { handlers, showNotification, matchAll, openWindow };
}

describe("push service worker", () => {
  it("payload lỗi vẫn hiển thị fallback không nhạy cảm", async () => {
    const { handlers, showNotification } = loadWorker();
    let pending: Promise<unknown> | undefined;
    handlers.get("push")?.({
      data: { json: () => { throw new Error("bad json"); } },
      waitUntil: (promise: Promise<unknown>) => { pending = promise; },
    });
    await pending;

    expect(showNotification).toHaveBeenCalledWith("Track Order", expect.objectContaining({
      body: "Có cập nhật đơn hàng mới.",
      badge: "/icon-192.png",
      data: { url: "/notifications", notificationId: null },
    }));
  });

  it("click focus/navigate client cùng origin và gửi notificationId về bridge", async () => {
    const { handlers, matchAll, openWindow } = loadWorker();
    const client = {
      url: "https://app.example.test/orders",
      navigate: vi.fn().mockResolvedValue(undefined),
      focus: vi.fn().mockResolvedValue(undefined),
      postMessage: vi.fn(),
    };
    matchAll.mockResolvedValue([client]);
    let pending: Promise<unknown> | undefined;
    handlers.get("notificationclick")?.({
      notification: {
        data: { url: "/orders/42", notificationId: 99 },
        close: vi.fn(),
      },
      waitUntil: (promise: Promise<unknown>) => { pending = promise; },
    });
    await pending;

    expect(client.navigate).toHaveBeenCalledWith("https://app.example.test/orders/42");
    expect(client.focus).toHaveBeenCalled();
    expect(client.postMessage).toHaveBeenCalledWith({
      type: "PUSH_NOTIFICATION_CLICKED",
      notificationId: 99,
    });
    expect(openWindow).not.toHaveBeenCalled();
  });

  it("click mở window mới nếu chưa có client", async () => {
    const { handlers, matchAll, openWindow } = loadWorker();
    const opened = { postMessage: vi.fn() };
    matchAll.mockResolvedValue([]);
    openWindow.mockResolvedValue(opened);
    let pending: Promise<unknown> | undefined;
    handlers.get("notificationclick")?.({
      notification: { data: { url: "/notifications", notificationId: 5 }, close: vi.fn() },
      waitUntil: (promise: Promise<unknown>) => { pending = promise; },
    });
    await pending;

    expect(openWindow).toHaveBeenCalledWith("https://app.example.test/notifications");
    expect(opened.postMessage).toHaveBeenCalled();
  });
});
