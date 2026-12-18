import Form from "next/form";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCheck, CircleAlert, Clock3, Inbox, ListChecks, Search, UserRound, UsersRound } from "lucide-react";
import { AuthorizationError } from "@/modules/authz";
import { getMyWork, type DashboardEffect, type DashboardWorkGroup, type DashboardWorkItem, type DashboardWorkStage } from "@/modules/orders/queries";
import { GROUP_LABELS, SLA_LABELS, STAGE_LABELS, type DashboardSearchParams } from "../dashboardLocation";
import { taskHref, taskLocation, taskOrderHref } from "../taskLocation";
import { TaskReturnFocus } from "./TaskReturnFocus";
import { TaskPage, TaskState } from "./TaskPage";
import styles from "./page.module.css";

const groups = [
  { key: "needs", Icon: ListChecks, tone: styles.needs },
  { key: "waiting", Icon: UsersRound, tone: styles.waiting },
  { key: "done", Icon: CheckCheck, tone: styles.done },
] as const;

const notes: Record<DashboardWorkGroup, string> = {
  needs: "Việc bộ phận có thể xuất hiện cho nhiều người cùng quyền. Mở đơn để xem và thao tác.",
  waiting: "Các đơn này có liên quan đến bạn, nhưng hiện đang chờ bên khác xử lý.",
  done: "Đếm lượt xử lý của bạn, không phải số đơn. Một đơn có thể có nhiều lượt. Thời điểm theo giờ Việt Nam.",
};

const departments: Record<DashboardWorkStage, string | null> = {
  CREATED: "Điều phối", PREPARING: "Điều phối", AWAITING_CUT_ORDER: "Sales", CUT_ORDER_CREATED: "Thu mua", SUPPLIER_ORDERED: "Thu mua",
  PULLING: "Kho", WAREHOUSE_RECEIVED: "Điều phối", CUTTING: "Điều phối", CUT: "Điều phối", DISPATCH: "Điều phối",
  START: "Giao nhận", FINISH: "Giao nhận", PICKUP: "Giao nhận", COORDINATION: null,
};
const personalStages = new Set<DashboardWorkStage>(["AWAITING_CUT_ORDER", "START", "FINISH", "PICKUP"]);
const effects: Record<DashboardEffect, string> = {
  PREPARE: "Đã bắt đầu soạn hàng", PREPARED: "Đã soạn hàng xong",
  MARK_NO_STOCK: "Đã ghi nhận thiếu hàng", CREATE_CUT_ORDER: "Đã lập lệnh cắt",
  CONFIRM_SUPPLIER_ORDER: "Đã đặt nhà cung cấp", START_PULLING: "Đã bắt đầu kéo hàng",
  CONFIRM_WAREHOUSE_RECEIPT: "Đã xác nhận nhập kho", START_CUTTING: "Đã bắt đầu cắt",
  FINISH_CUTTING: "Đã xác nhận cắt xong", ASSIGNMENT: "Đã đổi người phụ trách",
  START: "Đã bắt đầu giao hàng", FINISH: "Đã hoàn tất giao hàng", PICKUP: "Đã bàn giao cho khách tự lấy",
};
const vietnamTime = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });

function TaskRow({ item, group, href }: { item: DashboardWorkItem; group: DashboardWorkGroup; href: string }) {
  const stage = item.stage;
  const department = stage && departments[stage];
  const personal = stage !== null && personalStages.has(stage);
  const ResponsibilityIcon = group === "done" ? CheckCheck : group === "needs" && personal ? UserRound : UsersRound;
  const responsibility = group === "done" ? "Đã ghi nhận" : group === "waiting"
    ? (department ? `Đang chờ ${department}` : "Đang chờ phối hợp")
    : stage ? (personal ? "Việc cá nhân" : "Việc bộ phận") : "—";
  const SlaIcon = item.sla === "overdue" ? CircleAlert : Clock3;
  const tone = item.sla === "overdue" ? styles.overdue : item.sla === "due-soon" ? styles.dueSoon : styles.neutral;

  return <li>
    <Link id={item.key} data-task-row="" href={href} prefetch={false} className={styles.row}>
      <strong className={styles.code}>{item.orderCode}</strong>
      <span className={styles.workLabel}>{group === "done" ? (item.effect ? effects[item.effect] : "Lượt xử lý") : (stage ? STAGE_LABELS[stage] : "Công việc của đơn")}</span>
      <span className={styles.responsibility}><ResponsibilityIcon size={16} aria-hidden="true" />{responsibility}</span>
      {group === "done" ? (item.performedAt
        ? <time className={`${styles.badge} ${styles.done}`} dateTime={item.performedAt}><Clock3 size={14} aria-hidden="true" />{vietnamTime.format(new Date(item.performedAt))}</time>
        : <span className={`${styles.badge} ${styles.neutral}`}>Không rõ thời điểm</span>)
        : <span className={`${styles.badge} ${tone}`}><SlaIcon size={14} aria-hidden="true" />{SLA_LABELS[item.sla]}</span>}
      <span className={styles.open}>Mở đơn <ArrowRight size={16} aria-hidden="true" /></span>
    </Link>
  </li>;
}

