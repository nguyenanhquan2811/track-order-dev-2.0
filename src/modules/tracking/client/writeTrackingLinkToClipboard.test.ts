import { describe, expect, it, vi } from "vitest";
import {
  TrackingLinkGenerationError,
  writeTrackingLinkToClipboard,
  type TrackingLinkGenerationResult,
} from "./writeTrackingLinkToClipboard";

type ClipboardItemValue = string | Blob | PromiseLike<string | Blob>;
type ClipboardItemData = Record<string, ClipboardItemValue>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });

  return { promise, resolve, reject };
}

function fakeClipboardItemConstructor(
  capture: (data: ClipboardItemData) => void,
): typeof ClipboardItem {
  class FakeClipboardItem {
    constructor(data: ClipboardItemData) {
      capture(data);
    }
  }

  return FakeClipboardItem as unknown as typeof ClipboardItem;
}

describe("writeTrackingLinkToClipboard", () => {
  it("starts clipboard.write synchronously while link generation is still pending", async () => {
    const generation = deferred<TrackingLinkGenerationResult>();
    const events: string[] = [];
    let itemData: ClipboardItemData | undefined;
    let copiedBlob: Blob | undefined;

    const generateLink = vi.fn(() => {
      events.push("generate");
      return generation.promise;
    });
    const write = vi.fn(async () => {
      events.push("write");
      const value = await itemData?.["text/plain"];
      if (value instanceof Blob) copiedBlob = value;
    });

    const operation = writeTrackingLinkToClipboard(generateLink, {
      clipboard: { write },
      ClipboardItem: fakeClipboardItemConstructor((data) => {
        itemData = data;
      }),
    });

    expect(events).toEqual(["generate", "write"]);
    expect(write).toHaveBeenCalledOnce();

    generation.resolve({
      success: true,
      link: "https://orders.example.test/track/token",
    });
    await operation;

    expect(copiedBlob?.type).toBe("text/plain");
    await expect(copiedBlob?.text()).resolves.toBe(
      "https://orders.example.test/track/token",
    );
  });

  it("surfaces the Server Action error when link generation fails", async () => {
    let itemData: ClipboardItemData | undefined;
    const write = vi.fn(async () => {
      await itemData?.["text/plain"];
    });

    const operation = writeTrackingLinkToClipboard(
      async () => ({ success: false, error: "Không tìm thấy đơn hàng." }),
      {
        clipboard: { write },
        ClipboardItem: fakeClipboardItemConstructor((data) => {
          itemData = data;
        }),
      },
    );

    await expect(operation).rejects.toEqual(
      new TrackingLinkGenerationError("Không tìm thấy đơn hàng."),
    );
  });

  it("preserves a clipboard failure after successful link generation", async () => {
    const clipboardError = new Error("NotAllowedError");
    let itemData: ClipboardItemData | undefined;
    const write = vi.fn(async () => {
      await itemData?.["text/plain"];
      throw clipboardError;
    });

    const operation = writeTrackingLinkToClipboard(
      async () => ({
        success: true,
        link: "https://orders.example.test/track/token",
      }),
      {
        clipboard: { write },
        ClipboardItem: fakeClipboardItemConstructor((data) => {
          itemData = data;
        }),
      },
    );

    await expect(operation).rejects.toBe(clipboardError);
  });
});
