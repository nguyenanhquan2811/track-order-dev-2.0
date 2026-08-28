import { requirePermissionV2 } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";
import CreateOrderForm from "./CreateOrderForm";
import styles from "./create.module.css";
import { getPaymentCreationReadiness } from "@/modules/payments/queries";

export default async function CreateOrderPage() {
    await requirePermissionV2(PERMISSIONS.ORDER.CREATE);
    const readiness = await getPaymentCreationReadiness();

    return (
        <section className={styles.container}>
            <h2 className={styles.title}>Tạo đơn hàng mới</h2>
            <p className={styles.subtitle}>Nhập thông tin hóa đơn để khởi tạo quy trình và tính toán SLA tự động.</p>

            {/* Render form tạo đơn */}
            <CreateOrderForm
                hasDefaultBankAccount={readiness.hasDefaultBankAccount}
                allowOrderCreationWithoutPaymentAccount={readiness.allowOrderCreationWithoutPaymentAccount}
            />
        </section>
    );
}
