import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const mocks = vi.hoisted(() => ({
  createAccount: vi.fn(),
  updateSettings: vi.fn(),
  setDefault: vi.fn(),
  setActive: vi.fn(),
  approve: vi.fn(),
  reject: vi.fn(),
  reconcile: vi.fn(),
  link: vi.fn(),
}));

vi.mock("./application/settings", () => ({
  createCompanyBankAccount: mocks.createAccount,
  updatePaymentSettings: mocks.updateSettings,
  setDefaultCompanyBankAccount: mocks.setDefault,
  setCompanyBankAccountActive: mocks.setActive,
}));
vi.mock("./application/operations", () => ({
  approvePaymentManually: mocks.approve,
  rejectPaymentReview: mocks.reject,
  reconcileBankTransaction: mocks.reconcile,
  linkReviewCaseToOrder: mocks.link,
  PaymentOperationError: class PaymentOperationError extends Error {},
}));
vi.mock("./application/providerRequests", () => ({ retryPaymentProviderRequest: vi.fn() }));

import {
  approvePaymentManuallyAction,
  createCompanyBankAccountAction,
} from "./actions";

describe("thông báo lỗi action thanh toán", () => {
  beforeEach(() => vi.clearAllMocks());

  it("đổi lỗi validation mặc định thành hướng dẫn tiếng Việt theo trường", async () => {
    let validationError: unknown;
    try {
      z.object({ bankName: z.string().min(2) }).parse({ bankName: "" });
    } catch (error) {
      validationError = error;
    }
    mocks.createAccount.mockRejectedValue(validationError);

    await expect(createCompanyBankAccountAction({})).resolves.toEqual({
      success: false,
      error: "Tên ngân hàng phải có từ 2 đến 100 ký tự.",
    });
  });

  it("không đưa lỗi kỹ thuật từ thao tác kế toán ra giao diện", async () => {
    mocks.approve.mockRejectedValue(new Error("duplicate key value violates unique constraint"));
    await expect(approvePaymentManuallyAction({})).resolves.toEqual({
      success: false,
      error: "Không thể hoàn tất thao tác thanh toán. Vui lòng thử lại.",
    });
  });
});
