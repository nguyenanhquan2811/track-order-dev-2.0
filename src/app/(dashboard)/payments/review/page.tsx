import { getPaymentReviewQueue } from "@/modules/payments/queries";
import { PaymentReviewQueueClient } from "./PaymentReviewQueueClient";
import styles from "./page.module.css";

export const metadata = { title: "Đối soát thanh toán | Thuận Phúc Track Order" };

export default async function PaymentReviewPage() {
  const data = await getPaymentReviewQueue({ limit: 100 });
  return (
    <section className={styles.container}>
      <header className={styles.header}>
        <h1>Đối soát thanh toán</h1>
        <p>Kiểm tra giao dịch bất thường, liên kết giao dịch chưa rõ và theo dõi các khoản chưa đối soát.</p>
      </header>
      <PaymentReviewQueueClient data={data} />
    </section>
  );
}

