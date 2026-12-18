import { requireBusinessActionV1 } from "@/modules/authz";
import { CreditCard } from "lucide-react";
import { getPaymentSettings } from "@/modules/payments/queries";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { PaymentSettingsClient } from "./PaymentSettingsClient";
import styles from "./page.module.css";

export const metadata = {
  title: "Cấu hình thanh toán | Thuận Phúc Track Order",
};

export default async function PaymentSettingsPage() {
  const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.PAYMENT.SETTINGS_VIEW, undefined);
  const canUpdate = authorizeBusinessAction(actor, BUSINESS_ACTIONS.PAYMENT.SETTINGS_UPDATE, undefined).allowed;
  const data = await getPaymentSettings();
  return (
    <section className={styles.container}>
      <div className={styles.headerCard}>
        <div className={styles.headerTitleGroup}>
          <h1 className={styles.title}>
            <CreditCard size={24} className={styles.titleIcon} />
            Cấu hình thanh toán chuyển khoản
          </h1>
          <p className={styles.description}>
            Quản lý tài khoản nhận tiền và chính sách xác nhận.
          </p>
        </div>
      </div>
      <PaymentSettingsClient initialData={data} canUpdate={canUpdate} />
    </section>
  );
}
