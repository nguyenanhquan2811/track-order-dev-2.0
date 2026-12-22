import { describe, expect, it, vi } from "vitest";
import { OrderStatus } from "@prisma/client";
import type { OrderActionTask, OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import { classifyOrderDetailTasks, nextResponsible, nextWork, taskHref } from "./orderDetailV9";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { OrderDetailTaskMenu } from "./OrderDetailTaskMenu";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

function task(id: OrderActionTaskId, riskLevel: "normal" | "risky" = "normal"): OrderActionTask {
  return { id, label: id, group: "status", riskLevel, blocked: false, blockedReasons: [], requiredPhotoTypes: [] };
}

describe("OD-V9 presentation", () => {
  it("prioritizes preparation and keeps dispatch, vehicle, and missing in secondary when dispatch is allowed", () => {
    const result = classifyOrderDetailTasks(
      [task("dispatch"), task("vehicle"), task("missing"), task("check_stock"), task("prepare"), task("cancel", "risky")],
      { showDispatchAction: true },
    );
    expect(result.primary?.id).toBe("prepare");
    expect(result.secondary.map((item) => item.id)).toEqual(["dispatch", "vehicle", "missing", "cancel"]);
  });
  it("hides dispatch when showDispatchAction is false while keeping vehicle and other tasks", () => {
    const result = classifyOrderDetailTasks(
      [task("dispatch"), task("vehicle"), task("prepare")],
      { preferDispatch: true, showDispatchAction: false },
    );
    expect(result.primary?.id).toBe("prepare");
    expect(result.secondary.map((item) => item.id)).toEqual(["vehicle"]);
    const html = renderToStaticMarkup(
      <OrderDetailTaskMenu orderId={42} returnTo="/orders" tasks={[task("dispatch"), task("vehicle"), task("prepare")]} preferDispatch />,
    );
    expect(html).not.toContain("task=dispatch");
    expect(html).toContain("task=vehicle");
    expect(html).toContain("task=prepare");
  });
  it("does not automatically select risky actions", () => {
    const result = classifyOrderDetailTasks([task("cancel", "risky"), task("delete", "risky")]);
    expect(result.primary).toBeUndefined();
    expect(result.secondary).toHaveLength(2);
  });
  it("keeps check_stock when it is the only available route", () => {
    expect(classifyOrderDetailTasks([task("check_stock")]).secondary.map((item) => item.id)).toEqual(["check_stock"]);
  });
  it("renders real task links preserving returnTo and keeps dispatch and vehicle when dispatch is allowed", () => {
    const html = renderToStaticMarkup(<OrderDetailTaskMenu orderId={42} returnTo="/tasks?q=x#order-42" tasks={[task("prepare"), task("dispatch"), task("vehicle"), task("missing")]} showDispatchAction />);
    expect(html).toContain("task=prepare");
    expect(html).toContain("task=dispatch");
    expect(html).toContain("task=vehicle");
    expect(html).toContain("task=missing");
    expect(html).toContain("returnTo=%2Ftasks%3Fq%3Dx%23order-42");
    expect(taskHref(42, "/orders", "prepare")).toBe("/orders/42?view=actions&task=prepare");
  });
  it("renders a full-width mobile menu when there are only secondary tasks", () => {
    const html = renderToStaticMarkup(<OrderDetailTaskMenu mobile orderId={42} returnTo="/orders" tasks={[task("cancel", "risky"), task("delete", "risky")]} />);
    expect(html).toContain('aria-label="Thao tác đơn hàng">Thao tác đơn hàng</summary>');
    expect(html).toContain("v9MoreOnly");
    expect(html).not.toContain("•••");
    expect(html).toContain("task=cancel");
    expect(html).toContain("task=delete");
  });
  it.each([true, false])("groups only cancel/delete under a closed danger section (mobile=%s)", (mobile) => {
    const html = renderToStaticMarkup(<OrderDetailTaskMenu mobile={mobile} orderId={42} returnTo="/orders"
      tasks={[task("rollback", "risky"), task("cancel", "risky"), task("delete", "risky")]} />);
    expect(html).toMatch(/task=rollback.*<details class="[^"]*v9Danger[^"]*"><summary>Vùng nguy hiểm<\/summary>.*task=cancel.*task=delete/);
    const normal = renderToStaticMarkup(<OrderDetailTaskMenu mobile={mobile} orderId={42} returnTo="/orders" tasks={[task("prepare")]} />);
    expect(normal).not.toContain("Vùng nguy hiểm");
  });
  it("keeps OrdersTable order-code navigation and removes inline claim/unclaim controls", () => {
    const source = readFileSync(new URL("../OrdersTable.tsx", import.meta.url), "utf8");
    expect(source).toContain('href={`/orders/${order.id}?returnTo=${returnToUrl}`}');
    expect(source).not.toMatch(/receipt_order|ReceiptOrder|UnReciptOrder|Nhận giao|Hủy giao/);
  });

  it("renders claim as the toolbar CTA and unclaim only inside a closed danger group", () => {
    const claim = renderToStaticMarkup(<OrderDetailTaskMenu mobile orderId={42} returnTo="/orders?page=2"
      tasks={[]} version={6} actorId={7} canClaimDelivery />);
    expect(claim).toContain("Nhận giao");
    expect(claim).not.toContain("Hủy giao");
    const unclaim = renderToStaticMarkup(<OrderDetailTaskMenu mobile orderId={42} returnTo="/orders?page=2"
      tasks={[]} version={6} actorId={7} canUnclaimDelivery />);
    expect(unclaim).toContain("Vùng nguy hiểm");
    expect(unclaim).toContain("Hủy giao");
    expect(unclaim).not.toMatch(/<details[^>]*open/);
  });

  it.each([true, false])("prioritizes primary transition over claim when both are available (mobile=%s)", (mobile) => {
    const html = renderToStaticMarkup(<OrderDetailTaskMenu mobile={mobile} orderId={42} returnTo="/orders"
      tasks={[task("prepare")]} version={6} actorId={7} canClaimDelivery />);
    expect(html).toContain('class="');
    expect(html).toMatch(/primaryBtn[^>]*>prepare<\/a>/);
    expect(html).toContain("Nhận giao");
    if (mobile) {
      expect(html).toMatch(/<div class="[^"]*v9Menu[^"]*">.*Nhận giao.*<\/div>.*primaryBtn[^>]*>prepare<\/a>/);
    } else {
      expect(html).toMatch(/primaryBtn[^>]*>prepare<\/a>.*Nhận giao/);
    }
  });

  it("prioritizes dispatch over start and claim when preferDispatch and showDispatchAction are enabled", () => {
    const result = classifyOrderDetailTasks([task("dispatch"), task("start"), task("cancel", "risky")], { preferDispatch: true, showDispatchAction: true });
    expect(result.primary?.id).toBe("dispatch");
    expect(result.secondary.map((item) => item.id)).toEqual(["start", "cancel"]);
    const html = renderToStaticMarkup(<OrderDetailTaskMenu orderId={42} returnTo="/orders"
      tasks={[task("dispatch"), task("start")]} version={6} actorId={7} canClaimDelivery preferDispatch showDispatchAction />);
    expect(html).toMatch(/primaryBtn[^>]*>dispatch<\/a>/);
    expect(html).toContain("task=dispatch");
    expect(html).toContain("Nhận giao");
    expect(html).toContain("task=start");
  });

  it.each([true, false])("puts unclaim and order cancellation in one danger group (mobile=%s)", (mobile) => {
    const html = renderToStaticMarkup(<OrderDetailTaskMenu mobile={mobile} orderId={42} returnTo="/orders"
      tasks={[task("prepare"), task("cancel", "risky")]} version={6} actorId={7} canUnclaimDelivery />);
    expect(html.match(/Vùng nguy hiểm/g)).toHaveLength(1);
    expect(html).toMatch(/<summary>Vùng nguy hiểm<\/summary>.*Hủy giao hàng.*task=cancel/);
  });

  it("renders more plus primary, primary alone, or nothing on mobile", () => {
    const menu = (tasks: OrderActionTask[]) => renderToStaticMarkup(<OrderDetailTaskMenu mobile orderId={42} returnTo="/orders" tasks={tasks} />);
    expect(menu([task("prepare"), task("missing")])).toContain('aria-label="Thao tác khác">•••');
    expect(menu([task("prepare")])).not.toContain("<details");
    expect(menu([])).toBe("");
  });
  it("shows creator, driver, missing assignment, and hides terminal responsibility", () => {
    const base = { creator: "Sales", driver: "Driver" };
    expect(nextResponsible({ ...base, status: OrderStatus.NO_STOCK, productionStage: "AWAITING_CUT_ORDER" })).toBe("Sales");
    expect(nextResponsible({ ...base, status: OrderStatus.DELIVERING })).toBe("Driver");
    expect(nextResponsible({ ...base, status: OrderStatus.PREPARED, driver: null })).toBe("Chưa gán");
    expect(nextResponsible({ ...base, status: OrderStatus.DELIVERED })).toBeNull();
    expect(nextResponsible({ ...base, status: OrderStatus.CANCELLED })).toBeNull();
    expect(nextResponsible({ ...base, status: OrderStatus.CREATED })).toBe("Driver");
    expect(nextResponsible({ ...base, status: OrderStatus.PREPARING })).toBe("Driver");
    expect(nextResponsible({ ...base, status: OrderStatus.CREATED, driver: null })).toBe("Điều phối");
    expect(nextResponsible({ ...base, status: OrderStatus.PREPARING, driver: null })).toBe("Điều phối");
    expect(nextResponsible({ ...base, status: OrderStatus.CREATED, driver: "   " })).toBe("Điều phối");
    expect(nextResponsible({ ...base, status: OrderStatus.PREPARED, driver: "   " })).toBe("Chưa gán");
    for (const stage of ["CUT_ORDER_CREATED", "SUPPLIER_ORDERED"]) expect(nextResponsible({ ...base, status: OrderStatus.CUT_ORDER_CREATED, productionStage: stage })).toBe("Thu mua");
    expect(nextResponsible({ ...base, status: OrderStatus.PULLING, productionStage: "PULLING" })).toBe("Kho");
    expect(nextResponsible({ ...base, status: OrderStatus.WAREHOUSE_RECEIVED, productionStage: "WAREHOUSE_RECEIVED" })).toBe("Driver");
    expect(nextResponsible({ ...base, status: OrderStatus.STOCK_READY, productionStage: "STOCK_READY" })).toBe("Driver");
    expect(nextResponsible({ ...base, status: OrderStatus.WAREHOUSE_RECEIVED, productionStage: "WAREHOUSE_RECEIVED", driver: null })).toBe("Điều phối");
    expect(nextResponsible({ ...base, status: OrderStatus.STOCK_READY, productionStage: "STOCK_READY", driver: null })).toBe("Điều phối");
    expect(nextResponsible({ ...base, status: OrderStatus.WAREHOUSE_RECEIVED, productionStage: "WAREHOUSE_RECEIVED", driver: "  Driver  " })).toBe("Driver");
    expect(nextResponsible({ ...base, status: OrderStatus.CREATED, productionStage: "WAREHOUSE_RECEIVED" })).toBe("Driver");
    expect(nextResponsible({ ...base, status: OrderStatus.CREATED, productionStage: "STOCK_READY", driver: null })).toBe("Điều phối");
    expect(nextResponsible({ ...base, status: OrderStatus.NO_STOCK })).toBe("Sales");
    expect(nextWork(OrderStatus.NO_STOCK)).toBe("Lập lệnh cắt");
    expect(nextWork(OrderStatus.PULLING, "PULLING")).toBe("Xác nhận nhập kho");
    expect(nextWork(OrderStatus.WAREHOUSE_RECEIVED)).toBe("Xác nhận đã có hàng");
    expect(nextWork(OrderStatus.STOCK_READY)).toBe("Bắt đầu soạn");
    expect(nextWork(OrderStatus.DELIVERED, "PULLING")).toBeNull();
  });
});
