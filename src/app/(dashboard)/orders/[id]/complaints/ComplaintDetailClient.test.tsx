import { renderToStaticMarkup } from "react-dom/server";
import {
  OrderComplaintLogAction,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderComplaintIssueType,
  OrderDelivery,
  OrderStatus,
  OrderType,
} from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { ComplaintDetailClient } from "./ComplaintDetailClient";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/modules/complaints/actions", () => ({
  acceptComplaint: vi.fn(),
  cancelComplaint: vi.fn(),
  decideComplaint: vi.fn(),
  deleteComplaintPhoto: vi.fn(),
  resolveComplaint: vi.fn(),
  returnComplaintToReview: vi.fn(),
  updateComplaint: vi.fn(),
}));
vi.mock("@/modules/complaints/client/uploadComplaintPhotos", () => ({
  uploadComplaintPhotosDirect: vi.fn(),
}));
vi.mock("@/shared/components/order/OrderPhotos", () => ({
  ViewImageMulti: () => <div>PhotosView</div>,
  OrderPhotoPicker: ({ children }: { children?: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/shared/hooks/useRealtimeRefresh", () => ({
  useRealtimeRefresh: () => ({ isPending: false }),
}));

describe("ComplaintDetailClient V9 UX", () => {
  it("renders concise KN + BH header, flow summary, history drawer trigger, and omits the 5-step status list", () => {
    const html = renderToStaticMarkup(
      <ComplaintDetailClient
        returnTo="/orders/42"
        capabilities={{
          canUpdateContent: true,
          canReview: true,
          canClose: false,
          canCancel: true,
          cancelBlockedReason: null,
        }}
        complaint={{
          id: 7,
          orderId: 42,
          sequence: 1,
          code: "KN1",
          status: OrderComplaintStatus.PROCESSING,
          verdict: OrderComplaintVerdict.VALID,
          issueType: OrderComplaintIssueType.QUANTITY,
          resolution: OrderComplaintResolution.COMPENSATE,
          note: "Giao thiếu 2 cuộn C150",
          resolutionNote: "Kho xác nhận bù 2 cuộn",
          cancellationReason: null,
          cancelledAt: null,
          resolvedAt: null,
          closedAt: null,
          version: 3,
          createdAt: new Date("2026-12-25T02:00:00.000Z"),
          updatedAt: new Date("2026-12-25T03:00:00.000Z"),
          createdBy: { id: 3, name: "Sales Demo" },
          cancelledBy: null,
          rootOrder: {
            id: 42,
            orderCode: "BH12345",
            customerName: "Công ty Minh Phát",
            orderType: OrderType.NORMAL4,
            orderDelivery: OrderDelivery.DELIVERY,
            orderStatus: OrderStatus.DELIVERED,
            deliveryAddress: "12 Nguyễn Văn Linh",
            deliveredAt: new Date("2026-12-24T09:00:00.000Z"),
            createdById: 3,
            createdByName: "Sales Demo",
            deliveryPersonName: "Delivery 1",
            epod: null,
          },
          replacementOrder: {
            id: 99,
            orderCode: "BH12345-KN1",
            orderStatus: OrderStatus.PREPARED,
            deliveryPersonName: null,
            slaDeadline: new Date("2026-12-25T08:00:00.000Z"),
          },
          photos: [],
          rootDeliveryPhotos: [],
          logs: [
            {
              id: 1,
              action: OrderComplaintLogAction.CREATED,
              fromStatus: null,
              toStatus: OrderComplaintStatus.CREATED,
              fromResolution: null,
              toResolution: null,
              note: "Giao thiếu 2 cuộn C150",
              createdAt: new Date("2026-12-25T02:00:00.000Z"),
              actorName: "Sales Demo",
              actorRoleName: "Sales",
            },
          ],
        }}
      />,
    );

    // Header has KN1, BH12345, status pill, and processing flow
    expect(html).toContain("<h1>KN1</h1>");
    expect(html).toContain(">BH12345</a>");
    expect(html).toContain("Đang xử lý");
    expect(html).toContain("Luồng xử lý:");
    expect(html).toContain("Khiếu nại đúng · Số lượng · Bù hàng");

    // History drawer button like orders/id, NO inline 5-step progress list
    expect(html).toContain("<span>Lịch sử</span>");
    expect(html).not.toContain("Tiến trình khiếu nại");

    // Linked child order & V9 action menu
    expect(html).toContain("BH12345-KN1");
    expect(html).toContain("Thao tác khiếu nại");
    expect(html).toContain("Cập nhật nội dung &amp; ảnh");
    expect(html).toContain("Vùng nguy hiểm");
  });
});
