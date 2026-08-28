import type { CanonicalProviderTransaction } from "../types";
import type { SepayApiV2Transaction, SepayWebhookV1 } from "./schema";

export type { CanonicalProviderTransaction } from "../types";

function toIso8601(value: string): string {
  const candidate = /(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(value)
    ? value
    : `${value.replace(" ", "T")}+07:00`;
  const date = new Date(candidate);
  if (Number.isNaN(date.getTime())) throw new Error("Thời gian giao dịch SePay không hợp lệ.");
  return date.toISOString();
}

export function normalizeSepayWebhook(payload: SepayWebhookV1): CanonicalProviderTransaction {
  return {
    provider: "SEPAY",
    identifier: { namespace: "SEPAY_WEBHOOK_ID", externalId: String(payload.id) },
    direction: payload.transferType === "in" ? "IN" : "OUT",
    destinationAccount: payload.accountNumber,
    amount: String(payload.transferAmount),
    occurredAt: toIso8601(payload.transactionDate),
    content: payload.content,
    bankReference: payload.referenceCode || null,
    paymentCode: payload.code,
    providerPaymentId: null,
    providerOrderCode: null,
    bankBrandName: payload.gateway,
  };
}

export function normalizeSepayApiV2(payload: SepayApiV2Transaction): CanonicalProviderTransaction {
  const amount = payload.transfer_type === "in" ? payload.amount_in : payload.amount_out;
  return {
    provider: "SEPAY",
    identifier: { namespace: "SEPAY_API_V2_ID", externalId: payload.id },
    direction: payload.transfer_type === "in" ? "IN" : "OUT",
    destinationAccount: payload.account_number,
    amount: String(amount),
    occurredAt: toIso8601(payload.transaction_date),
    content: payload.transaction_content,
    bankReference: payload.reference_number || null,
    paymentCode: payload.code,
    providerPaymentId: null,
    providerOrderCode: null,
    bankBrandName: payload.bank_brand_name,
  };
}
