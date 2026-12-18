import Link from "next/link";
import styles from "./page.module.css";
export default function HelpNotFound() {
  return <main className={styles.page}><div className={styles.empty}><h1>Hướng dẫn không khả dụng</h1><p>Bài viết không tồn tại hoặc không thuộc quyền hiện tại của bạn.</p><Link href="/help">Xem hướng dẫn dành cho bạn</Link></div></main>;
}