export default async function TasksPage({ searchParams }: { searchParams: Promise<DashboardSearchParams> }) {
  const params = await searchParams;
  const work = taskLocation(params);
  const { group = "needs", q, stage, sla } = work;
  const result = await getMyWork(work).then(data => ({ data }), (error: unknown) => ({ error }));
  if ("error" in result) {
    const denied = result.error instanceof AuthorizationError;
    return <TaskPage>
      <TaskState kind={denied ? "denied" : "error"}>
        {denied ? null : <a className={styles.control} href={taskHref(work)}>Thử lại</a>}
      </TaskState>
      <TaskReturnFocus workHref={taskHref(work)} />
    </TaskPage>;
  }

  const data = result.data;
  const firstPage = { ...work, cursor: undefined };
  const cursorReset = data.cursorReset || (params.cursor !== undefined && work.cursor === undefined);
  const currentPage = cursorReset ? firstPage : work;
  const filtered = Boolean(q || stage || sla);
  const stages = (Object.keys(STAGE_LABELS) as DashboardWorkStage[])
    .filter(key => key === stage || Object.hasOwn(data.stageCounts, key));

  return <TaskPage description="Xem đơn nào cần bạn, công việc đang chờ và các lượt đã xử lý hôm nay.">
    <nav className={styles.tabs} aria-label="Nhóm công việc">
      {groups.map(({ key, Icon, tone }) => (
        <Link key={key} className={styles.tab} href={taskHref(key === group ? firstPage : { group: key, q })}
          aria-current={key === group ? "page" : undefined} prefetch={false}>
          <span className={`${styles.tile} ${tone}`}><Icon size={22} aria-hidden="true" /></span>
          <span><strong>{data.counts[key]}</strong>{GROUP_LABELS[key]}</span>
        </Link>
      ))}
    </nav>
    <section className={styles.card} aria-label={GROUP_LABELS[group]}>
      <Form key={taskHref(firstPage)} action={taskHref({})} prefetch={false} className={styles.tools} role="search" aria-label="Tìm và lọc công việc">
        {group !== "needs" && <input type="hidden" name="group" value={group} />}
        <label className={styles.search}>
          <Search aria-hidden="true" size={18} />
          <input id="tasks-search" name="q" type="search" aria-label="Tìm mã đơn" maxLength={64} defaultValue={q} placeholder="Tìm mã đơn…" />
        </label>
        {group !== "done" && <>
          <select name="stage" aria-label="Công đoạn" defaultValue={stage ?? ""}>
            <option value="">Tất cả công đoạn</option>
            {stages.map(key => <option key={key} value={key}>{STAGE_LABELS[key]}</option>)}
          </select>
          <select name="sla" aria-label="Mức hạn" defaultValue={sla ?? ""}>
            <option value="">Tất cả mức hạn</option>
            {Object.entries(SLA_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </>}
        <button className={`${styles.control} ${styles.submit}`} type="submit">Áp dụng</button>
      </Form>
      {cursorReset && <p className={styles.notice} role="status"><CircleAlert size={18} aria-hidden="true" />
        Vị trí trang không còn hợp lệ. Đang hiển thị trang đầu với bộ lọc hiện tại.
      </p>}
      {data.items.length > 0 ? <>
        <div className={styles.columns} aria-hidden="true">
          <span>Mã đơn</span><span>{group === "done" ? "Thao tác đã thực hiện" : "Công việc"}</span>
          <span>{group === "done" ? "Kết quả" : group === "waiting" ? "Đang chờ" : "Trách nhiệm"}</span>
          <span>{group === "done" ? "Thời điểm" : "Mức hạn"}</span>
        </div>
        <ul className={styles.list} role="list">
          {data.items.map(item => <TaskRow key={item.key} item={item} group={group} href={taskOrderHref(item, currentPage)} />)}
        </ul>
      </> : <div className={styles.blank}>
        <Inbox size={30} aria-hidden="true" />
        <h2>{filtered ? "Không tìm thấy kết quả phù hợp" : currentPage.cursor ? "Không có kết quả trên trang này" : "Chưa có việc trong nhóm này"}</h2>
        <p>{filtered ? "Thử mã đơn khác hoặc xóa bộ lọc." : currentPage.cursor ? "Về trang đầu để xem kết quả mới nhất." : "Bạn có thể xem các nhóm công việc khác."}</p>
        {filtered && <Link className={styles.control} href={taskHref({ group })} prefetch={false}>Xóa bộ lọc</Link>}
      </div>}
      <footer className={styles.foot}>
        <p role="status">{data.matchedCount} {group === "done" ? "lượt xử lý" : "đơn"} phù hợp</p>
        {(currentPage.cursor || data.nextCursor) ? <nav className={styles.pager} aria-label="Phân trang công việc">
          {currentPage.cursor && <Link className={styles.control} href={taskHref(firstPage)} prefetch={false}><ArrowLeft size={16} aria-hidden="true" /> Trang đầu</Link>}
          {data.nextCursor && <Link className={styles.control} href={taskHref({ ...firstPage, cursor: data.nextCursor })} prefetch={false}>Trang sau <ArrowRight size={16} aria-hidden="true" /></Link>}
        </nav> : null}
      </footer>
    </section>
    <p className={styles.note}><CircleAlert size={17} aria-hidden="true" />{notes[group]}</p>
    <TaskReturnFocus workHref={taskHref(work)} hasRows={data.items.length > 0} />
  </TaskPage>;
}
