import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import Loading from "./Loading";

describe("Loading", () => {
  it("defaults to overlay variant with accessible status label", () => {
    const html = renderToStaticMarkup(<Loading />);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-label="Đang tải…"');
    expect(html).toContain("<svg");
  });

  it("renders section variant with visible label", () => {
    const html = renderToStaticMarkup(<Loading variant="section" label="Đang tải dữ liệu…" />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Đang tải dữ liệu…");
    expect(html).not.toContain('aria-label="Đang tải…"');
  });

  it("renders inline variant with sm/md sizes cleanly", () => {
    const sm = renderToStaticMarkup(<Loading variant="inline" size="sm" label="Đang lưu..." />);
    expect(sm).toContain("Đang lưu...");
    expect(sm).toContain('stroke-width="6"');
    const md = renderToStaticMarkup(<Loading variant="inline" size="md" ariaLabel="Đang tải ảnh…" />);
    expect(md).toContain('aria-label="Đang tải ảnh…"');
  });
});
