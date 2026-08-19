import "server-only";

import { ZodError } from "zod";
import { AuthorizationError } from "@/modules/authz/server/guards";
import { OrderOperationError } from "../domain/types";

export function toOrderActionError(error: unknown): OrderOperationError {
  if (error instanceof OrderOperationError) return error;
  if (error instanceof AuthorizationError) {
    return new OrderOperationError(
      error.code === "UNAUTHENTICATED"
        ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
        : "Bạn không có quyền thực hiện thao tác này trên đơn hàng.",
      error.code,
    );
  }
  if (error instanceof ZodError) {
    const firstMessage = error.issues[0]?.message;
    const message = firstMessage && !/invalid|required|expected|too (small|big)/i.test(firstMessage)
      ? firstMessage
      : "Thông tin đơn hàng không hợp lệ. Vui lòng kiểm tra lại các trường bắt buộc.";
    return new OrderOperationError(message, "INVALID_INPUT");
  }
  return new OrderOperationError("Không thể hoàn tất thao tác với đơn hàng. Vui lòng thử lại sau.");
}
