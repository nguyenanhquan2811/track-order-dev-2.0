"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Camera,
  CreditCard,
  FileText,
  History,
  Package,
  Scissors,
  Trash2,
  Truck,
  XCircle,
} from "lucide-react";
import { OrderStatus, PhotoType } from "@prisma/client";
import type { OrderActionTaskId } from "@/modules/orders/domain/orderDetailActions";
import type { ProductionOnlyAction } from "../../production/ProductionPanel";
import type { OrderDetailContextResult } from "../orderDetailContext.server";

export type FoundContext = Extract<OrderDetailContextResult, { found: true; access: "full" }>;

export type PendingActionConfirm = {
  title: string;
  description: string;
  variant: "success" | "warning" | "danger";
  confirmText: string;
  toStatus: OrderStatus;
};

export type PendingNavDiscard =
  | { kind: "task"; taskId: OrderActionTaskId }
  | { kind: "exit"; href: string };

export const PHOTO_SECTION_TITLES: Record<PhotoType, string> = {
  BEFORE_DELIVERY: "Ảnh trước khi giao *",
  AFTER_DELIVERY: "Ảnh sau khi giao *",
  RECEIPT: "Phiếu giao có chữ ký",
  CONFIRM_RECEIPT_PAYMENT: "Ảnh thanh toán nhân viên",
  WAREHOUSE_RECEIPT: "Ảnh chụp xác nhận nhập kho *",
};

export function mapTaskToProductionAction(taskId: OrderActionTaskId): ProductionOnlyAction | null {
  switch (taskId) {
    case "cut":
      return "CREATE_CUT_ORDER";
    case "start_cutting":
      return "START_CUTTING";
    case "finish_cutting":
      return "FINISH_CUTTING";
    case "pulling":
      return "START_PULLING";
    case "stock":
      return "CONFIRM_WAREHOUSE_RECEIPT";
    case "switch_track":
      return "SWITCH_TRACK";
    default:
      return null;
  }
}

export function getAllowedDeliveryPhotoTypes(
  capabilities: FoundContext["photoUploadCapabilities"],
): PhotoType[] {
  return [
    ...(capabilities.canUploadBefore ? [PhotoType.BEFORE_DELIVERY] : []),
    ...(capabilities.canUploadAfter ? [PhotoType.AFTER_DELIVERY] : []),
    ...(capabilities.canUploadReceipt ? [PhotoType.RECEIPT] : []),
  ];
}

export function taskIcon(taskId: OrderActionTaskId) {
  switch (taskId) {
    case "payment_ops":
    case "legacy_payment":
      return <CreditCard size={17} />;
    case "cut":
      return <FileText size={17} />;
    case "start_cutting":
    case "finish_cutting":
      return <Scissors size={17} />;
    case "switch_track":
      return <ArrowLeftRight size={17} />;
    case "photos":
      return <Camera size={17} />;
    case "create_complaint":
      return <AlertTriangle size={17} />;
    case "check_stock":
    case "stock":
    case "prepare":
    case "missing":
      return <Package size={17} />;
    case "reopen":
      return <History size={17} />;
    case "rollback":
      return <ArrowLeft size={17} />;
    case "cancel":
      return <XCircle size={17} />;
    case "delete":
      return <Trash2 size={17} />;
    default:
      return <Truck size={17} />;
  }
}
