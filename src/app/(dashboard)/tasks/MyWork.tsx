import Link from "next/link";
import { ArrowLeft, ArrowRight, CheckCheck, ChevronDown, CircleAlert, Clock3, Inbox, ListChecks, Search, UsersRound } from "lucide-react";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { getMyWork, type DashboardEffect, type DashboardWorkGroup, type DashboardWorkStage, type IdentityLine, type MyWorkItem, type MyWorkResult, type MyWorkTask } from "@/modules/orders/queries";
import { GROUP_LABELS, SLA_LABELS, STAGE_LABELS, type DashboardSearchParams } from "../dashboardLocation";
import { taskHref, taskLocation, taskOrderHref } from "../taskLocation";
import { TaskReturnFocus } from "./TaskReturnFocus";
import { TaskPage, TaskState } from "./TaskPage";
import styles from "./page.module.css";

const notes: Partial<Record<DashboardWorkGroup, string>> = {
  needs: "Việc bộ phận có thể xuất hiện cho nhiều người cùng quyền.",
  done: "Hiển thị thao tác gần nhất bạn đã thực hiện trên mỗi đơn hôm nay, theo giờ Việt Nam.",
};
const departments: Record<DashboardWorkStage, string | null> = {
  CREATED: "Điều phối", PREPARING: "Điều phối", AWAITING_CUT_ORDER: "Sales", CUT_ORDER_CREATED: "Thu mua", SUPPLIER_ORDERED: "Thu mua",
  PULLING: "Kho", WAREHOUSE_RECEIVED: "Điều phối", CUTTING: "Điều phối", CUT: "Điều phối", DISPATCH: "Điều phối",
  START: "Giao nhận", FINISH: "Giao nhận", PICKUP: "Giao nhận", COORDINATION: null,
};
const effects: Record<DashboardEffect, string> = {
  PREPARE: "Đã bắt đầu soạn hàng", PREPARED: "Đã soạn hàng xong", MARK_NO_STOCK: "Đã ghi nhận thiếu hàng", CREATE_CUT_ORDER: "Đã lập lệnh cắt",
  CONFIRM_SUPPLIER_ORDER: "Đã đặt nhà cung cấp", START_PULLING: "Đã bắt đầu kéo hàng", CONFIRM_WAREHOUSE_RECEIPT: "Đã xác nhận nhập kho",
  START_CUTTING: "Đã bắt đầu cắt", FINISH_CUTTING: "Đã xác nhận cắt xong", ASSIGNMENT: "Đã đổi người phụ trách",
  START: "Đã bắt đầu giao hàng", FINISH: "Đã hoàn tất giao hàng", PICKUP: "Đã bàn giao cho khách tự lấy",
};
const actionLabels: Record<MyWorkTask, string> = {
  check_stock: "Kiểm tra hàng", prepare: "Soạn xong", cut: "Lập lệnh", supplier: "Đặt NCC",
  pulling: "Kéo hàng", stock: "Nhập kho", cutting_start: "Bắt đầu cắt", cutting_finish: "Cắt xong",
  dispatch: "Phân công", start: "Bắt đầu giao", finish: "Hoàn tất giao", pickup: "Bàn giao",
};
const identityLabels: Record<IdentityLine["kind"], string> = {
  customer: "Khách", address: "Địa chỉ", cutOrder: "Lệnh cắt", supplier: "Nhà cung cấp", cycle: "Lượt",
  originalDeadline: "Hạn SLA gốc", requestedSla: "Hạn yêu cầu", orderInfo: "Thông tin đơn", dispatchNote: "Ghi chú điều phối",
};
const vietnamTime = new Intl.DateTimeFormat("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" });
const vietnamDeadline = new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" });

function identityText(line: IdentityLine) {
  const date = line.kind === "originalDeadline" ? new Date(line.value) : null;
  return `${identityLabels[line.kind]}: ${date && !Number.isNaN(date.getTime()) ? vietnamDeadline.format(date) : line.value}`;
}

