import { describe, it, expect } from "vitest";
import { getAllowedTransitions } from "@/modules/orders/transitions";
import { OrderStatus, OrderDelivery } from "@prisma/client";
import { PERMISSIONS } from "@/permissions/registry";

describe("Order Permissions Patterns", () => {
    it("does not expose self-pickup completion without transition permissions", () => {
        const transitions = getAllowedTransitions(
            OrderStatus.PREPARED,
            OrderDelivery.SELF_PICKUP,
            []
        );

        expect(transitions).not.toContain(OrderStatus.DELIVERED);
    });

    it("maps delivering to delivered only when the actor is authorized", () => {
        const transitions = getAllowedTransitions(
            OrderStatus.PREPARED,
            OrderDelivery.SELF_PICKUP,
            [PERMISSIONS.ORDER.UPDATE_STATUS, PERMISSIONS.ORDER.UPDATE_DELIVERY]
        );

        expect(transitions).toContain(OrderStatus.DELIVERED);
        expect(transitions).not.toContain(OrderStatus.DELIVERING);
    });
});
