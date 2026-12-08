"use client";

import { getSupabaseBrowser } from "@/lib/supabaseBrowserClient";
import { finalizeProductionReceiptAction, issueProductionReceiptAction } from "../productionReceiptActions";
import { orderErrors, orderResult, type OrderOperationResult } from "../domain/types";
import type { ReceiptKind, ReceiptProof, ReceiptSnapshot } from "../application/commands/production/receipt/input";

export type ReceiptUploadPhase = "issuing" | "uploading" | "verifying";

/** Only a persisted VERIFIED proof may unlock the UI confirmation affordance. */
export async function uploadProductionReceipt(
  snapshot: ReceiptSnapshot,
  kind: ReceiptKind,
  file: File,
  onPhase?: (phase: ReceiptUploadPhase) => void,
): Promise<OrderOperationResult<ReceiptProof>> {
  try {
    onPhase?.("issuing");
    const issue = await issueProductionReceiptAction({ ...snapshot, kind, mimeType: file.type, sizeBytes: file.size });
    if (!issue.success) return issue;
    const { evidenceId, bucket, path, token } = issue.data;
    onPhase?.("uploading");
    // Even if the browser loses the upload acknowledgement, storage may have
    // accepted the file. Do not delete it; the server can still verify it.
    try {
      await getSupabaseBrowser().storage.from(bucket).uploadToSignedUrl(path, token, file, {
        upsert: false, cacheControl: "0", contentType: file.type,
      });
    } catch { /* verification determines recovery */ }
    onPhase?.("verifying");
    return await finalizeProductionReceiptAction({ ...snapshot, evidenceId });
  } catch {
    return orderResult.failure(orderErrors.uploadServiceUnavailable());
  }
}