function TaskRow({ item, href, actionHref }: { item: MyWorkItem; href: string; actionHref?: string }) {
  const { group } = item;
  const stage = group === "done" ? null : item.stage;
  const department = stage && departments[stage];
  const sla = group === "done" ? null : item.sla;
  const { primary, secondary } = item.identity;
  const actionLabel = group === "needs" && item.targetTask ? actionLabels[item.targetTask] : null;
  const responsibility = group === "done" ? "Đã ghi nhận" : group === "waiting"
    ? (department ? `Đang chờ ${department}` : "Đang chờ phối hợp")
    : item.responsibility === "personal" ? "Việc cá nhân" : "Việc bộ phận";
  const SlaIcon = sla === "overdue" ? CircleAlert : Clock3;
  const tone = sla === "overdue" ? styles.overdue : sla === "due-soon" ? styles.dueSoon : styles.neutral;

  return <li id={item.key} data-task-row="" className={styles.row}>
    <a data-task-trigger="code" href={href} className={styles.code}>{item.orderCode}</a>
    {group === "done"
      ? <time className={`${styles.badge} ${styles.done}`} dateTime={item.performedAt}><Clock3 size={14} aria-hidden="true" />{vietnamTime.format(new Date(item.performedAt))}</time>
      : <span className={`${styles.badge} ${tone}`}><SlaIcon size={14} aria-hidden="true" />{SLA_LABELS[sla ?? "unavailable"]}</span>}
    <div className={styles.identity}>
      {primary && <strong>{identityText(primary)}</strong>}
      {secondary && <small>{identityText(secondary)}</small>}
    </div>
    <div className={styles.workLabel}>
      <strong>{group === "done" ? effects[item.effect] ?? "Lượt xử lý" : stage ? STAGE_LABELS[stage] : "Công việc của đơn"}</strong>
      <small>{responsibility}</small>
    </div>
    {actionHref && actionLabel && <a data-task-trigger="action" href={actionHref} className={`${styles.control} ${styles.open}`}
      aria-label={`${actionLabel} – đơn ${item.orderCode}`}>
      {actionLabel} <ArrowRight size={16} aria-hidden="true" />
    </a>}
  </li>;
}

