import { vndAmountStringSchema } from "../domain/amount";
import { PAYMENT_CODE_PATTERN } from "../domain/matching";

export interface VietQrIntentSnapshot {
  bankBin: string;
  accountNumber: string;
  accountName: string;
  expectedAmount: string;
  paymentCode: string;
}

const SAFE_PATH_SEGMENT = /^[A-Za-z0-9_-]+$/;

function assertPathSegment(value: string, label: string): string {
  const normalized = value.trim();
  if (!SAFE_PATH_SEGMENT.test(normalized)) throw new Error(`${label} chứa ký tự không được hỗ trợ.`);
  return normalized;
}

export function buildVietQrQuickLink(
  snapshot: VietQrIntentSnapshot,
  templateId = "compact2",
): string {
  const bankBin = assertPathSegment(snapshot.bankBin, "Mã BIN ngân hàng");
  const accountNumber = assertPathSegment(snapshot.accountNumber, "Số tài khoản");
  const template = assertPathSegment(templateId, "Mẫu VietQR");
  const amount = vndAmountStringSchema.parse(snapshot.expectedAmount);
  const paymentCode = snapshot.paymentCode.trim().toUpperCase();
  if (!PAYMENT_CODE_PATTERN.test(paymentCode)) throw new Error("Mã thanh toán không hợp lệ.");
  const url = new URL(`https://img.vietqr.io/image/${bankBin}-${accountNumber}-${template}.png`);
  url.searchParams.set("amount", amount);
  url.searchParams.set("addInfo", paymentCode);
  url.searchParams.set("accountName", snapshot.accountName.trim());
  return url.toString();
}
