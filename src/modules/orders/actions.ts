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
import { saveDeliveryEpodSignature as saveEpodSignature } from "./application/commands/saveDeliveryEpodSignature";
import { updateBasicInfoCommand as updateBasicInfo } from "./application/commands/updateBasicInfo";
import { updateDeliveryFromPanelCommand as updateDeliveryFromPanel } from "./application/commands/updateDeliveryFromPanel";
import { updatePaymentCommand as updatePayment } from "./application/commands/updatePayment";
import { saveOrdersTablePreference } from "./application/commands/saveOrderTablePreference";
import { toOrderActionFailure } from "./application/orderActionError";
import { orderErrors, orderResult } from "./domain/types";
import type { OrderOperationResult } from "./domain/types";
import type { OrderActionResult } from "./types";

async function runOrderResultAction<T>(
  commandName: string,
  command: () => Promise<OrderOperationResult<T>>,
): Promise<OrderActionResult<T>> {
  try {
    const result = await withCommandTimer(commandName, command);
    return result.success
      ? { success: true, message: result.message, data: result.data }
      : result;
  } catch (error) {
    return { success: false, error: toOrderActionFailure(error) };
  }
}

// gán nhân viên giao hàng
export async function assignDriverCommand(input: unknown) {
  return runOrderResultAction("order.assignDriver", () => assignDriver(input));
}

// tạo đơn hàng
export async function createOrderCommand(input: unknown) {
  return runOrderResultAction("order.create", () => createOrder(input));
}

// xoá ảnh
export async function deletePhotoCommand(input: unknown) {
  return runOrderResultAction("order.deletePhoto", () => deletePhoto(input));
}

// Huỷ tải ảnh
export async function discardUploadsCommand(input: unknown) {
  return runOrderResultAction("order.discardUploads", () => discardUploads(input));
}

// Xác nhận tải ảnh
export async function finalizeUploadsCommand(input: unknown) {
  return runOrderResultAction("order.finalizeUploads", () => finalizeUploads(input));
}

// Tạo url để tải ảnh
export async function issueUploadUrlCommand(input: unknown) {
  return runOrderResultAction("order.issueUploadUrl", () => issueUploadUrl(input));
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

  return runOrderResultAction("order.issueUploadUrls", async () => {
    const results = await Promise.all(inputs.map((input) => issueUploadUrl(input)));
    const failed = results.find((result) => !result.success);
    if (failed && !failed.success) return failed;
    return orderResult.success(
      results.flatMap((result) => result.success ? [result.data] : []),
      "Đã cấp quyền tải ảnh lên.",
    );
  });
}

// Xoá vĩnh viễn đơn hàng
export async function deleteOrderCommand(input: unknown) {
  return runOrderResultAction("order.delete", () => deleteOrder(input));
}

// Thay đổi trạng thái đơn hàng
export async function transitionOrderStatusCommand(input: unknown) {
  return runOrderResultAction("order.transitionStatus", () => transitionOrderStatus(input));
}

// Cập nhật thông tin cơ bản
export async function updateBasicInfoCommand(input: unknown) {
  return runOrderResultAction("order.updateBasicInfo", () => updateBasicInfo(input));
}

// Lưu atomically các field thuộc scope giao hàng trên form chi tiết.
export async function updateDeliveryFromPanelCommand(input: unknown) {
  return runOrderResultAction("order.updateDeliveryFromPanel", () => updateDeliveryFromPanel(input));
}

// Cập nhật thông tin thanh toán
export async function updatePaymentCommand(input: unknown) {
  return runOrderResultAction("order.updatePayment", () => updatePayment(input));
}

// Private proof read: the query rechecks scoped order detail access server-side.
export async function getDeliveryEpodProofAction(input: unknown) {
  const { getDeliveryEpodProofCommand } = await import("./application/queries/getDeliveryEpodProof");
  return getDeliveryEpodProofCommand(input);
}

// Lưu nháp chữ ký khách hàng trước khi có ảnh sau khi giao.
export async function saveDeliveryEpodSignatureAction(input: unknown) {
  return runOrderResultAction("order.saveDeliveryEpodSignature", () => saveEpodSignature(input));
}

// Lưu cấu hình ẩn/hiện & thứ tự cột bảng /orders của người dùng hiện tại.
export async function saveOrdersTablePreferenceAction(input: unknown) {
  return runOrderResultAction("order.saveTablePreference", () => saveOrdersTablePreference(input));
}
