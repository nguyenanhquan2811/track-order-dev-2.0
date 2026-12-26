"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowRight, Image as ImageIcon, Plus } from "lucide-react";
import type {
  OrderComplaintIssueType,
  OrderComplaintResolution,
  OrderComplaintStatus,
  OrderComplaintVerdict,
  OrderStatus,
} from "@prisma/client";
import {
  COMPLAINT_STATUS_LABELS,
  summarizeComplaintDecision,
} from "@/modules/complaints/domain/labels";
import { STATUS_LABELS } from "@/modules/orders/transitions";
import { formatDateTime } from "@/shared/utils/dateTime";
import { OrderActionOverlay } from "../OrderActionOverlay";
import uxStyles from "../orderDetailUx.module.css";
import styles from "./complaints.module.css";

export interface OrderComplaintListItem {
  id: number;
  code: string;
  sequence: number;
  status: OrderComplaintStatus;
  verdict: OrderComplaintVerdict | null;
  issueType: OrderComplaintIssueType | null;
  resolution: OrderComplaintResolution | null;
  note: string;
  cancellationReason: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  replacementOrder: {
    id: number;
    orderCode: string;
    orderStatus: OrderStatus;
  } | null;
  _count: { photos: number };
}

interface OrderComplaintsDrawerProps {
  orderId: number;
  orderCode: string;
  customerName: string;
  orderDetailHref: string;
  complaints: OrderComplaintListItem[];
  canCreateComplaint: boolean;
  onRequestCreateComplaint?: () => void;
}

export function OrderComplaintsDrawer({
  orderId,
  orderCode,
  customerName,
  orderDetailHref,
  complaints,
  canCreateComplaint,
  onRequestCreateComplaint,
}: OrderComplaintsDrawerProps) {
  const [open, setOpen] = useState(false);

  const openCount = complaints.filter(
    (item) => item.status !== "RESOLVED" && item.status !== "CANCELLED",
  ).length;

  return (
    <>
      <button
        type="button"
        className={uxStyles.secondaryBtn}
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <AlertTriangle size={16} aria-hidden="true" />
        <span>Khiếu nại ({complaints.length})</span>
        {openCount > 0 && (
          <span className={styles.headerCountDot} aria-label={`${openCount} phiếu đang mở`}>
            {openCount}
          </span>
        )}
      </button>

      {open && (
        <OrderActionOverlay
          title={`Khiếu nại · ${orderCode}`}
          subtitle={customerName}
          onRequestClose={() => setOpen(false)}
        >
          <section className={uxStyles.card} aria-label={`Danh sách phiếu khiếu nại của ${orderCode}`}>
            <div className={uxStyles.cardTitle}>
              <AlertTriangle size={19} aria-hidden="true" />
              <h2>Phiếu khiếu nại ({complaints.length})</h2>
              {canCreateComplaint && onRequestCreateComplaint && (
                <button
                  type="button"
                  className={`${uxStyles.plainBtn} ${uxStyles.cardTitleAction}`}
                  onClick={() => {
                    setOpen(false);
                    onRequestCreateComplaint();
                  }}
                >
                  <Plus size={15} aria-hidden="true" />
                  <span>Tạo mới</span>
                </button>
              )}
            </div>

            <div className={`${uxStyles.cardInner} ${uxStyles.stack}`}>
              {complaints.length === 0 ? (
                <div className={styles.drawerEmpty}>
                  <p>Đơn hàng {orderCode} chưa có phiếu khiếu nại nào.</p>
                  {canCreateComplaint && onRequestCreateComplaint && (
                    <button
                      type="button"
                      className={uxStyles.primaryBtn}
                      onClick={() => {
                        setOpen(false);
                        onRequestCreateComplaint();
                      }}
                    >
                      <Plus size={17} aria-hidden="true" />
                      Tạo phiếu khiếu nại
                    </button>
                  )}
                </div>
              ) : (
                <div className={styles.drawerList}>
                  {complaints.map((item) => {
                    const summary = summarizeComplaintDecision(item);
                    const statusTone = styles[`status_${item.status.toLowerCase()}` as keyof typeof styles] ?? "";
                    const complaintHref = `/orders/${orderId}/complaints/${item.id}?returnTo=${encodeURIComponent(orderDetailHref)}`;
                    return (
                      <article key={item.id} className={styles.drawerCard}>
                        <div className={styles.drawerCardHeader}>
                          <div className={styles.drawerCardBadges}>
                            <Link href={complaintHref} className={styles.knChip} prefetch={false}>
                              {item.code}
                            </Link>
                            <span className={`${styles.statusPill} ${statusTone}`}>
                              {COMPLAINT_STATUS_LABELS[item.status]}
                            </span>
                          </div>
                          <time className={uxStyles.metaTimestamp}>
                            {formatDateTime(new Date(item.updatedAt))}
                          </time>
                        </div>

                        {summary && (
                          <div className={styles.flowLine}>
                            <span>Luồng xử lý:</span>
                            <strong>{summary}</strong>
                          </div>
                        )}

                        <p className={styles.drawerNote}>{item.note}</p>

                        {item.cancellationReason && (
                          <div className={`${uxStyles.flag} ${uxStyles.flagDanger}`} style={{ padding: "8px 11px", fontSize: "13px" }}>
                            Lý do huỷ: {item.cancellationReason}
                          </div>
                        )}

                        <div className={styles.drawerCardFooter}>
                          <span className={styles.photoCountHint}>
                            <ImageIcon size={14} aria-hidden="true" />
                            {item._count.photos} ảnh
                          </span>

                          <div className={styles.drawerCardActions}>
                            {item.replacementOrder && (
                              <Link
                                href={`/orders/${item.replacementOrder.id}?returnTo=${encodeURIComponent(orderDetailHref)}`}
                                className={styles.childOrderLink}
                                prefetch={false}
                              >
                                {item.replacementOrder.orderCode} · {STATUS_LABELS[item.replacementOrder.orderStatus]}
                              </Link>
                            )}
                            <Link
                              href={complaintHref}
                              className={styles.openComplaintBtn}
                              prefetch={false}
                            >
                              <span>Chi tiết</span>
                              <ArrowRight size={14} aria-hidden="true" />
                            </Link>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>
        </OrderActionOverlay>
      )}
    </>
  );
}
