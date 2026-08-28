import { z } from "zod";

const positiveVndInteger = z.number().int().positive().max(9_999_999_999_999);
const nonNegativeVndInteger = z.number().int().nonnegative().max(9_999_999_999_999);

export const sepayWebhookV1Schema = z.object({
  id: z.number().int().positive(),
  gateway: z.string().min(1).max(100),
  transactionDate: z.string().min(1).max(64),
  accountNumber: z.string().min(1).max(100),
  code: z.string().max(100).nullable(),
  content: z.string().max(10_000),
  transferType: z.enum(["in", "out"]),
  transferAmount: positiveVndInteger,
  accumulated: nonNegativeVndInteger,
  subAccount: z.string().max(255).nullable().optional(),
  referenceCode: z.string().max(500),
  description: z.string().max(20_000),
}).passthrough();

export type SepayWebhookV1 = z.infer<typeof sepayWebhookV1Schema>;

export const sepayApiV2TransactionSchema = z.object({
  id: z.string().uuid(),
  transaction_date: z.string().min(1).max(64),
  account_number: z.string().min(1).max(100),
  va: z.string().max(255).nullable().optional(),
  amount_in: nonNegativeVndInteger,
  amount_out: nonNegativeVndInteger,
  accumulated: nonNegativeVndInteger,
  transaction_content: z.string().max(10_000),
  reference_number: z.string().max(500),
  code: z.string().max(100).nullable(),
  bank_brand_name: z.string().min(1).max(100),
  bank_account_id: z.string().uuid(),
  va_id: z.string().uuid().nullable().optional(),
  webhook_success: z.union([z.literal(0), z.literal(1), z.null()]),
  transfer_type: z.enum(["in", "out"]),
}).passthrough().superRefine((value, context) => {
  const selectedAmount = value.transfer_type === "in" ? value.amount_in : value.amount_out;
  if (selectedAmount <= 0) {
    context.addIssue({ code: "custom", path: [value.transfer_type === "in" ? "amount_in" : "amount_out"], message: "Số tiền giao dịch phải lớn hơn 0." });
  }
});

export const sepayApiV2ListSchema = z.object({
  status: z.literal("success"),
  data: z.array(sepayApiV2TransactionSchema),
  meta: z.object({
    pagination: z.object({
      total: z.number().int().nonnegative(),
      per_page: z.number().int().positive().max(100),
      current_page: z.number().int().positive(),
      last_page: z.number().int().positive(),
      has_more: z.boolean(),
    }),
  }),
}).passthrough();

export type SepayApiV2Transaction = z.infer<typeof sepayApiV2TransactionSchema>;
