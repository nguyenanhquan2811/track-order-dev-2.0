export type TrackingLinkGenerationResult = {
  success: boolean;
  link?: string;
  error?: string;
};

type ClipboardDependencies = {
  clipboard?: Pick<Clipboard, "write">;
  ClipboardItem?: typeof globalThis.ClipboardItem;
};

export class TrackingLinkGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TrackingLinkGenerationError";
  }
}

/**
 * Starts the clipboard write in the originating click task. WebKit requires
 * this, so the asynchronously generated link is supplied as ClipboardItem data.
 */
export async function writeTrackingLinkToClipboard(
  generateLink: () => Promise<TrackingLinkGenerationResult>,
  dependencies: ClipboardDependencies = {},
): Promise<void> {
  const clipboard = dependencies.clipboard ?? globalThis.navigator?.clipboard;
  const ClipboardItemConstructor = dependencies.ClipboardItem ?? globalThis.ClipboardItem;

  if (!clipboard?.write || typeof ClipboardItemConstructor !== "function") {
    throw new Error("Clipboard API is not available.");
  }

  const linkBlobPromise = generateLink().then((result) => {
    if (!result.success || !result.link) {
      throw new TrackingLinkGenerationError(
        result.error || "Đã có lỗi xảy ra khi tạo link.",
      );
    }

    return new Blob([result.link], { type: "text/plain" });
  });

  const item = new ClipboardItemConstructor({
    "text/plain": linkBlobPromise,
  });

  try {
    await clipboard.write([item]);
  } catch (clipboardError) {
    // Prefer the actionable Server Action error when link generation failed.
    try {
      await linkBlobPromise;
    } catch (generationError) {
      throw generationError;
    }
    throw clipboardError;
  }
}
