import { TaskPage } from "./TaskPage";
import styles from "./page.module.css";

export default function Loading() {
  return <TaskPage>
    <p className={styles.note} role="status">Đang tải công việc…</p>
    <div className={styles.skeletonTabs} aria-hidden="true"><span /><span /><span /></div>
    <div className={styles.skeletonCard} aria-hidden="true" />
  </TaskPage>;
}
