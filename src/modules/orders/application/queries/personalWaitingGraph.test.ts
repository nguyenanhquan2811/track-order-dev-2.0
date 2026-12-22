import { describe, expect, it } from "vitest";
import type { OrderDelivery, OrderStatus } from "@prisma/client";
import {
  FORWARD_EDGES,
  PERSONAL_FLOW_NODES,
  forwardAncestors,
  matchesPersonalFlowNode,
  type PersonalFlowRow,
} from "./personalWaitingGraph";

const sampleRow = (
  orderStatus: OrderStatus,
  orderDelivery: OrderDelivery = "DELIVERY",
  activeStage: { stage: string; nextTrack: string | null } | null = null,
): PersonalFlowRow => ({
  orderStatus,
  orderDelivery,
  productionCases: activeStage ? [{ ...activeStage, closedAt: null }] : [],
});

describe("personalWaitingGraph", () => {
  it("excludes conditional CREATED -> NO_STOCK and non-forward edges", () => {
    expect(FORWARD_EDGES.CREATED).toEqual(["PREPARING"]);
    expect(FORWARD_EDGES.AWAITING_CUT_ORDER).toEqual(["CUT_ORDER_CUTTING", "CUT_ORDER_PULLING"]);
    expect(FORWARD_EDGES.CUT_ORDER_CUTTING).toEqual(["CUTTING"]);
    expect(FORWARD_EDGES.CUT_ORDER_PULLING).toEqual(["PULLING"]);
    expect(FORWARD_EDGES.CUTTING).toEqual(["STOCK_READY"]);
    expect(FORWARD_EDGES.PULLING).toEqual(["STOCK_READY"]);
    expect(FORWARD_EDGES.STOCK_READY).toEqual(["PREPARING"]);
    expect(FORWARD_EDGES.PREPARING).toEqual(["PREPARED_DELIVERY", "PREPARED_PICKUP"]);
    expect(FORWARD_EDGES.PREPARED_DELIVERY).toEqual(["DELIVERING"]);
    expect(FORWARD_EDGES.PREPARED_PICKUP).toEqual([]);
    expect(FORWARD_EDGES.DELIVERING).toEqual([]);
  });

  it("computes strict forward ancestors matching workflow dependencies", () => {
    expect(forwardAncestors("CREATED")).toEqual([]);
    expect(forwardAncestors("AWAITING_CUT_ORDER")).toEqual([]);
    expect(forwardAncestors("CUT_ORDER_PULLING")).toEqual(["AWAITING_CUT_ORDER"]);
    expect(forwardAncestors("CUT_ORDER_CUTTING")).toEqual(["AWAITING_CUT_ORDER"]);
    expect(forwardAncestors("PULLING")).toEqual(["AWAITING_CUT_ORDER", "CUT_ORDER_PULLING"]);
    expect(forwardAncestors("CUTTING")).toEqual(["AWAITING_CUT_ORDER", "CUT_ORDER_CUTTING"]);
    expect(forwardAncestors("STOCK_READY")).toEqual([
      "AWAITING_CUT_ORDER",
      "CUT_ORDER_CUTTING",
      "CUT_ORDER_PULLING",
      "CUTTING",
      "PULLING",
    ]);
    expect(forwardAncestors("PREPARING")).toEqual([
      "CREATED",
      "AWAITING_CUT_ORDER",
      "CUT_ORDER_CUTTING",
      "CUT_ORDER_PULLING",
      "CUTTING",
      "PULLING",
      "STOCK_READY",
    ]);
    expect(forwardAncestors("PREPARED_DELIVERY")).toEqual([
      "CREATED",
      "AWAITING_CUT_ORDER",
      "CUT_ORDER_CUTTING",
      "CUT_ORDER_PULLING",
      "CUTTING",
      "PULLING",
      "STOCK_READY",
      "PREPARING",
    ]);
    expect(forwardAncestors("DELIVERING")).toEqual([
      "CREATED",
      "AWAITING_CUT_ORDER",
      "CUT_ORDER_CUTTING",
      "CUT_ORDER_PULLING",
      "CUTTING",
      "PULLING",
      "STOCK_READY",
      "PREPARING",
      "PREPARED_DELIVERY",
    ]);
  });

  it("keeps open-order nodes mutually exclusive", () => {
    const samples: PersonalFlowRow[] = [
      sampleRow("CREATED"),
      sampleRow("NO_STOCK"),
      sampleRow("NO_STOCK", "DELIVERY", { stage: "AWAITING_CUT_ORDER", nextTrack: null }),
      sampleRow("CUT_ORDER_CREATED", "DELIVERY", { stage: "CUT_ORDER_CREATED", nextTrack: "CUTTING" }),
      sampleRow("CUT_ORDER_CREATED", "DELIVERY", { stage: "CUT_ORDER_CREATED", nextTrack: "PULLING" }),
      sampleRow("CUTTING", "DELIVERY", { stage: "CUTTING", nextTrack: "CUTTING" }),
      sampleRow("PULLING", "DELIVERY", { stage: "PULLING", nextTrack: "PULLING" }),
      sampleRow("STOCK_READY", "DELIVERY", { stage: "STOCK_READY", nextTrack: "PULLING" }),
      sampleRow("STOCK_READY"),
      sampleRow("PREPARING"),
      sampleRow("PREPARED", "DELIVERY"),
      sampleRow("PREPARED", "SELF_PICKUP"),
      sampleRow("DELIVERING", "DELIVERY"),
    ];

    for (const row of samples) {
      const matched = PERSONAL_FLOW_NODES.filter((node) => matchesPersonalFlowNode(row, node));
      expect(matched).toHaveLength(1);
    }

    expect(PERSONAL_FLOW_NODES.filter((node) => matchesPersonalFlowNode(sampleRow("DELIVERED"), node))).toEqual([]);
    expect(PERSONAL_FLOW_NODES.filter((node) => matchesPersonalFlowNode(sampleRow("CANCELLED"), node))).toEqual([]);
  });
});
