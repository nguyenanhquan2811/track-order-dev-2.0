import { PAYMENT_CODE_PATTERN } from "../../domain/matching";
import type { CanonicalProviderTransaction } from "../types";
import type { PayOsPaymentLink, PayOsWebhookData } from "./schema";

function toIso8601(value: string): string {
  const normalized = /(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(value)
    ? value
    : `${value.replace(" ", "T")}+07:00`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) throw new Error("Thời gian giao dịch payOS không hợp lệ.");
  return date.toISOString();
}

export function normalizePayOsDescription(value: string): string | null {
  const code = value.trim().toUpperCase();
  return PAYMENT_CODE_PATTERN.test(code) ? code : null;
}

export function normalizePayOsWebhook(data: PayOsWebhookData): CanonicalProviderTransaction {
  return {
    provider: "PAYOS",
    identifier: {
      namespace: "PAYOS_REFERENCE",
      externalId: `${data.paymentLinkId}:${data.reference}`,
    },
    direction: "IN",
    destinationAccount: data.accountNumber,
    amount: String(data.amount),
    occurredAt: toIso8601(data.transactionDateTime),
    content: data.description,
    bankReference: data.reference,
    paymentCode: normalizePayOsDescription(data.description),
    providerPaymentId: data.paymentLinkId,
    providerOrderCode: String(data.orderCode),
    bankBrandName: "payOS",
  };
}

export function normalizePayOsPaymentLinkTransactions(
  paymentLink: PayOsPaymentLink,
): CanonicalProviderTransaction[] {
  return paymentLink.transactions.map((transaction) => normalizePayOsWebhook({
    orderCode: paymentLink.orderCode,
    amount: transaction.amount,
    description: transaction.description,
    accountNumber: transaction.accountNumber,
    reference: transaction.reference,
    transactionDateTime: transaction.transactionDateTime,
    currency: "VND",
    paymentLinkId: paymentLink.id,
    code: "00",
    desc: "Thành công",
    counterAccountBankId: transaction.counterAccountBankId,
    counterAccountBankName: transaction.counterAccountBankName,
    counterAccountName: transaction.counterAccountName,
    counterAccountNumber: transaction.counterAccountNumber,
    virtualAccountName: transaction.virtualAccountName,
    virtualAccountNumber: transaction.virtualAccountNumber,
  }));
}

export function isPayOsWebhookRegistrationProbe(data: PayOsWebhookData): boolean {
  return data.orderCode === 123
    && data.amount === 3000
    && data.description === "VQRIO123";
}
