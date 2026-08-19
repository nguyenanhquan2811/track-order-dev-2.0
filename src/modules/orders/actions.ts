"use server";

import { withCommandTimer } from "@/infrastructure/commandTimer";
import { assignDriverCommand as assignDriver } from "./application/commands/assignDriver";
import { createOrderCommand as createOrder } from "./application/commands/createOrder";
import { deletePhotoCommand as deletePhoto } from "./application/commands/deletePhoto";
import { discardUploadsCommand as discardUploads } from "./application/commands/discardUploads";
import { finalizeUploadsCommand as finalizeUploads } from "./application/commands/finalizeUploads";
import { issueUploadUrlCommand as issueUploadUrl } from "./application/commands/issueUploadUrl";
import { softDeleteOrderCommand as softDeleteOrder } from "./application/commands/softDeleteOrder";
import { transitionOrderStatusCommand as transitionOrderStatus } from "./application/commands/transitionOrderStatus";
import { updateBasicInfoCommand as updateBasicInfo } from "./application/commands/updateBasicInfo";
import { updateDeliveryInfoCommand as updateDeliveryInfo } from "./application/commands/updateDeliveryInfo";
import { updatePaymentCommand as updatePayment } from "./application/commands/updatePayment";
import { toOrderActionError } from "./application/orderActionError";

async function runOrderAction<T>(commandName: string, command: () => Promise<T>): Promise<T> {
  try {
    return await withCommandTimer(commandName, command);
  } catch (error) {
    throw toOrderActionError(error);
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

// Xoá mềm đơn hàng
export async function softDeleteOrderCommand(input: unknown) {
  return runOrderAction("order.softDelete", () => softDeleteOrder(input));
}

// Thay đổi trạng thái đơn hàng
export async function transitionOrderStatusCommand(input: unknown) {
  return runOrderAction("order.transitionStatus", () => transitionOrderStatus(input));
}

// Cập nhật thông tin cơ bản
export async function updateBasicInfoCommand(input: unknown) {
  return runOrderAction("order.updateBasicInfo", () => updateBasicInfo(input));
}

// Cập nhật thông tin giao hàng
export async function updateDeliveryInfoCommand(input: unknown) {
  return runOrderAction("order.updateDeliveryInfo", () => updateDeliveryInfo(input));
}

// Cập nhật thông tin thanh toán
export async function updatePaymentCommand(input: unknown) {
  return runOrderAction("order.updatePayment", () => updatePayment(input));
}
