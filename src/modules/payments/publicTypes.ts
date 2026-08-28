export type PublicPaymentStatus =
  | "UNAVAILABLE"
  | "NOT_CONFIRMED"
  | "PREPARING_QR"
  | "QR_ERROR"
  | "VERIFYING"
  | "AWAIT_APPROVAL"
  | "PAID"
  | "CASH"
  | "CANCELLED";

export interface PublicPaymentSnapshot {
  available: boolean;
  updatesComplete: boolean;
  status: PublicPaymentStatus;
  statusLabel: string;
  amount: string | null;
  currency: "VND" | null;
  bank: {
    bankName: string;
    accountNumber: string;
    accountName: string;
    paymentCode: string;
  } | null;
  qrUrl: string | null;
  evidence: {
    enabled: boolean;
    submitted: boolean;
    availableAt: string | null;
  };
  updatedAt: string;
}
