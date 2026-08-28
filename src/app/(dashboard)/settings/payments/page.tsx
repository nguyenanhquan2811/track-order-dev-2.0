import { requirePermissionV2 } from "@/modules/authz";
import { getPaymentSettings } from "@/modules/payments/queries";
import { PERMISSIONS } from "@/permissions/registry";
import { PaymentSettingsClient } from "./PaymentSettingsClient";
import styles from "./page.module.css";

export const metadata = {
  title: "Cấu hình thanh toán | Thuận Phúc Track Order",
};

export default async function PaymentSettingsPage() {
  await requirePermissionV2(PERMISSIONS.PAYMENT.SETTINGS_VIEW);
  const data = await getPaymentSettings();
  return (
    <section className={styles.container}>
      <div>
        <h1 className={styles.title}>Cấu hình thanh toán chuyển khoản</h1>
        <p className={styles.description}>
          Quản lý tài khoản nhận tiền và chính sách xác nhận. Cấu hình môi trường luôn là công tắc an toàn cao nhất.
        </p>
      </div>
      <PaymentSettingsClient initialData={data} />
    </section>
  );
}
