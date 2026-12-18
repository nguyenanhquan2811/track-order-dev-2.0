import { getPaymentReviewQueue } from "@/modules/payments/queries";
import { Receipt } from "lucide-react";
import { PaymentReviewQueueClient } from "./PaymentReviewQueueClient";
import styles from "./page.module.css";

export const metadata = { title: "Đối soát thanh toán | Thuận Phúc Track Order" };

export default async function PaymentReviewPage() {
  const data = await getPaymentReviewQueue({ limit: 100 });
  return (
    <section className={styles.container}>
      <div className={styles.headerCard}>
        <div className={styles.headerTitleGroup}>
          <h1 className={styles.title}>
            <Receipt size={24} className={styles.titleIcon} />
            Đối soát thanh toán
          </h1>
          <p className={styles.description}>Kiểm tra giao dịch bất thường, liên kết giao dịch chưa rõ và theo dõi các khoản chưa đối soát.</p>
        </div>
      </div>
      <PaymentReviewQueueClient data={data} />
    </section>
  );
}

