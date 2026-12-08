import { z } from "zod";
import { MAX_FILE_SIZE_BYTES } from "../../photo/validateUpload";

export const RECEIPT_BUCKET = "production-receipts";
export const RECEIPT_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const RECEIPT_KINDS = ["GOODS", "DELIVERY_NOTE"] as const;
export const RECEIPT_MAX_BYTES = MAX_FILE_SIZE_BYTES;
const positive = z.number().int().positive().max(2_147_483_647);
const version = z.number().int().min(0).max(2_147_483_647);
const caseId = z.string().regex(/^c[0-9a-z]{24,29}$/);
const evidenceId = z.string().regex(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);

export const receiptSnapshotSchema = z.object({
  orderId: positive,
  orderVersion: version,
  case: z.object({ caseId, cycle: positive, caseVersion: version }).strict(),
}).strict();
export const issueReceiptSchema = receiptSnapshotSchema.extend({
  kind: z.enum(RECEIPT_KINDS), mimeType: z.enum(RECEIPT_MIME_TYPES),
  sizeBytes: positive.max(RECEIPT_MAX_BYTES),
}).strict();
export const receiptEvidenceSchema = receiptSnapshotSchema.extend({ evidenceId }).strict();
export type ReceiptSnapshot = z.infer<typeof receiptSnapshotSchema>;
export type IssueReceiptInput = z.infer<typeof issueReceiptSchema>;
export type ReceiptMimeType = typeof RECEIPT_MIME_TYPES[number];
export type ReceiptKind = typeof RECEIPT_KINDS[number];
export type ReceiptProof = { evidenceId: string; kind: ReceiptKind; status: "VERIFIED" };
export type ReceiptBinding = ReceiptSnapshot["case"] & Pick<ReceiptSnapshot, "orderVersion" | "orderId"> & { actorId: number };

export type ReceiptObject = Pick<ReceiptBinding, "orderId" | "caseId" | "cycle" | "actorId"> & {
  evidenceId: string; kind: ReceiptKind;
};

// Never use a filename or submitted path. Validate even DB-originated values
// before calling a privileged Storage API (including background deletion).
export function receiptObjectPath(value: ReceiptObject): string {
  if (!positive.safeParse(value.orderId).success || !positive.safeParse(value.cycle).success ||
    !positive.safeParse(value.actorId).success || !caseId.safeParse(value.caseId).success ||
    !evidenceId.safeParse(value.evidenceId).success || !RECEIPT_KINDS.includes(value.kind)) {
    throw new Error("INVALID_RECEIPT_OBJECT_IDENTITY");
  }
  return `receipts/${value.orderId}/${value.caseId}/${value.cycle}/${value.actorId}/${value.kind}/${value.evidenceId}`;
}
