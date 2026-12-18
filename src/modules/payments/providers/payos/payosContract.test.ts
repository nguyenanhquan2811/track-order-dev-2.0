import { APIError, InvalidSignatureError, PayOS } from "@payos/node";
import { describe, expect, it, vi } from "vitest";
import { SdkPayOsGateway } from "./client";
import { normalizePayOsWebhook } from "./normalize";
import { payOsCreateResponseSchema, payOsPaymentLinkSchema, payOsWebhookSchema } from "./schema";

const checksumKey = "1a54716c8f0efb2744fb28b6e38b25da7f67a925d98bc1c18bd8faaecadd7675";
const data = {
  orderCode: 42,
  amount: 500000,
  description: "BH12345",
  accountNumber: "1017588888",
  reference: "FT260828000001",
  transactionDateTime: "2026-08-28 18:00:00",
  currency: "VND" as const,
  paymentLinkId: "124c33293c434a85be5b7f8761a27a07",
  code: "00",
  desc: "Thành công",
  counterAccountBankId: "",
  counterAccountBankName: "",
  counterAccountName: "",
  counterAccountNumber: "",
  virtualAccountName: "",
  virtualAccountNumber: "",
};

function sdk() {
  return new PayOS({ clientId: "client", apiKey: "key", checksumKey, logLevel: "off" });
}

describe("payOS provider contract", () => {
  it("verifies a signed webhook and normalizes stable correlation keys", async () => {
    const client = sdk();
    const signature = await client.crypto.createSignatureFromObj(data, checksumKey);
    const gateway = new SdkPayOsGateway(client);
    const verified = await gateway.verifyWebhook(payOsWebhookSchema.parse({
      code: "00",
      desc: "success",
      success: true,
      data,
      signature,
    }));
    expect(normalizePayOsWebhook(verified)).toMatchObject({
      provider: "PAYOS",
      identifier: {
        namespace: "PAYOS_REFERENCE",
        externalId: `${data.paymentLinkId}:${data.reference}`,
      },
      providerPaymentId: data.paymentLinkId,
      providerOrderCode: "42",
      paymentCode: "BH12345",
      amount: "500000",
    });
  });

  it("fails closed when signed payment data is modified", async () => {
    const client = sdk();
    const signature = await client.crypto.createSignatureFromObj(data, checksumKey);
    const gateway = new SdkPayOsGateway(client);
    await expect(gateway.verifyWebhook({
      code: "00",
      desc: "success",
      success: true,
      data: { ...data, amount: data.amount + 1 },
      signature,
    })).rejects.toMatchObject({ retryable: false });
  });

  it("preserves safe payOS status, code, and description for operator diagnostics", async () => {
    const client = {
      paymentRequests: {
        create: vi.fn().mockRejectedValue(new APIError(
          401,
          { code: "20", desc: "  Sai thông tin xác thực\ncho kênh thanh toán  " },
          undefined,
          new Headers(),
        )),
      },
    } as unknown as PayOS;

    await expect(new SdkPayOsGateway(client).createPaymentRequest({
      orderCode: 42,
      amount: 500000,
      description: "BH12345",
      returnUrl: "https://app.test/return",
      cancelUrl: "https://app.test/cancel",
    })).rejects.toMatchObject({
      message: "Yêu cầu tới payOS thất bại (HTTP 401, mã 20): Sai thông tin xác thực cho kênh thanh toán.",
      retryable: false,
      status: 401,
    });
  });

  it("reports response-signature failures without exposing provider internals", async () => {
    const client = {
      paymentRequests: {
        create: vi.fn().mockRejectedValue(new InvalidSignatureError("raw SDK detail")),
      },
    } as unknown as PayOS;

    await expect(new SdkPayOsGateway(client).createPaymentRequest({
      orderCode: 42,
      amount: 500000,
      description: "BH12345",
      returnUrl: "https://app.test/return",
      cancelUrl: "https://app.test/cancel",
    })).rejects.toMatchObject({
      message: "Không thể xác minh chữ ký dữ liệu payOS trả về.",
      retryable: false,
      status: null,
    });
  });

  it("accepts nullable expiry and omitted cancellation metadata from payOS", () => {
    expect(payOsCreateResponseSchema.parse({
      bin: "970422",
      accountNumber: "1017588888",
      accountName: "CONG TY TEST",
      amount: 500000,
      description: "BH12345",
      orderCode: 42,
      currency: "VND",
      paymentLinkId: "124c33293c434a85be5b7f8761a27a07",
      status: "PENDING",
      expiredAt: null,
      checkoutUrl: "https://pay.payos.vn/web/124c33293c434a85be5b7f8761a27a07",
      qrCode: "0002010102123857",
    })).toMatchObject({ expiredAt: null });

    expect(payOsPaymentLinkSchema.parse({
      id: "124c33293c434a85be5b7f8761a27a07",
      orderCode: 42,
      amount: 500000,
      amountPaid: 0,
      amountRemaining: 500000,
      status: "PENDING",
      createdAt: "2026-09-04T14:46:00.000Z",
      transactions: [],
    })).not.toHaveProperty("cancellationReason");
  });

  it("identifies the invalid response field without exposing its value", async () => {
    const client = {
      paymentRequests: {
        create: vi.fn().mockResolvedValue({
          bin: "970422",
          accountNumber: "1017588888",
          accountName: null,
          amount: 500000,
          description: "BH12345",
          orderCode: 42,
          currency: "VND",
          paymentLinkId: "124c33293c434a85be5b7f8761a27a07",
          status: "PENDING",
          checkoutUrl: "https://pay.payos.vn/web/124c33293c434a85be5b7f8761a27a07",
          qrCode: "0002010102123857",
        }),
      },
    } as unknown as PayOS;

    await expect(new SdkPayOsGateway(client).createPaymentRequest({
      orderCode: 42,
      amount: 500000,
      description: "BH12345",
      returnUrl: "https://app.test/return",
      cancelUrl: "https://app.test/cancel",
    })).rejects.toMatchObject({
      message: expect.stringContaining("accountName: Invalid input: expected string, received null"),
      retryable: false,
    });
  });
});
