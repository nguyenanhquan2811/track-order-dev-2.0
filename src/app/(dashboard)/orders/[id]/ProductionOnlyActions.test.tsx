import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ProductionOnlyActions } from "./ProductionOnlyActions";
import type { ProductionDetail } from "@/modules/orders/productionQueries";

const { router, panel } = vi.hoisted(() => ({
  router: { push: vi.fn(), refresh: vi.fn(), replace: vi.fn() },
  panel: vi.fn<(props: { onCompleted: (message: string) => void }) => null>(() => null),
}));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("../production/ProductionPanel", () => ({ ProductionPanel: panel }));
vi.mock("../production/ProductionFeedback", () => ({ rememberHandoff: vi.fn() }));
vi.mock("@/shared/hooks/useDirtyGuard", () => ({ useDirtyGuard: () => ({ markDirty: vi.fn(), markClean: vi.fn() }) }));
vi.mock("@/shared/components/ConfirmDialog", () => ({ ConfirmDialog: () => null }));

const detail = {
  orderId: 42,
  orderCode: "BH00042",
  orderVersion: 7,
  case: null,
  stage: "CUT_ORDER_CREATED",
  allowedActions: [],
  cutOrderText: null,
  requestedSlaText: null,
  salesOrder: null,
  supplier: null,
} as unknown as Omit<ProductionDetail, "history">;

function render(returnHref: string, detailHref = "/orders/42", onCompleted?: () => void) {
  return renderToStaticMarkup(
    <ProductionOnlyActions
      orderId={42}
      orderCode="BH00042"
      orderVersion={7}
      detail={detail}
      detailHref={detailHref}
      returnHref={returnHref}
      onCompleted={onCompleted}
    />,
  );
}

describe("ProductionOnlyActions navigation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("labels the canonical personal-work destination", () => {
    expect(render("/?work=1&group=needs#order-42")).toContain("Công việc của tôi");
  });

  it("keeps the detail label for a normal order return", () => {
    expect(render("/orders/42")).toContain("Về chi tiết");
  });

  it("closes and refreshes the same order after success, not the work list", () => {
    const returnHref = "/?work=1&group=needs#order-42";
    const detailHref = `/orders/42?${new URLSearchParams({ returnTo: returnHref })}`;
    const close = vi.fn();
    render(returnHref, detailHref, close);

    panel.mock.lastCall?.[0].onCompleted("Đã xác nhận đặt nhà cung cấp");

    expect(close).toHaveBeenCalledOnce();
    expect(router.replace).toHaveBeenCalledExactlyOnceWith(detailHref);
    expect(router.refresh).toHaveBeenCalledOnce();
    expect(router.push).not.toHaveBeenCalled();
  });
});
