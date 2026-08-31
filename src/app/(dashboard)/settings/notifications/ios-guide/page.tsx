import Link from "next/link";
import { ArrowLeft, Bell, PlusSquare, Share2, Smartphone } from "lucide-react";
import styles from "./page.module.css";

export const metadata = {
  title: "Hướng dẫn bật thông báo trên iPhone/iPad",
};

const STEPS = [
  {
    icon: Share2,
    title: "Mở menu Chia sẻ",
    description: "Mở ứng dụng bằng Safari, rồi chạm nút Chia sẻ ở thanh công cụ.",
    illustration: "share",
  },
  {
    icon: PlusSquare,
    title: "Thêm vào Màn hình chính",
    description: "Chọn “Thêm vào Màn hình chính”, sau đó xác nhận Thêm.",
    illustration: "home",
  },
  {
    icon: Bell,
    title: "Bật thông báo",
    description: "Mở ứng dụng từ biểu tượng mới, đăng nhập và chọn Bật thông báo.",
    illustration: "notify",
  },
] as const;

function GuideIllustration({ type }: { type: typeof STEPS[number]["illustration"] }) {
  return (
    <div className={styles.phone} aria-hidden="true">
      <div className={styles.phoneBar} />
      <div className={styles.screenTitle}>Track Order</div>
      {type === "share" && (
        <div className={styles.browserBar}>
          <span>thuận-phúc.app</span>
          <Share2 size={22} />
        </div>
      )}
      {type === "home" && (
        <div className={styles.sheet}>
          <div className={styles.sheetHandle} />
          <div className={styles.sheetRow}><PlusSquare size={24} /> Thêm vào Màn hình chính</div>
        </div>
      )}
      {type === "notify" && (
        <div className={styles.notificationCard}>
          <Bell size={24} />
          <div><strong>Thông báo đẩy</strong><span>Bật trên thiết bị này</span></div>
        </div>
      )}
    </div>
  );
}

export default function IosNotificationGuidePage() {
  return (
    <main className={styles.page}>
      <Link className={styles.backLink} href="/settings/notifications" prefetch={false}>
        <ArrowLeft size={18} /> Quay lại cài đặt thông báo
      </Link>

      <header className={styles.header}>
        <p className={styles.eyebrow}>iPhone & iPad</p>
        <h1 className={styles.title}>
          <Smartphone size={24} className={styles.titleIcon} />
          Bật thông báo trong 3 bước
        </h1>
        <p>Dùng Safari trên iOS/iPadOS 16.4 trở lên.</p>
      </header>

      <div className={styles.steps}>
        {STEPS.map((step, index) => {
          const Icon = step.icon;
          return (
            <section className={styles.stepCard} key={step.title}>
              <div className={styles.stepCopy}>
                <span className={styles.stepNumber}>{index + 1}</span>
                <Icon className={styles.stepIcon} size={24} />
                <h2>{step.title}</h2>
                <p>{step.description}</p>
              </div>
              <GuideIllustration type={step.illustration} />
            </section>
          );
        })}
      </div>

      <p className={styles.note}>
        Nếu đã từ chối quyền, hãy mở Cài đặt trên thiết bị và cho phép thông báo cho ứng dụng.
      </p>
    </main>
  );
}
