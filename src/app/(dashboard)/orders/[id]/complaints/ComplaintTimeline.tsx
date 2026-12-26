import {
  OrderComplaintLogAction,
  OrderComplaintResolution,
  OrderComplaintStatus,
} from "@prisma/client";
import {
  COMPLAINT_LOG_ACTION_LABELS,
  COMPLAINT_RESOLUTION_LABELS,
  COMPLAINT_STATUS_LABELS,
} from "@/modules/complaints/domain/labels";
import { formatDateTime } from "@/shared/utils/dateTime";
import styles from "@/shared/components/order/detail.module.css";

export interface ComplaintTimelineLogItem {
  id: number;
  action: OrderComplaintLogAction;
  fromStatus: OrderComplaintStatus | null;
  toStatus: OrderComplaintStatus | null;
  fromResolution: OrderComplaintResolution | null;
  toResolution: OrderComplaintResolution | null;
  note: string | null;
  createdAt: Date | string;
  actorName: string;
  actorRoleName?: string | null;
}

const COMPLAINT_STATUS_DOT_COLORS: Record<OrderComplaintStatus, string> = {
  CREATED: "var(--color-status-created-bg, #7bd5ff)",
  INVESTIGATING: "var(--color-status-preparing-bg, #ffbf5f)",
  INFORMED: "var(--color-status-prepared-bg, #BA68C8)",
  PROCESSING: "var(--color-status-delivering-bg, #26C6DA)",
  RESOLVED: "var(--color-status-delivered-bg, #81C784)",
  CANCELLED: "var(--color-status-no-stock-bg, #ff8f8f)",
};

function logTitle(log: ComplaintTimelineLogItem): string {
  if (
    log.fromStatus &&
    log.toStatus &&
    log.fromStatus !== log.toStatus &&
    (log.action === OrderComplaintLogAction.STATUS_CHANGED ||
      log.action === OrderComplaintLogAction.DECISION_RECORDED ||
      log.action === OrderComplaintLogAction.RETURNED_TO_INVESTIGATING ||
      log.action === OrderComplaintLogAction.AUTO_RESOLVED_BY_DELIVERY ||
      log.action === OrderComplaintLogAction.CANCELLED)
  ) {
    return `${COMPLAINT_STATUS_LABELS[log.fromStatus]} ➜ ${COMPLAINT_STATUS_LABELS[log.toStatus]}`;
  }
  if (!log.fromStatus && log.toStatus && log.action === OrderComplaintLogAction.CREATED) {
    return COMPLAINT_STATUS_LABELS[log.toStatus];
  }
  return COMPLAINT_LOG_ACTION_LABELS[log.action];
}

export function ComplaintTimeline({ logs }: { logs: ComplaintTimelineLogItem[] }) {
  if (logs.length === 0) {
    return (
      <p style={{ color: "var(--color-muted, #52677d)", fontSize: "0.9rem", margin: 0 }}>
        Chưa có cập nhật.
      </p>
    );
  }

  return (
    <div className={styles.timeline}>
      {logs.map((log) => {
        const dotColor = log.toStatus
          ? COMPLAINT_STATUS_DOT_COLORS[log.toStatus]
          : "var(--color-primary, #0369a1)";
        const showActionCaption =
          log.fromStatus !== null &&
          log.toStatus !== null &&
          log.fromStatus !== log.toStatus &&
          log.action !== OrderComplaintLogAction.STATUS_CHANGED;

        return (
          <div key={log.id} className={styles.timelineItem}>
            <div
              className={styles.timelineDot}
              style={{ backgroundColor: dotColor }}
            />
            <div className={styles.timelineContent}>
              <div className={styles.timelineHeader}>
                <span className={styles.timelineTitle}>{logTitle(log)}</span>
                <span className={styles.timelineTime}>
                  {formatDateTime(new Date(log.createdAt))}
                </span>
              </div>

              <span className={styles.timelineUser}>
                Người cập nhật: <strong>{log.actorName || "Hệ thống"}</strong>{" "}
                ({log.actorRoleName || (log.actorName === "Hệ thống" ? "Tự động" : "Nhân sự")})
              </span>

              {showActionCaption && (
                <span className={styles.timelineUser}>
                  Thao tác: <strong>{COMPLAINT_LOG_ACTION_LABELS[log.action]}</strong>
                </span>
              )}

              {log.toResolution && log.fromResolution !== log.toResolution && (
                <p className={styles.timelineNote}>
                  🔄 Hướng xử lý:{" "}
                  {log.fromResolution ? `${COMPLAINT_RESOLUTION_LABELS[log.fromResolution]} ➜ ` : ""}
                  {COMPLAINT_RESOLUTION_LABELS[log.toResolution]}
                </p>
              )}

              {log.note && <p className={styles.timelineNote}>{log.note}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
