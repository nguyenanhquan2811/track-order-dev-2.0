"use client";

import { getDeliveryEpodProofAction } from "@/modules/orders/actions";

export interface CachedEpodProof {
  orderCode: string;
  recipientName: string;
  recipientType: string;
  deliveredItems: unknown;
  signaturePng: string;
  capturedAt: string;
  actor: { name: string };
}

export type EpodProofCacheEntry =
  | { status: "found"; proof: CachedEpodProof; loadedAt: number }
  | { status: "missing"; loadedAt: number };

export type EpodProofFetchResult =
  | EpodProofCacheEntry
  | { status: "error"; message: string };

const proofCache = new Map<number, EpodProofCacheEntry>();
const inflightRequests = new Map<number, Promise<EpodProofFetchResult>>();
const requestVersions = new Map<number, number>();

function bumpVersion(orderId: number): number {
  const next = (requestVersions.get(orderId) ?? 0) + 1;
  requestVersions.set(orderId, next);
  return next;
}

export function getCachedEpodProof(orderId: number): EpodProofCacheEntry | null {
  if (typeof window === "undefined") return null;
  return proofCache.get(orderId) ?? null;
}

export function setCachedEpodProof(orderId: number, proof: CachedEpodProof): void {
  if (typeof window === "undefined") return;
  bumpVersion(orderId);
  inflightRequests.delete(orderId);
  proofCache.set(orderId, { status: "found", proof, loadedAt: Date.now() });
}

export function invalidateEpodProofCache(orderId: number): void {
  if (typeof window === "undefined") return;
  bumpVersion(orderId);
  inflightRequests.delete(orderId);
  proofCache.delete(orderId);
}

/**
 * Fetches ePOD proof via server action with per-order in-flight deduplication.
 * Caches definitive results (`found` / `NOT_FOUND`); never caches errors or `FORBIDDEN`.
 */
export async function fetchAndCacheEpodProof(
  orderId: number,
  options?: { force?: boolean },
): Promise<EpodProofFetchResult> {
  if (typeof window === "undefined") {
    return { status: "error", message: "Không thể tải bằng chứng." };
  }

  if (!options?.force) {
    const cached = proofCache.get(orderId);
    if (cached) return cached;
  }

  const inflight = inflightRequests.get(orderId);
  if (inflight && !options?.force) return inflight;

  const version = bumpVersion(orderId);
  const request = (async (): Promise<EpodProofFetchResult> => {
    try {
      const result = await getDeliveryEpodProofAction({ orderId });
      if (result.success) {
        const entry: EpodProofCacheEntry = {
          status: "found",
          proof: result.data as CachedEpodProof,
          loadedAt: Date.now(),
        };
        if (requestVersions.get(orderId) === version) {
          proofCache.set(orderId, entry);
        }
        return entry;
      }
      if (result.error.code === "NOT_FOUND") {
        const entry: EpodProofCacheEntry = {
          status: "missing",
          loadedAt: Date.now(),
        };
        if (requestVersions.get(orderId) === version) {
          proofCache.set(orderId, entry);
        }
        return entry;
      }
      return { status: "error", message: result.error.message };
    } catch {
      return { status: "error", message: "Không thể tải bằng chứng." };
    } finally {
      if (requestVersions.get(orderId) === version) {
        inflightRequests.delete(orderId);
      }
    }
  })();

  inflightRequests.set(orderId, request);
  return request;
}
