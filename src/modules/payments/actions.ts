"use server";

import { Prisma } from "@prisma/client";

import {
  createCompanyBankAccount,
  setCompanyBankAccountActive,
  setDefaultCompanyBankAccount,
  updatePaymentSettings,
} from "./application/settings";
import {
  approvePaymentManually,
  linkReviewCaseToOrder,
  PaymentOperationError,
  reconcileBankTransaction,
  rejectPaymentReview,
} from "./application/operations";
import { retryPaymentProviderRequest } from "./application/providerRequests";
import { withSuccessMessage } from "@/shared/types/actionResult";

function zodIssue(error: unknown): { path?: PropertyKey[]; message?: string } | null {
  if (!(error instanceof Error) || error.name !== "ZodError") return null;
  const issues = (error as Error & { issues?: Array<{ path?: PropertyKey[]; message?: string }> }).issues;
  return issues?.[0] ?? null;
}

function publicError(error: unknown): string {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return "Tài khoản ngân hàng này đã được thêm trước đó.";
  }
  const issue = zodIssue(error);
  if (issue) {
    const field = String(issue.path?.[0] ?? "");
    const messages: Record<string, string> = {
      bankBin: "BIN ngân hàng phải gồm đúng 6 chữ số.",
      bankCode: "Mã ngân hàng phải gồm 2–20 chữ cái, chữ số, dấu gạch ngang hoặc gạch dưới.",
      bankName: "Tên ngân hàng phải có từ 2 đến 100 ký tự.",
      accountNumber: "Số tài khoản phải có từ 4 đến 32 chữ cái hoặc chữ số.",
      accountName: "Tên chủ tài khoản phải có từ 2 đến 255 ký tự.",
      autoApprovalMaxAmount: "Ngưỡng tự động xác nhận phải là số tiền VND nguyên dương hợp lệ.",
      evidenceDelayMinutes: "Thời gian chờ ảnh xác nhận phải từ 0 đến 10.080 phút.",
      accountId: "Tài khoản ngân hàng được chọn không hợp lệ.",
      isActive: "Trạng thái hoạt động của tài khoản không hợp lệ.",
    };
    return messages[field] ?? "Dữ liệu cấu hình thanh toán không hợp lệ. Vui lòng kiểm tra các trường đã nhập.";
  }
  if (error instanceof Error && (
    error.message.includes("không tồn tại")
    || error.message.startsWith("Vui lòng chọn tài khoản")
  )) return error.message;
  return "Không thể cập nhật cấu hình thanh toán. Vui lòng thử lại.";
}

function operationError(error: unknown): string {
  if (error instanceof PaymentOperationError) return error.message;
  const issue = zodIssue(error);
  if (issue) {
    const field = String(issue.path?.[0] ?? "");
    const messages: Record<string, string> = {
      orderId: "Đơn hàng được chọn không hợp lệ.",
      paymentIntentId: "Yêu cầu thanh toán được chọn không hợp lệ.",
      transactionIds: "Danh sách giao dịch được chọn không hợp lệ hoặc vượt quá 20 giao dịch.",
      transactionId: "Giao dịch được chọn không hợp lệ.",
      reviewCaseId: "Trường hợp cần kiểm tra được chọn không hợp lệ.",
      orderCode: "Mã đơn hàng phải có dạng BH và từ 3 đến 5 chữ số.",
      version: "Dữ liệu đơn hàng đã cũ. Vui lòng tải lại trang.",
      status: "Trạng thái đối soát được chọn không hợp lệ.",
      note: issue.message?.startsWith("Vui lòng")
        ? issue.message
        : "Ghi chú không hợp lệ hoặc dài quá 1.000 ký tự.",
    };
    return messages[field] ?? "Thông tin thao tác không hợp lệ. Vui lòng kiểm tra và thử lại.";
  }
  return "Không thể hoàn tất thao tác thanh toán. Vui lòng thử lại.";
}

async function runPaymentAction<T extends { success: boolean }>(
  action: () => Promise<T>,
  successMessage: string,
  toError: (error: unknown) => string,
) {
  try {
    return withSuccessMessage(await action(), successMessage);
  } catch (error) {
    return { success: false as const, error: toError(error) };
  }
}

export async function createCompanyBankAccountAction(input: unknown) {
  return runPaymentAction(
    () => createCompanyBankAccount(input),
    "Thêm tài khoản ngân hàng thành công.",
    publicError,
  );
}

export async function setDefaultCompanyBankAccountAction(accountId: number) {
  return runPaymentAction(
    () => setDefaultCompanyBankAccount(accountId),
    "Cập nhật tài khoản mặc định thành công.",
    publicError,
  );
}

export async function setCompanyBankAccountActiveAction(accountId: number, isActive: boolean) {
  return runPaymentAction(
    () => setCompanyBankAccountActive({ accountId, isActive }),
    "Cập nhật trạng thái tài khoản ngân hàng thành công.",
    publicError,
  );
}

export async function updatePaymentSettingsAction(input: unknown) {
  return runPaymentAction(
    () => updatePaymentSettings(input),
    "Cập nhật cấu hình thanh toán thành công.",
    publicError,
  );
}

export async function approvePaymentManuallyAction(input: unknown) {
  return runPaymentAction(
    () => approvePaymentManually(input),
    "Duyệt thanh toán thành công.",
    operationError,
  );
}

export async function rejectPaymentReviewAction(input: unknown) {
  return runPaymentAction(
    () => rejectPaymentReview(input),
    "Từ chối thanh toán thành công.",
    operationError,
  );
}

export async function reconcileBankTransactionAction(input: unknown) {
  return runPaymentAction(
    () => reconcileBankTransaction(input),
    "Đối soát giao dịch thành công.",
    operationError,
  );
}

export async function linkReviewCaseToOrderAction(input: unknown) {
  return runPaymentAction(
    () => linkReviewCaseToOrder(input),
    "Liên kết giao dịch với đơn hàng thành công.",
    operationError,
  );
}

export async function retryPaymentProviderRequestAction(paymentIntentId: number) {
  return runPaymentAction(
    () => retryPaymentProviderRequest(paymentIntentId),
    "Tạo lại mã thanh toán thành công.",
    (error) => error instanceof Error ? error.message : "Không thể thử tạo lại mã thanh toán.",
  );
}
