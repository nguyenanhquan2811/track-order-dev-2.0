import Loading from "@/shared/components/Loading";
import { TaskPage } from "./TaskPage";

export default function TasksLoading() {
  return (
    <TaskPage>
      <Loading variant="section" label="Đang tải công việc…" />
    </TaskPage>
  );
}
