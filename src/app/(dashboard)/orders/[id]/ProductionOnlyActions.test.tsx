import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ProductionOnlyActions } from "./ProductionOnlyActions";
import type { ProductionDetail } from "@/modules/orders/productionQueries";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock("../production/ProductionPanel", () => ({ ProductionPanel: () => null }));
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

function render(returnHref: string) {
  return renderToStaticMarkup(
    <ProductionOnlyActions
      orderId={42}
      orderCode="BH00042"
      orderVersion={7}
      detail={detail}
      detailHref="/orders/42"
      returnHref={returnHref}
    />,
  );
}

describe("ProductionOnlyActions return label", () => {
  it("labels the canonical personal-work destination", () => {
    expect(render("/?work=1&group=needs#order-42")).toContain("Công việc của tôi");
  });

  it("keeps the detail label for a normal order return", () => {
    expect(render("/orders/42")).toContain("Về chi tiết");
  });
});
