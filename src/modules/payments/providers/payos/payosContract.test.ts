import { PayOS } from "@payos/node";
import { describe, expect, it } from "vitest";
import { SdkPayOsGateway } from "./client";
import { normalizePayOsWebhook } from "./normalize";
import { payOsWebhookSchema } from "./schema";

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
});

