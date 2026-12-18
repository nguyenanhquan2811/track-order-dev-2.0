"use client";

import Link from "next/link";
import { ArrowLeft, ArrowRight, Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ProductionQueueItem } from "@/modules/orders/productionQueries";
import { productionStageLabel } from "./productionPresentation";
import { queueHref, queuePath } from "./queueLocation";
import styles from "./production.module.css";

type Row = Pick<ProductionQueueItem, "orderId" | "orderCode" | "stage"> & {
  case: { caseId: string; cycle: number } | null;
  hint: string | null;
};

export function ProductionQueue({ items, initialSearch, cursor, next }: {
  items: Row[]; initialSearch: string; cursor?: number; next: number | null;
}) {
  const [search, setSearch] = useState(initialSearch);
  const input = useRef<HTMLInputElement>(null);
  const visible = items.filter(item => item.orderCode.toLowerCase().includes(search.trim().toLowerCase()));
  const tasks = visible.filter(item => item.hint).length;
  useEffect(() => {
    const focusRow = () => {
      const hash = location.hash.slice(1);
      if (!/^order-\d+$/.test(hash)) return;
      const target = document.getElementById(hash) ?? input.current ?? document.getElementById("production-queue-title");
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "nearest" });
    };
    const frame = requestAnimationFrame(focusRow);
    window.addEventListener("hashchange", focusRow);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", focusRow);
    };
  }, [cursor, initialSearch, items]);

  function filter(value: string) {
    setSearch(value);
    history.replaceState(null, "", queueHref(cursor, value));
  }

  return <>
    {items.length > 0 && (
      <section className={styles.card} aria-label="Danh sách hàng chờ sản xuất">
        <div className={styles.cardHeader}>
          <h2 className={styles.cardTitle}>Danh sách xử lý</h2>
          <span className={styles.countPill} role="status">{visible.length}/{items.length} đơn · {tasks} cần xử lý</span>
        </div>
        <div className={styles.queueSearch}>
          <Search size={18} aria-hidden="true" />
          <input type="search" ref={input} value={search} maxLength={64} onChange={event => filter(event.target.value)}
            aria-label="Tìm mã đơn trong trang này" placeholder="Tìm mã trên trang này" />
        </div>
        {!visible.length && <div className={styles.stateCard}>
          <p role="status">Không có mã đơn khớp trên trang này.</p>
          <button type="button" className={styles.secondaryBtn} onClick={() => { filter(""); input.current?.focus(); }}>Xóa tìm kiếm</button>
        </div>}
          <ul className={styles.queueList}>
            {visible.map((item) => {
              const stageClass = styles[`stage_${item.stage}` as keyof typeof styles] ?? "";
              const actionHint = item.hint;
              return (
                <li key={item.orderId} className={styles.queueItem}>
                  <Link
                    id={`order-${item.orderId}`}
                    onClick={() => history.replaceState(null, "", queueHref(cursor, search, item.orderId))}
                    href={`${item.case ? `${queuePath}/${item.case.caseId}` : `/orders/${item.orderId}`}?returnTo=${encodeURIComponent(queueHref(cursor, search, item.orderId))}`}
                    prefetch={false}
                    className={styles.queueLink}
                  >
                    <div className={styles.queueMain}>
                      <span className={styles.orderCodeChip}>{item.orderCode}</span>
                      <div className={styles.queueMeta}>
                        <span className={`${styles.stagePill} ${stageClass}`}>
                          {productionStageLabel[item.stage]}
                        </span>
                        {item.case && <span className={styles.cycleBadge}>Lượt {item.case.cycle}</span>}
                        {actionHint ? (
                          <span className={styles.actionHintBadge}>{actionHint}</span>
                        ) : (
                          <span className={styles.waitingHintBadge}>Chỉ xem tiến độ</span>
                        )}
                      </div>
                    </div>
                    <span className={styles.queueOpenCue}>
                      <span>{item.case ? "Mở hồ sơ" : "Mở đơn"}</span>
                      <ArrowRight size={15} aria-hidden="true" />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
      </section>
    )}
      {(cursor !== undefined || next !== null) && (
        <nav aria-label="Phân trang hàng chờ" className={styles.pagination}>
          <div>
            {cursor !== undefined && (
              <Link href={queueHref(undefined, search)} className={styles.secondaryBtn}>
                <ArrowLeft size={15} aria-hidden="true" />
                <span>Về trang đầu</span>
              </Link>
            )}
          </div>
          <div>
            {next !== null && (
              <Link href={queueHref(next, search)} className={styles.primaryBtn}>
                <span>Trang sau</span>
                <ArrowRight size={15} aria-hidden="true" />
              </Link>
            )}
          </div>
        </nav>
      )}
  </>;
}
