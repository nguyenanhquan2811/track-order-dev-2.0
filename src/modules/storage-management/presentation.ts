import type { OrderStatus, StorageCleanupItemStatus, StorageCleanupRunStatus, StorageCleanupTrigger } from "@prisma/client";

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  CREATED: "Mới tạo",
  NO_STOCK: "Hết hàng",
  PREPARING: "Đang chuẩn bị",
  PREPARED: "Đã chuẩn bị",
  DELIVERING: "Đang giao",
  DELIVERED: "Đã giao",
  CANCELLED: "Đã hủy",
};

export const RUN_STATUS_LABELS: Record<StorageCleanupRunStatus, string> = {
  PENDING: "Đang chờ",
  PROCESSING: "Đang xử lý",
  WAITING_STORAGE: "Chờ xóa tệp",
  COMPLETED: "Hoàn tất",
  PARTIAL: "Hoàn tất một phần",
  FAILED: "Thất bại",
};

export const ITEM_STATUS_LABELS: Record<StorageCleanupItemStatus, string> = {
  PENDING: "Đang chờ",
  PROCESSING: "Đang xử lý",
  WAITING_STORAGE: "Chờ xóa tệp",
  COMPLETED: "Hoàn tất",
  SKIPPED: "Bỏ qua",
  FAILED: "Thất bại",
};

export const TRIGGER_LABELS: Record<StorageCleanupTrigger, string> = {
  DATABASE: "Database",
  STORAGE: "Storage",
  BOTH: "Database + Storage",
};

export function formatBytes(value: string): string {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const unit = Math.min(Math.floor(Math.log(bytes) / Math.log(1000)), units.length - 1);
  return `${(bytes / 1000 ** unit).toLocaleString("vi-VN", { maximumFractionDigits: 2 })} ${units[unit]}`;
}

export function formatHcmDateTime(value: string | null): string {
  if (!value) return "Chưa có";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    dateStyle: "short",
    timeStyle: "medium",
  }).format(new Date(value));
}
