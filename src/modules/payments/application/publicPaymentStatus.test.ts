import { describe, expect, it } from "vitest";
import { arePublicPaymentUpdatesComplete, resolvePublicStatus } from "./getPublicPaymentSnapshot";

describe("trạng thái thanh toán công khai", () => {
  it("ưu tiên trạng thái hủy, tiền mặt và đã thanh toán", () => {
    expect(resolvePublicStatus({ orderStatus: "CANCELLED", paymentStatus: "PAID", hasOpenReview: true })).toBe("CANCELLED");
    expect(resolvePublicStatus({ orderStatus: "CREATED", paymentStatus: "PAID", hasOpenReview: true })).toBe("PAID");
    expect(resolvePublicStatus({ orderStatus: "CREATED", paymentStatus: "CASH", hasOpenReview: false })).toBe("CASH");
  });

  it("không lộ enum nội bộ và biểu diễn review bằng trạng thái xác minh", () => {
    expect(resolvePublicStatus({ orderStatus: "CREATED", paymentStatus: "NOT_CONFIRMED", hasOpenReview: true })).toBe("VERIFYING");
    expect(resolvePublicStatus({ orderStatus: "CREATED", paymentStatus: "AWAIT_APPROVAL", hasOpenReview: false })).toBe("AWAIT_APPROVAL");
  });

  it("phân biệt QR payOS đang chuẩn bị và lỗi provisioning", () => {
    expect(resolvePublicStatus({
      orderStatus: "CREATED",
      paymentStatus: "NOT_CONFIRMED",
      hasOpenReview: false,
      requiresProviderRequest: true,
      providerRequestStatus: "PENDING",
    })).toBe("PREPARING_QR");
    expect(resolvePublicStatus({
      orderStatus: "CREATED",
      paymentStatus: "NOT_CONFIRMED",
      hasOpenReview: false,
      requiresProviderRequest: true,
      providerRequestStatus: "FAILED",
    })).toBe("QR_ERROR");
  });

  it("chỉ dừng cập nhật ở trạng thái payment terminal", () => {
    expect(arePublicPaymentUpdatesComplete("PAID")).toBe(true);
    expect(arePublicPaymentUpdatesComplete("CASH")).toBe(true);
    expect(arePublicPaymentUpdatesComplete("CANCELLED")).toBe(true);
    expect(arePublicPaymentUpdatesComplete("NOT_CONFIRMED")).toBe(false);
    expect(arePublicPaymentUpdatesComplete("AWAIT_APPROVAL")).toBe(false);
    expect(arePublicPaymentUpdatesComplete("VERIFYING")).toBe(false);
  });
});
