"use server";

import { withCommandTimer } from "@/infrastructure/commandTimer";
import { assignDriverCommand as assignDriver } from "./application/commands/assignDriver";
import { createOrderCommand as createOrder } from "./application/commands/createOrder";
import { deletePhotoCommand as deletePhoto } from "./application/commands/photo/deletePhoto";
import { discardUploadsCommand as discardUploads } from "./application/commands/photo/discardUploads";
import { finalizeUploadsCommand as finalizeUploads } from "./application/commands/photo/finalizeUploads";
import { issueUploadUrlCommand as issueUploadUrl } from "./application/commands/photo/issueUploadUrl";
import { deleteOrderCommand as deleteOrder } from "./application/commands/deleteOrder";
import { transitionOrderStatusCommand as transitionOrderStatus } from "./application/commands/transitionOrderStatus";
import { updateBasicInfoCommand as updateBasicInfo } from "./application/commands/updateBasicInfo";
import { updateDeliveryInfoCommand as updateDeliveryInfo } from "./application/commands/updateDeliveryInfo";
import { updateDeliveryFromPanelCommand as updateDeliveryFromPanel } from "./application/commands/updateDeliveryFromPanel";
import { updatePaymentCommand as updatePayment } from "./application/commands/updatePayment";
import { toOrderActionFailure } from "./application/orderActionError";
import { orderErrors } from "./domain/types";
import type { OrderOperationResult } from "./domain/types";
import type { OrderActionResult } from "./types";

async function runOrderAction<T>(
  commandName: string,
  command: () => Promise<T>,
): Promise<OrderActionResult<T>> {
  try {
    return { success: true, data: await withCommandTimer(commandName, command) };
  } catch (error) {
    return { success: false, error: toOrderActionFailure(error) };
  }
}

async function runOrderResultAction<T>(
  commandName: string,
  command: () => Promise<OrderOperationResult<T>>,
): Promise<OrderActionResult<T>> {
  try {
    const result = await withCommandTimer(commandName, command);
    return result.success ? { success: true, data: result.data } : result;
  } catch (error) {
    return { success: false, error: toOrderActionFailure(error) };
  }
}

// gán nhân viên giao hàng
export async function assignDriverCommand(input: unknown) {
  return runOrderAction("order.assignDriver", () => assignDriver(input));
}

// tạo đơn hàng
export async function createOrderCommand(input: unknown) {
  return runOrderAction("order.create", () => createOrder(input));
}

// xoá ảnh
export async function deletePhotoCommand(input: unknown) {
  return runOrderAction("order.deletePhoto", () => deletePhoto(input));
}

// Huỷ tải ảnh
export async function discardUploadsCommand(input: unknown) {
  return runOrderAction("order.discardUploads", () => discardUploads(input));
}

// Xác nhận tải ảnh
export async function finalizeUploadsCommand(input: unknown) {
  return runOrderAction("order.finalizeUploads", () => finalizeUploads(input));
}

// Tạo url để tải ảnh
export async function issueUploadUrlCommand(input: unknown) {
  return runOrderAction("order.issueUploadUrl", () => issueUploadUrl(input));
}

/**
 * Cấp toàn bộ signed URL của một lượt chọn ảnh trong một Server Action.
 * Browser vẫn tải trực tiếp lên Storage và finalize riêng sau khi mọi upload
 * thành công, nên giảm invocation mà không bỏ bước xác nhận/cleanup.
 */
export async function issueUploadUrlsCommand(inputs: unknown) {
  if (!Array.isArray(inputs) || inputs.length < 1 || inputs.length > 10) {
    return { success: false as const, error: toOrderActionFailure(orderErrors.invalidUpload()) };
  }

  return runOrderAction("order.issueUploadUrls", async () => {
    return Promise.all(inputs.map((input) => issueUploadUrl(input)));
  });
}

// Xoá vĩnh viễn đơn hàng
export async function deleteOrderCommand(input: unknown) {
  return runOrderAction("order.delete", () => deleteOrder(input));
}

// Thay đổi trạng thái đơn hàng
export async function transitionOrderStatusCommand(input: unknown) {
  return runOrderResultAction("order.transitionStatus", () => transitionOrderStatus(input));
}

// Cập nhật thông tin cơ bản
export async function updateBasicInfoCommand(input: unknown) {
  return runOrderAction("order.updateBasicInfo", () => updateBasicInfo(input));
}

// Cập nhật thông tin giao hàng
export async function updateDeliveryInfoCommand(input: unknown) {
  return runOrderAction("order.updateDeliveryInfo", () => updateDeliveryInfo(input));
}

// Lưu atomically các field thuộc scope giao hàng trên form chi tiết.
export async function updateDeliveryFromPanelCommand(input: unknown) {
  return runOrderAction("order.updateDeliveryFromPanel", () => updateDeliveryFromPanel(input));
}

// Cập nhật thông tin thanh toán
export async function updatePaymentCommand(input: unknown) {
  return runOrderAction("order.updatePayment", () => updatePayment(input));
}
