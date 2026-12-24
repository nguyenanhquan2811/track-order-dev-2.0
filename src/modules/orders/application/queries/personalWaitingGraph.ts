import type { OrderDelivery, OrderStatus, Prisma } from "@prisma/client";
import type { ProductionStage, ProductionTrack } from "@/lib/authorization/business-actions";
import { getAllowedStatusTransitions } from "@/modules/orders/domain/orderStateMachine";
import { decideProductionTransition } from "@/modules/orders/domain/productionStateMachine";

/**
 * Mutually exclusive open-order workflow nodes used to compute strictly forward
 * "Chờ phối hợp" visibility in personal work ("Công việc của tôi").
 *
 * Intentionally excluded per product rules:
 * - Conditional branch CREATED -> NO_STOCK
 * - Non-forward / optional / risky edges (CANCELLED, DELIVERING -> PREPARED,
 *   re-mark NO_STOCK, SWITCH_TRACK)
 */
export const PERSONAL_FLOW_NODES = [
  "CREATED",
  "AWAITING_CUT_ORDER",
  "CUT_ORDER_CUTTING",
  "CUT_ORDER_PULLING",
  "CUTTING",
  "PULLING",
  "STOCK_READY",
  "PREPARING",
  "PREPARED_DELIVERY",
  "PREPARED_PICKUP",
  "DELIVERING",
] as const;

export type PersonalFlowNode = (typeof PERSONAL_FLOW_NODES)[number];

export type PersonalFlowRow = {
  orderStatus: OrderStatus;
  orderDelivery: OrderDelivery;
  productionCases: ReadonlyArray<{
    stage: string;
    nextTrack: string | null;
    closedAt: Date | null;
  }>;
};

function deriveForwardEdges(node: PersonalFlowNode): PersonalFlowNode[] {
  const edges: PersonalFlowNode[] = [];

  if (node === "CREATED") {
    if (getAllowedStatusTransitions("CREATED", "DELIVERY").includes("PREPARING")) {
      edges.push("PREPARING");
    }
    return edges;
  }

  if (node === "AWAITING_CUT_ORDER") {
    const cutting = decideProductionTransition({
      stage: "AWAITING_CUT_ORDER",
      action: "CREATE_CUT_ORDER",
      nextTrack: "CUTTING",
    });
    if (cutting.ok && cutting.stage === "CUT_ORDER_CREATED") edges.push("CUT_ORDER_CUTTING");

    const pulling = decideProductionTransition({
      stage: "AWAITING_CUT_ORDER",
      action: "CREATE_CUT_ORDER",
      nextTrack: "PULLING",
    });
    if (pulling.ok && pulling.stage === "CUT_ORDER_CREATED") edges.push("CUT_ORDER_PULLING");
    return edges;
  }

  if (node === "CUT_ORDER_CUTTING") {
    const next = decideProductionTransition({
      stage: "CUT_ORDER_CREATED",
      currentTrack: "CUTTING",
      action: "START_CUTTING",
    });
    if (next.ok && next.stage === "CUTTING") edges.push("CUTTING");
    return edges;
  }

  if (node === "CUT_ORDER_PULLING") {
    const next = decideProductionTransition({
      stage: "CUT_ORDER_CREATED",
      currentTrack: "PULLING",
      action: "START_PULLING",
      supplierId: "graph-probe",
    });
    if (next.ok && next.stage === "PULLING") edges.push("PULLING");
    return edges;
  }

  if (node === "CUTTING") {
    const next = decideProductionTransition({
      stage: "CUTTING",
      action: "FINISH_CUTTING",
    });
    if (next.ok && next.stage === "STOCK_READY") edges.push("STOCK_READY");
    return edges;
  }

  if (node === "PULLING") {
    const next = decideProductionTransition({
      stage: "PULLING",
      action: "CONFIRM_WAREHOUSE_RECEIPT",
      hasWarehouseReceiptPhoto: true,
    });
    if (next.ok && next.stage === "STOCK_READY") edges.push("STOCK_READY");
    return edges;
  }

  if (node === "STOCK_READY") {
    if (getAllowedStatusTransitions("STOCK_READY", "DELIVERY").includes("PREPARING")) {
      edges.push("PREPARING");
    }
    return edges;
  }

  if (node === "PREPARING") {
    if (getAllowedStatusTransitions("PREPARING", "DELIVERY").includes("PREPARED")) {
      edges.push("PREPARED_DELIVERY");
    }
    if (getAllowedStatusTransitions("PREPARING", "SELF_PICKUP").includes("PREPARED")) {
      edges.push("PREPARED_PICKUP");
    }
    return edges;
  }

  if (node === "PREPARED_DELIVERY") {
    if (getAllowedStatusTransitions("PREPARED", "DELIVERY").includes("DELIVERING")) {
      edges.push("DELIVERING");
    }
    return edges;
  }

  // PREPARED_PICKUP and DELIVERING only advance to terminal DELIVERED (or non-forward edges).
  return edges;
}

export const FORWARD_EDGES: Readonly<Record<PersonalFlowNode, readonly PersonalFlowNode[]>> = {
  CREATED: deriveForwardEdges("CREATED"),
  AWAITING_CUT_ORDER: deriveForwardEdges("AWAITING_CUT_ORDER"),
  CUT_ORDER_CUTTING: deriveForwardEdges("CUT_ORDER_CUTTING"),
  CUT_ORDER_PULLING: deriveForwardEdges("CUT_ORDER_PULLING"),
  CUTTING: deriveForwardEdges("CUTTING"),
  PULLING: deriveForwardEdges("PULLING"),
  STOCK_READY: deriveForwardEdges("STOCK_READY"),
  PREPARING: deriveForwardEdges("PREPARING"),
  PREPARED_DELIVERY: deriveForwardEdges("PREPARED_DELIVERY"),
  PREPARED_PICKUP: deriveForwardEdges("PREPARED_PICKUP"),
  DELIVERING: deriveForwardEdges("DELIVERING"),
};

