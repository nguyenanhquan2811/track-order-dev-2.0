import { requireBusinessActionV1 } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import CreateOrderForm from "./CreateOrderForm";
import styles from "./create.module.css";
import { getPaymentCreationReadiness } from "@/modules/payments/queries";

export default async function CreateOrderPage() {
    const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.ORDER.CREATE_PAGE_VIEW, undefined);
    const canCreateCutOrder = authorizeBusinessAction(
        actor,
        BUSINESS_ACTIONS.PRODUCTION.CREATE_CUT_ORDER,
        {
            kind: "record",
            record: {
                orderId: 1,
                createdById: actor.id,
                deliveryPersonId: null,
                orderStatus: "NO_STOCK",
                activeCase: null,
            },
        },
    ).allowed;
    const readiness = await getPaymentCreationReadiness();

    return (
        <section className={styles.container}>
            <h2 className={styles.title}>Tạo đơn hàng mới</h2>
            <p className={styles.subtitle}>Nhập thông tin hóa đơn để khởi tạo quy trình và tính toán SLA tự động.</p>

            {/* Render form tạo đơn */}
            <CreateOrderForm
                hasDefaultBankAccount={readiness.hasDefaultBankAccount}
                allowOrderCreationWithoutPaymentAccount={readiness.allowOrderCreationWithoutPaymentAccount}
                canCreateCutOrder={canCreateCutOrder}
            />
        </section>
    );
}
