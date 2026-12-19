import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/modules/orders/actions", () => ({ transitionOrderStatusCommand: vi.fn() }));
import { EpodFinish } from "./EpodFinish";

describe("EpodFinish full-screen customer handoff", () => {
  it("renders native dialog with safe order summary and explicit proof choices", () => {
    const html = renderToStaticMarkup(createElement(EpodFinish, {
      orderId: 42, orderCode: "BH00042", customerName: "Khách fixture", address: "Địa chỉ fixture",
      version: 3, hasAfterPhoto: false, hasReceiptPhoto: false, onSuccess: vi.fn(),
      afterPhoto: "AFTER_UPLOAD", receiptPhoto: "RECEIPT_UPLOAD",
    }));
    expect(html).toContain("<dialog");
    expect(html).toContain("Thông tin giao hàng");
    expect(html).toContain("Khách fixture");
    expect(html).toContain("Địa chỉ fixture");
    expect(html).toContain("Ký trực tiếp");
    expect(html).toContain("Phiếu giấy");
    expect(html).toContain("Ký nhận hàng");
    expect(html).toContain("<canvas");
    expect(html.split("<dialog")[0]).not.toContain("disabled");
    expect(html).not.toContain("AFTER_UPLOAD");
    expect(html).not.toContain("RECEIPT_UPLOAD");
    expect(html).not.toContain("Nhân viên chốt giao hàng");
  });
});
