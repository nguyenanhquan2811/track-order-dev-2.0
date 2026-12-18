import { z } from "zod";

const positiveSafeInteger = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const nullableText = z.string().max(500).nullable().optional();

export const payOsWebhookDataSchema = z.object({
  orderCode: positiveSafeInteger,
  amount: positiveSafeInteger,
  description: z.string().min(1).max(10_000),
  accountNumber: z.string().min(1).max(100),
  reference: z.string().min(1).max(500),
  transactionDateTime: z.string().min(1).max(64),
  currency: z.literal("VND"),
  paymentLinkId: z.string().min(1).max(100),
  code: z.string().min(1).max(20),
  desc: z.string().max(500),
  counterAccountBankId: nullableText,
  counterAccountBankName: nullableText,
  counterAccountName: nullableText,
  counterAccountNumber: nullableText,
  virtualAccountName: nullableText,
  virtualAccountNumber: nullableText,
}).passthrough();

export const payOsWebhookSchema = z.object({
  code: z.string().min(1).max(20),
  desc: z.string().max(500),
  success: z.boolean().optional(),
  data: payOsWebhookDataSchema,
  signature: z.string().regex(/^[a-fA-F0-9]{64}$/),
}).passthrough();

export const payOsCreateResponseSchema = z.object({
  bin: z.string().min(1).max(20),
  accountNumber: z.string().min(1).max(100),
  accountName: z.string().min(1).max(255),
  amount: positiveSafeInteger,
  description: z.string().min(1).max(10_000),
  orderCode: positiveSafeInteger,
  currency: z.literal("VND"),
  paymentLinkId: z.string().min(1).max(100),
  status: z.enum(["PENDING", "CANCELLED", "UNDERPAID", "PAID", "EXPIRED", "PROCESSING", "FAILED"]),
  // Treat null as absent because this provider field is optional and the app
  // does not use it to make payment-state decisions.
  expiredAt: z.number().int().nullable().optional(),
  checkoutUrl: z.string().url(),
  qrCode: z.string().min(1).max(10_000),
});

export const payOsPaymentLinkSchema = z.object({
  id: z.string().min(1).max(100),
  orderCode: positiveSafeInteger,
  amount: positiveSafeInteger,
  amountPaid: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  amountRemaining: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  status: z.enum(["PENDING", "CANCELLED", "UNDERPAID", "PAID", "EXPIRED", "PROCESSING", "FAILED"]),
  createdAt: z.string().min(1).max(64),
  transactions: z.array(z.object({
    reference: z.string().min(1).max(500),
    amount: positiveSafeInteger,
    accountNumber: z.string().min(1).max(100),
    description: z.string().min(1).max(10_000),
    transactionDateTime: z.string().min(1).max(64),
    virtualAccountName: nullableText,
    virtualAccountNumber: nullableText,
    counterAccountBankId: nullableText,
    counterAccountBankName: nullableText,
    counterAccountName: nullableText,
    counterAccountNumber: nullableText,
  }).passthrough()),
  // Pending links may omit cancellation metadata entirely.
  cancellationReason: z.string().nullable().optional(),
  canceledAt: z.string().nullable().optional(),
}).passthrough();

export type PayOsWebhook = z.infer<typeof payOsWebhookSchema>;
export type PayOsWebhookData = z.infer<typeof payOsWebhookDataSchema>;
export type PayOsCreateResponse = z.infer<typeof payOsCreateResponseSchema>;
export type PayOsPaymentLink = z.infer<typeof payOsPaymentLinkSchema>;
