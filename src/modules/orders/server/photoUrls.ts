import "server-only";

import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { orderErrors, orderResult } from "../domain/types";
import { runOrderOperation } from "../application/runOrderOperation";

const INTERNAL_URL_TTL_SECONDS = 60 * 60;
const PUBLIC_URL_TTL_SECONDS = 15 * 60;

async function issueUrl(path: string, ttlSeconds: number) {
  const expiresAt = Date.now() + ttlSeconds * 1000;
  const { data, error } = await supabaseAdmin.storage.from("photos").createSignedUrl(path, ttlSeconds);
  if (error || !data?.signedUrl) throw orderErrors.uploadServiceUnavailable();
  return { url: data.signedUrl, expiresAt };
}

// Cache only the bearer URL, never the caller's authorization or photo membership.
// Both internal and public callers must authorize the current DB row first.
const cachedUrl = (path: string, ttl: number) => unstable_cache(
  issueUrl, ["order-photo-url-v1"], { revalidate: ttl - 120 },
)(path, ttl);

async function signedUrl(path: string, maximumExpiresAt?: Date | null) {
  const ttl = maximumExpiresAt !== undefined ? PUBLIC_URL_TTL_SECONDS : INTERNAL_URL_TTL_SECONDS;
  const remaining = maximumExpiresAt
    ? Math.floor((maximumExpiresAt.getTime() - Date.now()) / 1000)
    : ttl;
  if (remaining <= 0) throw orderErrors.forbidden();
  if (/^https?:\/\//i.test(path)) return path;
  if (remaining < ttl) return (await issueUrl(path, remaining)).url;
  const cached = await cachedUrl(path, ttl);
  // A Data Cache stale hit can be arbitrarily old after an idle period.
  if (cached.expiresAt > Date.now() + 60_000 &&
      (!maximumExpiresAt || cached.expiresAt <= maximumExpiresAt.getTime())) return cached.url;
  return (await issueUrl(path, Math.min(ttl, remaining))).url;
}

export async function signPhotoPaths<T extends { filePath: string; thumbnailPath?: string | null }>(
  photos: T[],
  maximumExpiresAt?: Date | null,
) {
  return runOrderOperation("order.signPhotoPaths", async () => {
    const signedPhotos = await Promise.all(photos.map(async (photo) => ({
      ...photo,
      filePath: await signedUrl(photo.filePath, maximumExpiresAt),
      thumbnailPath: photo.thumbnailPath ? await signedUrl(photo.thumbnailPath, maximumExpiresAt) : null,
    })));
    return orderResult.success(signedPhotos, "Tạo đường dẫn ảnh thành công.");
  }, { photoCount: photos.length });
}