export async function MyWork({ params, dates }: { params: DashboardSearchParams; dates: Record<string, string> }) {
  const work = taskLocation(params);
  const { group = "needs", q, stage, sla, sort } = work;
  const hrefFor = (input: typeof work, focus?: string) => taskHref(input, dates, focus);
  const result = await getMyWork(work).then((data: MyWorkResult) => ({ data }), (error: unknown) => ({ error }));
  if ("error" in result || result.data.needsSla === undefined) {
    // No legacy projection fallback: the Dashboard uses only the personal DTO.
    const denied = "error" in result && result.error instanceof AuthorizationError;
    return <TaskPage>
      <TaskState kind={denied ? "denied" : "error"}>
        {!denied && <a className={styles.control} href={hrefFor(work, "tasks-title")}>Thử lại</a>}
      </TaskState>
      <TaskReturnFocus workHref={hrefFor(work)} group={group} />
    </TaskPage>;
  }

  const data = result.data;
  const firstPage = { ...work, cursor: undefined };
  const cursorReset = data.cursorReset || (params.cursor !== undefined && work.cursor === undefined);
  const currentPage = cursorReset ? firstPage : work;
  const filtered = Boolean(q || stage || sla);
  let emptyWorkHref: string | null = null;
  if (data.items.length === 0 && !filtered && params.cursor === undefined && data.counts.needs === 0 && data.counts.waiting === 0) {
    const actor = await requireActor();
    if (actor.roleSlug === "delivery" && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.LIST_VIEW, undefined).allowed) {
      emptyWorkHref = "/orders";
    } else if (actor.roleSlug === "sales" && authorizeBusinessAction(actor, BUSINESS_ACTIONS.ORDER.CREATE_PAGE_VIEW, undefined).allowed) {
      emptyWorkHref = "/orders/create";
    }
  }
  const advancedCount = Number(Boolean(stage)) + Number(Boolean(sla)) + Number(sort === "oldest");
  const filterLabels = [q && `Mã: ${q}`, stage && STAGE_LABELS[stage], sla && SLA_LABELS[sla]].filter(Boolean);
  const stages = (Object.keys(STAGE_LABELS) as DashboardWorkStage[])
    .filter(key => key === stage || Object.hasOwn(data.stageCounts, key));
  const overdue = group === "needs" && sla === "overdue";
  const metrics = [
    { label: GROUP_LABELS.needs, count: data.counts.needs, Icon: ListChecks, tone: styles.needs, input: { group: "needs" }, active: group === "needs" && !overdue },
    { label: SLA_LABELS.overdue, count: data.needsSla?.overdue ?? null, Icon: CircleAlert, tone: styles.overdue, input: { group: "needs", sla: "overdue" }, active: overdue },
    { label: GROUP_LABELS.waiting, count: data.counts.waiting, Icon: UsersRound, tone: styles.waiting, input: { group: "waiting" }, active: group === "waiting" },
    { label: GROUP_LABELS.done, count: data.counts.done, Icon: CheckCheck, tone: styles.done, input: { group: "done" }, active: group === "done" },
  ] as const;

  return <TaskPage>
    <nav className={styles.metrics} aria-label="Nhóm công việc">
      {metrics.map(({ label, count, Icon, tone, input, active }) => {
        const content = <>
          <span className={`${styles.tile} ${tone}`}><Icon size={20} aria-hidden="true" /></span>
          <span>{label}{count === null ? <small>Không hiện SLA</small> : <strong>{count}</strong>}</span>
        </>;
        const current = active ? "true" : undefined;
        return count === null ? <div key={label} className={styles.metric} aria-current={current}>{content}</div>
          : <Link key={label} className={styles.metric} href={hrefFor({ ...input, q, sort })} aria-current={current}
            scroll={false} prefetch={false}>{content}</Link>;
      })}
    </nav>
    <section className={styles.card} data-work-group={group} aria-label={GROUP_LABELS[group]}>
      <form key={hrefFor(firstPage)} action="/#tasks-title" className={styles.tools} role="search" aria-label="Tìm và lọc công việc">
        <input type="hidden" name="work" value="1" />
        {Object.entries(dates).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
        {group !== "needs" && <input type="hidden" name="group" value={group} />}
        <div className={styles.searchRow}>
          <div className={styles.search}>
            <input id="tasks-search" name="q" type="search" aria-label="Tìm mã đơn" maxLength={64} defaultValue={q} placeholder="Tìm mã đơn…" />
            <button type="submit" aria-label="Tìm kiếm"><Search aria-hidden="true" size={18} /></button>
          </div>
        </div>
        <details className={styles.advanced}>
          <summary className={styles.control}>Lọc{advancedCount > 0 && ` (${advancedCount})`} <ChevronDown size={14} aria-hidden="true" /></summary>
          <div className={styles.advancedFields}>
            {group !== "done" && <>
              <select name="stage" aria-label="Công đoạn" defaultValue={stage ?? ""}>
                <option value="">Tất cả công đoạn</option>
                {stages.map(key => <option key={key} value={key}>{STAGE_LABELS[key]}</option>)}
              </select>
              <select name="sla" aria-label="Mức hạn" defaultValue={sla ?? ""}>
                <option value="">Tất cả mức hạn</option>
                {Object.entries(SLA_LABELS).filter(([key]) => data.needsSla !== null || key === sla || key === "unavailable")
                  .map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </>}
            <select name="sort" aria-label={group === "done" ? "Sắp xếp theo giờ thao tác" : "Sắp xếp theo ngày tạo đơn"} defaultValue={sort ?? "newest"}>
              <option value="newest">Mới nhất</option>
              <option value="oldest">Cũ nhất</option>
            </select>
            <button className={`${styles.control} ${styles.submit}`} type="submit">Áp dụng</button>
          </div>
        </details>
        {filtered && <div className={styles.applied}>
          <p role="status">Đang lọc: {filterLabels.join(" · ")}</p>
          <Link href={hrefFor({ group, sort })} scroll={false} prefetch={false}>Xóa bộ lọc</Link>
        </div>}
      </form>
      {cursorReset && <p className={styles.notice} role="status"><CircleAlert size={18} aria-hidden="true" />
        Vị trí trang không còn hợp lệ. Đang hiển thị trang đầu với bộ lọc hiện tại.
      </p>}
      {data.items.length > 0 ? <>
        <div className={styles.columns} aria-hidden="true">
          <span>Mã đơn</span><span>{group === "done" ? "Thời điểm" : "Mức hạn"}</span>
          <span>Thông tin đơn hàng</span><span>{group === "done" ? "Thao tác đã thực hiện" : "Công việc"}</span>
          {group === "needs" && <span className={styles.actionHeading}>Hành động</span>}
        </div>
        <ul className={styles.list} role="list">
          {data.items.map(item => <TaskRow key={item.key} item={item} href={taskOrderHref(item, currentPage, dates)}
            actionHref={item.group === "needs" && item.targetTask ? taskOrderHref(item, currentPage, dates, item.targetTask) : undefined} />)}
        </ul>
      </> : <div className={styles.blank}>
        <Inbox size={30} aria-hidden="true" />
        <h2>{filtered ? "Không tìm thấy kết quả phù hợp" : currentPage.cursor ? "Không có kết quả trên trang này" : "Chưa có việc trong nhóm này"}</h2>
        <p>{filtered ? "Thử mã đơn khác hoặc xóa bộ lọc." : currentPage.cursor ? "Về trang đầu để xem kết quả mới nhất." : "Bạn có thể xem các nhóm công việc khác."}</p>
        {emptyWorkHref && <Link className={styles.control} href={emptyWorkHref}>{emptyWorkHref === "/orders" ? "Mở danh sách đơn" : "Tạo đơn hàng"} <ArrowRight size={16} aria-hidden="true" /></Link>}
      </div>}
      <footer className={styles.foot}>
        <p role="status">{data.matchedCount} đơn phù hợp</p>
        {(currentPage.cursor || data.nextCursor) ? <nav className={styles.pager} aria-label="Phân trang công việc">
          {currentPage.cursor && <Link className={styles.control} href={hrefFor(firstPage, "tasks-title")} prefetch={false}><ArrowLeft size={16} aria-hidden="true" /> Trang đầu</Link>}
          {data.nextCursor && <Link className={styles.control} href={hrefFor({ ...firstPage, cursor: data.nextCursor }, "tasks-title")} prefetch={false}>Trang sau <ArrowRight size={16} aria-hidden="true" /></Link>}
        </nav> : null}
      </footer>
    </section>
    {notes[group] && <p className={styles.note}><CircleAlert size={17} aria-hidden="true" />{notes[group]}</p>}
    <TaskReturnFocus workHref={hrefFor(work)} group={group} />
  </TaskPage>;
}
