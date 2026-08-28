import { z } from "zod";

export const MAX_VND_AMOUNT = BigInt("9999999999999");
export const MAX_VND_AMOUNT_STRING = MAX_VND_AMOUNT.toString();

export const vndAmountStringSchema = z
  .string()
  .regex(/^[1-9][0-9]{0,12}$/, "Số tiền phải là chuỗi số nguyên dương, tối đa 13 chữ số")
  .refine((value) => BigInt(value) <= MAX_VND_AMOUNT, "Số tiền vượt giới hạn VND");

export const nullableVndAmountStringSchema = z.union([
  vndAmountStringSchema,
  z.null(),
]);

export function parseVndAmount(value: unknown): bigint {
  return BigInt(vndAmountStringSchema.parse(value));
}

export function serializeVndAmount(value: bigint): string {
  if (value <= BigInt(0) || value > MAX_VND_AMOUNT) {
    throw new Error("Số tiền VND nằm ngoài giới hạn được hỗ trợ.");
  }
  return value.toString();
}
