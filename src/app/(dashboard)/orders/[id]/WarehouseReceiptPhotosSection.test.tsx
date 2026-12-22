import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WarehouseReceiptPhotosSection } from "./WarehouseReceiptPhotosSection";

const mocks = vi.hoisted(() => ({
  viewImageMulti: vi.fn((props: { filePaths: string[]; photoIds: string[]; deletePermission?: boolean }) => (
    <div data-testid="gallery" data-delete={String(props.deletePermission)} data-ids={props.photoIds.join(",")}>
      {props.filePaths.join("|")}
    </div>
  )),
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/shared/components/order/OrderPhotos", () => ({
  ViewImageMulti: mocks.viewImageMulti,
}));

beforeEach(() => {
  mocks.viewImageMulti.mockClear();
});

describe("WarehouseReceiptPhotosSection", () => {
  it("renders nothing when there are no warehouse receipt photos", () => {
    const html = renderToStaticMarkup(<WarehouseReceiptPhotosSection receipts={[]} />);
    expect(html).toBe("");
    expect(mocks.viewImageMulti).not.toHaveBeenCalled();
  });

  it("groups photos by cycle and kind, disables deletion, and shows retry notice for unavailable previews", () => {
    const html = renderToStaticMarkup(
      <WarehouseReceiptPhotosSection
        receipts={[
          {
            evidenceId: "ev-2-goods",
            kind: "GOODS",
            cycle: 2,
            consumedAt: "2026-12-20T08:30:00.000Z",
            viewUrl: "https://signed.example/2-goods",
          },
          {
            evidenceId: "ev-2-note",
            kind: "DELIVERY_NOTE",
            cycle: 2,
            consumedAt: "2026-12-20T08:30:00.000Z",
            viewUrl: null,
          },
          {
            evidenceId: "ev-1-goods",
            kind: "GOODS",
            cycle: 1,
            consumedAt: "2026-12-19T02:00:00.000Z",
            viewUrl: "https://signed.example/1-goods",
          },
        ]}
      />,
    );

    expect(html).toContain("Ảnh nhập kho");
    expect(html).toContain("Hàng hóa: 2 · Phiếu giao: 1");
    expect(html).toContain("Đợt 2 · ");
    expect(html).toContain("Đợt 1 · ");
    expect(html).toContain("Ảnh hàng hóa");
    expect(html).toContain("Ảnh phiếu giao hàng");
    expect(html).toContain("Chưa tải được 1 ảnh xem trước.");
    expect(html).toContain("Tải lại");
    expect(html).toContain('data-delete="false"');
    expect(html.indexOf("Đợt 2")).toBeLessThan(html.indexOf("Đợt 1"));
    expect(mocks.viewImageMulti).toHaveBeenCalledTimes(2);
  });
});
