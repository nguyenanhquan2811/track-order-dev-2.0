import { auth } from "@/infrastructure/auth";
import { requirePermission } from "@/permissions/server";
import { PERMISSIONS } from "@/permissions/registry";
import CreateOrderForm from "./CreateOrderForm";
import styles from "./create.module.css";

export default async function CreateOrderPage() {
    const session = await auth();
    // 1. Kiểm tra phân quyền tạo đơn hàng phía Server
    requirePermission(session, PERMISSIONS.ORDER.CREATE);

    return (
        <section className={styles.container}>
            <h2 className={styles.title}>Tạo đơn hàng mới</h2>
            <p className={styles.subtitle}>Nhập thông tin hóa đơn để khởi tạo quy trình và tính toán SLA tự động.</p>

            {/* Render form tạo đơn */}
            <CreateOrderForm />
        </section>
    );
}
