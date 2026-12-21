import Link from "next/link";
import type { ReactNode } from "react";
import {
  AppWindow,
  ArrowLeft,
  Bell,
  CheckCircle2,
  Download,
  Monitor,
  MoreVertical,
  Share2,
  Smartphone,
} from "lucide-react";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import styles from "./page.module.css";

export const metadata = {
  title: "Cài Track Order trên thiết bị | Thuận Phúc Track Order",
  description: "Hướng dẫn cài Track Order từ trình duyệt trên iPhone, Android và máy tính.",
};

const INSTALL_CHECKS = [
  "Biểu tượng Track Order đã xuất hiện trên Màn hình chính, Desktop hoặc Dock.",
  "Mở biểu tượng đó và đăng nhập lại bằng tài khoản của bạn.",
  "Nếu muốn nhận thông báo, mở Cài đặt thông báo trong app và bật thông báo cho thiết bị này.",
] as const;

function Step({ number, children }: { number: number; children: ReactNode }) {
  return <li className={styles.step}><span className={styles.stepNumber} aria-hidden="true">{number}</span><div>{children}</div></li>;
}

function BrowserPill({ children }: { children: ReactNode }) {
  return <span className={styles.browserPill}>{children}</span>;
}

export default async function InstallGuidePage() {
  await requireBusinessActionV1(BUSINESS_ACTIONS.NOTIFICATION.PREFERENCES_VIEW, undefined);

  return (
    <main className={styles.page}>
      <ReturnLink className={styles.backLink} href="/settings/notifications" prefetch={false}>
        <ArrowLeft size={18} aria-hidden="true" /> Quay lại cài đặt thông báo
      </ReturnLink>

      <header className={styles.header}>
        <span className={styles.eyebrow}><AppWindow size={17} aria-hidden="true" /> CÀI TỪ TRÌNH DUYỆT</span>
        <h1>Cài Track Order trên thiết bị</h1>
        <p>Chọn đúng hướng dẫn cho thiết bị đang dùng. Sau khi cài, app mở từ biểu tượng riêng để vào nhanh hơn.</p>
        <nav className={styles.jumpLinks} aria-label="Chọn thiết bị">
          <a href="#iphone-ipad"><Smartphone size={16} aria-hidden="true" /> iPhone/iPad</a>
          <a href="#android"><Smartphone size={16} aria-hidden="true" /> Android</a>
          <a href="#desktop"><Monitor size={16} aria-hidden="true" /> Máy tính</a>
        </nav>
      </header>

      <section id="iphone-ipad" className={styles.guideSection} aria-labelledby="iphone-ipad-title">
        <div className={styles.sectionHeading}>
          <span className={styles.deviceIcon}><Smartphone size={25} aria-hidden="true" /></span>
          <div><p>IPHONE & IPAD</p><h2 id="iphone-ipad-title">Cài bằng Safari</h2></div>
        </div>
        <div className={styles.guideGrid}>
          <ol className={styles.steps}>
            <Step number={1}>Mở Track Order bằng <strong>Safari</strong>. Nếu đang mở từ ứng dụng chat, chọn mở liên kết bằng Safari trước.</Step>
            <Step number={2}><strong>Chạm nút Chia sẻ</strong> <Share2 size={16} aria-label="biểu tượng Chia sẻ" /> trên thanh công cụ. Một số bố cục Safari cần chạm nút Thêm rồi mới chọn Chia sẻ.</Step>
            <Step number={3}>Cuộn danh sách rồi chọn <strong>Thêm vào Màn hình chính</strong>. Nếu chưa thấy, kéo xuống cuối danh sách, chọn <strong>Sửa tác vụ</strong> và thêm mục này.</Step>
            <Step number={4}>Nếu có lựa chọn <strong>Mở dưới dạng ứng dụng</strong>, bật lựa chọn đó; sau đó chạm <strong>Thêm</strong>.</Step>
            <Step number={5}>Mở <strong>Track Order</strong> từ biểu tượng mới trên Màn hình chính. Sau khi đăng nhập, bạn có thể bật thông báo trong Cài đặt thông báo.</Step>
          </ol>
          <aside className={styles.platformNote}>
            <Share2 size={20} aria-hidden="true" />
            <div><strong>Để nhận thông báo trên iPhone/iPad</strong><p>Hãy mở app từ biểu tượng Màn hình chính rồi mới chọn <strong>Bật thông báo</strong>. Mở trực tiếp trong Safari sẽ không đủ điều kiện.</p></div>
          </aside>
        </div>
      </section>

      <section id="android" className={styles.guideSection} aria-labelledby="android-title">
        <div className={styles.sectionHeading}>
          <span className={styles.deviceIcon}><Smartphone size={25} aria-hidden="true" /></span>
          <div><p>ANDROID</p><h2 id="android-title">Cài bằng Chrome</h2></div>
        </div>
        <div className={styles.guideGrid}>
          <ol className={styles.steps}>
            <Step number={1}>Mở Track Order bằng <strong>Google Chrome</strong>.</Step>
            <Step number={2}>Chạm menu <strong>⋮</strong> ở góc trên bên phải.</Step>
            <Step number={3}>Chọn <strong>Cài đặt ứng dụng</strong> hoặc <strong>Thêm vào Màn hình chính</strong>. Tên mục thay đổi theo phiên bản Chrome và thiết bị.</Step>
            <Step number={4}>Xác nhận <strong>Cài đặt</strong> hoặc <strong>Thêm</strong>, rồi chờ biểu tượng Track Order xuất hiện trên Màn hình chính.</Step>
            <Step number={5}>Mở app từ biểu tượng mới, đăng nhập và vào Cài đặt thông báo nếu muốn nhận thông báo đẩy.</Step>
          </ol>
          <aside className={styles.platformNote}>
            <MoreVertical size={20} aria-hidden="true" />
            <div><strong>Không thấy mục cài đặt?</strong><p>Tải lại trang trong Chrome, kiểm tra kết nối rồi thử lại. Nếu vẫn không có, dùng phiên bản Chrome mới hơn hoặc gửi ảnh màn hình cho người quản trị.</p></div>
          </aside>
        </div>
      </section>

      <section id="desktop" className={styles.guideSection} aria-labelledby="desktop-title">
        <div className={styles.sectionHeading}>
          <span className={styles.deviceIcon}><Monitor size={25} aria-hidden="true" /></span>
          <div><p>WINDOWS & MAC</p><h2 id="desktop-title">Cài từ trình duyệt máy tính</h2></div>
        </div>
        <div className={styles.desktopGrid}>
          <article className={styles.browserCard}>
            <BrowserPill>Google Chrome</BrowserPill><h3>Cài bằng Chrome</h3>
            <ol className={styles.compactSteps}>
              <li>Tìm biểu tượng <strong>Cài đặt</strong> <Download size={15} aria-label="biểu tượng Cài đặt" /> ở bên phải thanh địa chỉ và chọn biểu tượng đó.</li>
              <li>Nếu không có biểu tượng, mở menu <strong>⋮</strong> và tìm mục <strong>Cài đặt Track Order</strong> hoặc <strong>Install Track Order</strong>.</li>
              <li>Xác nhận <strong>Cài đặt</strong>. App sẽ có cửa sổ và biểu tượng riêng.</li>
            </ol>
          </article>
          <article className={styles.browserCard}>
            <BrowserPill>Microsoft Edge</BrowserPill><h3>Cài bằng Edge</h3>
            <ol className={styles.compactSteps}>
              <li>Mở menu <strong>⋯</strong> ở góc trên bên phải.</li>
              <li>Chọn <strong>Công cụ khác</strong> → <strong>Ứng dụng</strong> → <strong>Cài đặt trang web này dưới dạng ứng dụng</strong>.</li>
              <li>Kiểm tra tên app rồi chọn <strong>Cài đặt</strong>.</li>
            </ol>
          </article>
          <article className={styles.browserCard}>
            <BrowserPill>Safari trên Mac</BrowserPill><h3>Thêm vào Dock</h3>
            <ol className={styles.compactSteps}>
              <li>Dùng Safari trên macOS Sonoma 14 trở lên để mở Track Order.</li>
              <li>Chọn <strong>Tệp</strong> → <strong>Thêm vào Dock</strong>; bạn cũng có thể dùng nút Chia sẻ rồi chọn <strong>Thêm vào Dock</strong>.</li>
              <li>Đặt tên nếu cần, chọn <strong>Thêm</strong>, sau đó mở app từ Dock hoặc Applications.</li>
            </ol>
          </article>
        </div>
        <aside className={styles.platformNote}>
          <Monitor size={20} aria-hidden="true" />
          <div><strong>Trình duyệt khác</strong><p>Nếu không có mục cài app, bạn vẫn dùng Track Order bình thường trên web. Để có cửa sổ và biểu tượng riêng, dùng Chrome, Edge hoặc Safari trên macOS Sonoma 14 trở lên.</p></div>
        </aside>
      </section>

      <section className={styles.checkSection} aria-labelledby="check-title">
        <div><span className={styles.deviceIcon}><CheckCircle2 size={24} aria-hidden="true" /></span><h2 id="check-title">Kiểm tra sau khi cài</h2></div>
        <ul>{INSTALL_CHECKS.map((check) => <li key={check}><CheckCircle2 size={18} aria-hidden="true" />{check}</li>)}</ul>
        <Link className={styles.notificationLink} href="/settings/notifications" prefetch={false}><Bell size={18} aria-hidden="true" /> Mở Cài đặt thông báo</Link>
      </section>
    </main>
  );
}
