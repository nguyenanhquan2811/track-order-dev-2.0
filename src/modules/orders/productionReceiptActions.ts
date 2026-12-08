"use server";

import { withCommandTimer } from "@/infrastructure/commandTimer";
import { orderErrors, orderResult } from "./domain/types";
import { advanceProductionCommand } from "./application/commands/production/commands";
import { discardProductionReceipt, finalizeProductionReceipt, getProductionReceiptStatus, issueProductionReceipt } from "./application/commands/production/receipt/commands";
import { receiptSnapshotSchema } from "./application/commands/production/receipt/input";
import { consumeReceiptEvidence } from "./application/commands/production/receipt/repository";

export async function issueProductionReceiptAction(input: unknown) {
  return withCommandTimer("production.receipt.issue", () => issueProductionReceipt(input));
}

export async function finalizeProductionReceiptAction(input: unknown) {
  return withCommandTimer("production.receipt.finalize", () => finalizeProductionReceipt(input));
}

export async function getProductionReceiptStatusAction(input: unknown) {
  return withCommandTimer("production.receipt.status", () => getProductionReceiptStatus(input));
}

export async function discardProductionReceiptAction(input: unknown) {
  return withCommandTimer("production.receipt.discard", () => discardProductionReceipt(input));
}

export async function confirmProductionReceiptAction(input: unknown) {
  const parsed = receiptSnapshotSchema.safeParse(input);
  if (!parsed.success) return orderResult.failure(orderErrors.invalidInput());
  return withCommandTimer("production.receipt.confirm", () => advanceProductionCommand(
    { ...parsed.data, action: "CONFIRM_WAREHOUSE_RECEIPT" },
    consumeReceiptEvidence,
  ));
}
