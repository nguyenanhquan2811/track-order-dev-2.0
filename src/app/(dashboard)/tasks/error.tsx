"use client";

import { TaskPage, TaskState } from "./TaskPage";
import styles from "./page.module.css";

export default function TasksError() {
  return <TaskPage>
    <TaskState kind="error">
      <button type="button" className={styles.control} onClick={() => window.location.reload()}>Thử lại</button>
    </TaskState>
  </TaskPage>;
}
