"use client";

import type { OrderStatus } from "@prisma/client";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import type { PendingActionConfirm, PendingNavDiscard } from "./orderActionShared";

type OrderActionDialogsProps = {
  orderCode: string;
  note: string;
  isSubmitting: boolean;
  statusConflict: OrderStatus | null;
  pendingActionConfirm: PendingActionConfirm | null;
  pendingNavDiscard: PendingNavDiscard | null;
  onAcceptStatusConflict: (status: OrderStatus) => void;
  onKeepEditingStatusConflict: (status: OrderStatus) => void;
  onCancelActionConfirm: () => void;
  onConfirmAction: (toStatus: OrderStatus) => void;
  onCancelNavDiscard: () => void;
  onConfirmNavDiscard: (target: PendingNavDiscard) => void;
};

export function OrderActionDialogs({
  orderCode,
  note,
  isSubmitting,
  statusConflict,
  pendingActionConfirm,
  pendingNavDiscard,
  onAcceptStatusConflict,
  onKeepEditingStatusConflict,
  onCancelActionConfirm,
  onConfirmAction,
  onCancelNavDiscard,
  onConfirmNavDiscard,
}: OrderActionDialogsProps) {
  return (
    <>
      {statusConflict && (
        <ConfirmDialog
          isOpen
          variant="warning"
          title="Có cập nhật mới"
          description="Trạng thái đơn vừa thay đổi trên máy chủ. Bạn muốn nhận trạng thái mới hay giữ ghi chú đang nhập?"
          confirmText="Chấp nhận thay đổi"
          cancelText="Tiếp tục chỉnh sửa"
          onConfirm={() => onAcceptStatusConflict(statusConflict)}
          onCancel={() => onKeepEditingStatusConflict(statusConflict)}
        />
      )}

      {pendingActionConfirm && (
        <ConfirmDialog
          isOpen
          variant={pendingActionConfirm.variant}
          badge={`Đơn hàng ${orderCode}`}
          title={pendingActionConfirm.title}
          description={pendingActionConfirm.description}
          note={note.trim() || undefined}
          confirmText={isSubmitting ? "Đang xử lý..." : pendingActionConfirm.confirmText}
          cancelText="Quay lại"
          isSubmitting={isSubmitting}
          onCancel={onCancelActionConfirm}
          onConfirm={() => onConfirmAction(pendingActionConfirm.toStatus)}
        />
      )}

      {pendingNavDiscard && (
        <ConfirmDialog
          isOpen
          variant="warning"
          title="Bỏ thay đổi?"
          description="Dữ liệu đang chỉnh sửa hoặc ảnh đang tải chưa hoàn tất."
          confirmText="Bỏ thay đổi"
          cancelText="Tiếp tục sửa"
          onCancel={onCancelNavDiscard}
          onConfirm={() => onConfirmNavDiscard(pendingNavDiscard)}
        />
      )}
    </>
  );
}
