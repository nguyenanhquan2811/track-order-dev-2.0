import "server-only";

import { ZodError } from "zod";
import { AuthorizationError } from "@/modules/authz/server/guards";
import { OrderOperationError } from "../domain/types";

export interface OrderActionFailure {
  code: string;
  message: string;
}

export function toOrderActionFailure(error: unknown): OrderActionFailure {
  if (error instanceof OrderOperationError) {
    return { code: error.code, message: error.message };
  }
  if (error instanceof AuthorizationError) {
    return {
      code: error.code,
      message: error.code === "UNAUTHENTICATED"
        ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
        : "Bạn không có quyền thực hiện thao tác này trên đơn hàng.",
    };
  }
  if (error instanceof ZodError) {
    const firstMessage = error.issues[0]?.message;
    const message = firstMessage && !/invalid|required|expected|too (small|big)/i.test(firstMessage)
      ? firstMessage
      : "Thông tin chưa hợp lệ. Vui lòng kiểm tra lại.";
    return { code: "INVALID_INPUT", message };
  }
  return {
    code: "ORDER_OPERATION_FAILED",
    message: "Không thể hoàn tất thao tác với đơn hàng. Vui lòng thử lại sau.",
  };
}