const REVERSE_EDGES: Readonly<Record<PersonalFlowNode, readonly PersonalFlowNode[]>> = (() => {
  const reverse: Record<PersonalFlowNode, PersonalFlowNode[]> = {
    CREATED: [],
    AWAITING_CUT_ORDER: [],
    CUT_ORDER_CUTTING: [],
    CUT_ORDER_PULLING: [],
    CUTTING: [],
    PULLING: [],
    STOCK_READY: [],
    PREPARING: [],
    PREPARED_DELIVERY: [],
    PREPARED_PICKUP: [],
    DELIVERING: [],
  };
  for (const from of PERSONAL_FLOW_NODES) {
    for (const to of FORWARD_EDGES[from]) {
      reverse[to].push(from);
    }
  }
  return reverse;
})();

/**
 * Returns every strict forward ancestor of `target` (never includes `target` itself).
 * Order follows `PERSONAL_FLOW_NODES` so callers get deterministic results.
 */
export function forwardAncestors(target: PersonalFlowNode): PersonalFlowNode[] {
  const visited = new Set<PersonalFlowNode>();
  const stack: PersonalFlowNode[] = [...REVERSE_EDGES[target]];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (visited.has(current)) continue;
    visited.add(current);
    for (const prev of REVERSE_EDGES[current]) {
      if (!visited.has(prev)) stack.push(prev);
    }
  }
  return PERSONAL_FLOW_NODES.filter((node) => visited.has(node));
}

const activeStageWhere = (stage: ProductionStage, nextTrack?: ProductionTrack): Prisma.OrderWhereInput => ({
  productionCases: {
    some: {
      closedAt: null,
      cycle: { gt: 0 },
      stage,
      ...(nextTrack ? { nextTrack } : {}),
    },
  },
});

const noActiveCase: Prisma.OrderWhereInput = { productionCases: { none: { closedAt: null } } };

export function personalFlowNodeWhere(node: PersonalFlowNode): Prisma.OrderWhereInput {
  switch (node) {
    case "CREATED":
      return { AND: [noActiveCase, { orderStatus: "CREATED" }] };
    case "AWAITING_CUT_ORDER":
      return { AND: [{ orderStatus: "NO_STOCK" }, { OR: [activeStageWhere("AWAITING_CUT_ORDER"), noActiveCase] }] };
    case "CUT_ORDER_CUTTING":
      return { AND: [{ orderStatus: "CUT_ORDER_CREATED" }, activeStageWhere("CUT_ORDER_CREATED", "CUTTING")] };
    case "CUT_ORDER_PULLING":
      return { AND: [{ orderStatus: "CUT_ORDER_CREATED" }, activeStageWhere("CUT_ORDER_CREATED", "PULLING")] };
    case "CUTTING":
      return { AND: [{ orderStatus: "CUTTING" }, activeStageWhere("CUTTING")] };
    case "PULLING":
      return { AND: [{ orderStatus: "PULLING" }, activeStageWhere("PULLING")] };
    case "STOCK_READY":
      return { AND: [{ orderStatus: "STOCK_READY" }, { OR: [activeStageWhere("STOCK_READY"), noActiveCase] }] };
    case "PREPARING":
      return { AND: [noActiveCase, { orderStatus: "PREPARING" }] };
    case "PREPARED_DELIVERY":
      return { AND: [noActiveCase, { orderStatus: "PREPARED", orderDelivery: "DELIVERY" }] };
    case "PREPARED_PICKUP":
      return { AND: [noActiveCase, { orderStatus: "PREPARED", orderDelivery: "SELF_PICKUP" }] };
    case "DELIVERING":
      return { AND: [noActiveCase, { orderStatus: "DELIVERING", orderDelivery: "DELIVERY" }] };
  }
}

export function matchesPersonalFlowNode(row: PersonalFlowRow, node: PersonalFlowNode): boolean {
  const active = row.productionCases[0];
  const hasActive = Boolean(active && active.closedAt === null);
  switch (node) {
    case "CREATED":
      return !hasActive && row.orderStatus === "CREATED";
    case "AWAITING_CUT_ORDER":
      return row.orderStatus === "NO_STOCK" && (!hasActive || active?.stage === "AWAITING_CUT_ORDER");
    case "CUT_ORDER_CUTTING":
      return row.orderStatus === "CUT_ORDER_CREATED" && hasActive && active?.stage === "CUT_ORDER_CREATED" && active?.nextTrack === "CUTTING";
    case "CUT_ORDER_PULLING":
      return row.orderStatus === "CUT_ORDER_CREATED" && hasActive && active?.stage === "CUT_ORDER_CREATED" && active?.nextTrack === "PULLING";
    case "CUTTING":
      return row.orderStatus === "CUTTING" && hasActive && active?.stage === "CUTTING";
    case "PULLING":
      return row.orderStatus === "PULLING" && hasActive && active?.stage === "PULLING";
    case "STOCK_READY":
      return row.orderStatus === "STOCK_READY" && (!hasActive || active?.stage === "STOCK_READY");
    case "PREPARING":
      return !hasActive && row.orderStatus === "PREPARING";
    case "PREPARED_DELIVERY":
      return !hasActive && row.orderStatus === "PREPARED" && row.orderDelivery === "DELIVERY";
    case "PREPARED_PICKUP":
      return !hasActive && row.orderStatus === "PREPARED" && row.orderDelivery === "SELF_PICKUP";
    case "DELIVERING":
      return !hasActive && row.orderStatus === "DELIVERING" && row.orderDelivery === "DELIVERY";
  }
}
