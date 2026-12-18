import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
vi.mock("@/modules/orders/actions", () => ({ deletePhotoCommand: vi.fn() }));
vi.mock("@/modules/orders/client/uploadOrderPhotos", () => ({ uploadOrderPhotosDirect: vi.fn() }));
import { ViewImageMulti } from "./OrderPhotos";

describe("photo gallery download boundary", () => {
  it("renders only thumbnails until the full-screen viewer is opened", () => {
    const html = renderToStaticMarkup(<ViewImageMulti filePaths={["https://storage.test/full-secret.jpg"]}
      thumbnailPaths={["https://storage.test/thumb.jpg"]} photoIds={[1]} />);
    expect(html).toContain("thumb.jpg");
    expect(html).not.toContain("full-secret.jpg");
    expect(html).toContain('loading="lazy"');
  });
  it("does not silently download originals for legacy photos without thumbnails", () => {
    const html = renderToStaticMarkup(<ViewImageMulti filePaths={["https://storage.test/legacy-full.jpg"]} photoIds={[1]} />);
    expect(html).not.toContain("legacy-full.jpg");
    expect(html).toContain("/file.svg");
  });
});
