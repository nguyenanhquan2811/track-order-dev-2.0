import { describe, it, expect } from "vitest";
import { getAllowedTransitions } from "@/modules/orders/transitions";
import { OrderStatus, OrderDelivery } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";

describe("Order Transitions", () => {
    it("documents all allowed transitions for CREATED status", () => {
        const transitions = getAllowedTransitions(
            OrderStatus.CREATED,
            OrderDelivery.DELIVERY,
            [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.DELETE]
        );
        expect(transitions).toContain(OrderStatus.PREPARING);
        expect(transitions).toContain(OrderStatus.NO_STOCK);
        expect(transitions).toContain(OrderStatus.CANCELLED);
    });

    it("documents allowed transitions for NO_STOCK status", () => {
        const transitions = getAllowedTransitions(
            OrderStatus.NO_STOCK,
            OrderDelivery.DELIVERY,
            [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_INFOR, PERMISSIONS.ORDER.DELETE]
        );
        expect(transitions).toContain(OrderStatus.PREPARING);
        expect(transitions).toContain(OrderStatus.CANCELLED);
    });

    it("does not bypass permissions for SELF_PICKUP orders", () => {
        expect(getAllowedTransitions(OrderStatus.PREPARED, OrderDelivery.SELF_PICKUP, [])).toEqual([]);

        expect(getAllowedTransitions(
            OrderStatus.PREPARED,
            OrderDelivery.SELF_PICKUP,
            [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY]
        )).toEqual([OrderStatus.DELIVERED, OrderStatus.NO_STOCK]);
    });
});
