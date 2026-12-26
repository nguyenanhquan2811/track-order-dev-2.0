import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/modules/orders/actions", () => ({
  getDeliveryEpodProofAction: vi.fn(),
  saveDeliveryEpodSignatureAction: vi.fn(),
  transitionOrderStatusCommand: vi.fn(),
}));
import { EpodFinish } from "./EpodFinish";

describe("EpodFinish full-screen customer handoff", () => {
  it("renders native dialog with safe order summary and explicit proof choices", () => {
    const html = renderToStaticMarkup(createElement(EpodFinish, {
      orderId: 42, orderCode: "BH00042", customerName: "Khách fixture", address: "Địa chỉ fixture",
      version: 3, hasAfterPhoto: false, hasReceiptPhoto: false, onSuccess: vi.fn(), onExit: vi.fn(),
      afterPhoto: "AFTER_UPLOAD", receiptPhoto: "RECEIPT_UPLOAD",
    }));
    expect(html).toContain("<dialog");
    expect(html).not.toContain("<input");
    expect(html).not.toContain("<select");
    expect(html).not.toContain("Địa chỉ fixture");
    expect(html).toContain("BH00042");
    expect(html).toContain("Ký lại");
    expect(html).toContain("Xác nhận");
    expect(html).toContain("Quay về đơn hàng");
    expect(html).toContain("Phiếu giấy");
    expect(html).toContain("Ký nhận hàng");
    expect(html).toContain("<canvas");
    expect(html.split("<dialog")[0]).not.toContain("disabled");
    expect(html).not.toContain("AFTER_UPLOAD");
    expect(html).not.toContain("RECEIPT_UPLOAD");
    expect(html).not.toContain("Hoàn tất giao hàng");
  });

  it("shows optional receipt upload after signing while requiring only the after-delivery photo", () => {
    const source = readFileSync(new URL("./EpodFinish.tsx", import.meta.url), "utf8");
    expect(source).toContain("const valid = props.hasAfterPhoto && (paper ? props.hasReceiptPhoto : signed && confirmed && !!recipientName.trim());");
    expect(source).toContain("Tùy chọn khi đã ký nhận (không bắt buộc)");
    expect(source).toMatch(/props\.afterPhoto[\s\S]*props\.receiptPhoto/);
  });
});
