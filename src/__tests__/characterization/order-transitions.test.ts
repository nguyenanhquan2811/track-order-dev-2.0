import { describe, it, expect } from "vitest";
import { getAllowedTransitions } from "@/modules/orders/transitions";
import { OrderStatus, OrderDelivery } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";

describe("Order Transitions", () => {
    it("documents all allowed transitions for CREATED status", () => {
        const transitions = getAllowedTransitions(
            OrderStatus.CREATED,
            OrderDelivery.DELIVERY,
            [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_INFOR]
        );
        expect(transitions).toContain(OrderStatus.PREPARING);
        expect(transitions).toContain(OrderStatus.NO_STOCK);
        expect(transitions).not.toContain(OrderStatus.CANCELLED);
    });

    it("blocks direct legacy transition out of NO_STOCK while allowing STOCK_READY -> PREPARING", () => {
        const noStockTransitions = getAllowedTransitions(
            OrderStatus.NO_STOCK,
            OrderDelivery.DELIVERY,
            [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_INFOR]
        );
        expect(noStockTransitions).toEqual([]);

        const stockReadyTransitions = getAllowedTransitions(
            OrderStatus.STOCK_READY,
            OrderDelivery.DELIVERY,
            [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_INFOR]
        );
        expect(stockReadyTransitions).toContain(OrderStatus.PREPARING);
        expect(stockReadyTransitions).not.toContain(OrderStatus.CANCELLED);
    });

    it("does not bypass permissions for SELF_PICKUP orders", () => {
        expect(getAllowedTransitions(OrderStatus.PREPARED, OrderDelivery.SELF_PICKUP, [])).toEqual([]);

        expect(getAllowedTransitions(
            OrderStatus.PREPARED,
            OrderDelivery.SELF_PICKUP,
            [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY]
        )).toEqual([OrderStatus.DELIVERED, OrderStatus.NO_STOCK]);
    });

    it("uses a distinct grant for cancellation, without enabling other transitions", () => {
        expect(getAllowedTransitions(OrderStatus.DELIVERING, OrderDelivery.DELIVERY, [PERMISSIONS.ORDER.CANCEL]))
            .toEqual([OrderStatus.CANCELLED]);
        expect(getAllowedTransitions(OrderStatus.DELIVERED, OrderDelivery.DELIVERY, [PERMISSIONS.ORDER.CANCEL]))
            .toEqual([]);
    });
});
