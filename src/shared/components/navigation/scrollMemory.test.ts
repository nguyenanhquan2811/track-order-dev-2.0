import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPendingRestore,
  consumePendingRestore,
  consumeRouteState,
  normalizeScrollKey,
  peekPendingRestore,
  readRouteScroll,
  saveRouteScroll,
  saveRouteState,
} from "./scrollMemory";

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear() {
      data.clear();
    },
    getItem(key: string) {
      return data.has(key) ? data.get(key)! : null;
    },
    key(index: number) {
      return [...data.keys()][index] ?? null;
    },
    removeItem(key: string) {
      data.delete(key);
    },
    setItem(key: string, value: string) {
      data.set(key, String(value));
    },
  };
}

function setupWindow(origin = "https://app.example.com") {
  const sessionStorage = createMemoryStorage();
  vi.stubGlobal("window", {
    location: { origin, href: `${origin}/orders` },
    sessionStorage,
  });
  return sessionStorage;
}

describe("scrollMemory", () => {
  beforeEach(() => {
    vi.useRealTimers();
    clearPendingRestore();
    setupWindow();
  });

  it("normalizes internal URLs without hash and rejects external URLs", () => {
    expect(normalizeScrollKey("/orders?status=PREPARING#row-1")).toBe("/orders?status=PREPARING");
    expect(normalizeScrollKey("https://app.example.com/orders/production?q=BH#order-42")).toBe(
      "/orders/production?q=BH",
    );
    expect(normalizeScrollKey("https://evil.example.com/orders")).toBeNull();
    expect(normalizeScrollKey("javascript:alert(1)")).toBeNull();
  });

  it("saves, reads, and expires scroll positions", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T09:00:00Z"));
    saveRouteScroll("/orders?status=PREPARING", 1420.6);
    expect(readRouteScroll("/orders?status=PREPARING")).toBe(1421);

    vi.advanceTimersByTime(31 * 60 * 1000);
    expect(readRouteScroll("/orders?status=PREPARING")).toBeNull();
  });

  it("tracks pending restore intent and consumes it only for the matching route", () => {
    saveRouteScroll("/orders?q=BH", 880);
    const pending = consumePendingRestore("/orders?q=BH");
    expect(pending).toBeNull();

    // Mark restore for /orders?q=BH#order-10 and match normalized key /orders?q=BH
    const storage = setupWindow();
    saveRouteScroll("/orders?q=BH", 880);
    expect(peekPendingRestore("/orders?q=BH")).toBe(false);

    storage.setItem(
      "app:pending-scroll-restore:v1",
      JSON.stringify({ key: "/orders?q=BH", y: 880, ts: Date.now() }),
    );
    expect(peekPendingRestore("/orders?q=OTHER")).toBe(false);
    expect(peekPendingRestore("/orders?q=BH")).toBe(true);
    expect(consumePendingRestore("/orders?q=OTHER")).toBeNull();
    expect(consumePendingRestore("/orders?q=BH")).toMatchObject({ key: "/orders?q=BH", y: 880 });
    expect(peekPendingRestore("/orders?q=BH")).toBe(false);
  });

  it("saves and consumes per-route state snapshots once", () => {
    saveRouteState("orders-table", "/orders", { count: 90, nextCursor: "c-90" });
    expect(consumeRouteState("orders-table", "/orders?tab=1")).toBeNull();
    expect(consumeRouteState("orders-table", "/orders")).toEqual({ count: 90, nextCursor: "c-90" });
    expect(consumeRouteState("orders-table", "/orders")).toBeNull();
  });
});
