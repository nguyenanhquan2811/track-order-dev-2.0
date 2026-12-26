import Link from "next/link";
import { CheckCheck, ChevronDown, CircleAlert, ListChecks, Search, UsersRound } from "lucide-react";
import { AuthorizationError, requireActor } from "@/modules/authz";
import { authorizeBusinessAction } from "@/lib/authorization/authorize-business-action.server";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { getMyWork, type DashboardWorkGroup, type DashboardWorkStage, type MyWorkResult } from "@/modules/orders/queries";
import { GROUP_LABELS, SLA_LABELS, STAGE_LABELS, type DashboardSearchParams } from "../dashboardLocation";
import { taskHref, taskLocation } from "../taskLocation";
import { TaskList } from "./TaskList";
import { TaskReturnFocus } from "./TaskReturnFocus";
import { TaskPage, TaskState } from "./TaskPage";
import styles from "./page.module.css";

const notes: Partial<Record<DashboardWorkGroup, string>> = {
  needs: "Việc bộ phận có thể xuất hiện cho nhiều người cùng quyền.",
  done: "Hiển thị thao tác gần nhất bạn đã thực hiện trên mỗi đơn hôm nay, theo giờ Việt Nam.",
};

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
    {(data.pendingComplaintCount ?? 0) > 0 && (
      <div className={styles.notice} role="status">
        <CircleAlert size={18} aria-hidden="true" />
        <span>
          Có <strong>{data.pendingComplaintCount}</strong> phiếu khiếu nại cần bạn xử lý.{" "}
          <Link href="/complaints?mine=1" prefetch={false}>
            Mở khiếu nại
          </Link>
        </span>
      </div>
    )}
    <section className={styles.card} data-work-group={group} aria-label={GROUP_LABELS[group]}>
      <form key={`form:${hrefFor(firstPage)}`} action="/#tasks-title" className={styles.tools} role="search" aria-label="Tìm và lọc công việc">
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
      <TaskList
        key={`list:${hrefFor(currentPage)}`}
        initialItems={data.items}
        initialNextCursor={data.nextCursor}
        initialMatchedCount={data.matchedCount}
        group={group}
        currentPage={currentPage}
        firstPage={firstPage}
        firstPageHref={hrefFor(firstPage, "tasks-title")}
        dates={dates}
        filtered={filtered}
        emptyWorkHref={emptyWorkHref}
      />
    </section>
    {notes[group] && <p className={styles.note}><CircleAlert size={17} aria-hidden="true" />{notes[group]}</p>}
    <TaskReturnFocus workHref={hrefFor(work)} group={group} />
  </TaskPage>;
}
