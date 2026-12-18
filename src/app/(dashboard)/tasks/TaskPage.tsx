import type { ReactNode } from "react";
import { CircleAlert, LockKeyhole } from "lucide-react";
import styles from "./page.module.css";

export function TaskPage({ children, description }: { children: ReactNode; description?: string }) {
  return <main className={styles.page} aria-labelledby="tasks-title">
    <header className={styles.heading}>
      <h1 id="tasks-title" tabIndex={-1}>Công việc của tôi</h1>
      {description && <p>{description}</p>}
    </header>
    {children}
  </main>;
}

export function TaskState({ kind, children }: { kind: "denied" | "error"; children?: ReactNode }) {
  const denied = kind === "denied";
  const Icon = denied ? LockKeyhole : CircleAlert;
  return <div className={`${styles.card} ${styles.blank}`}>
    <div role="alert">
      <Icon size={28} aria-hidden="true" />
      <h2>{denied ? "Bạn không có quyền xem công việc" : "Không thể tải công việc"}</h2>
      <p>{denied ? "Nếu cần truy cập, hãy liên hệ quản trị viên." : "Danh sách chưa tải được. Hãy thử lại."}</p>
    </div>
    {children}
  </div>;
}
