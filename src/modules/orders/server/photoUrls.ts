import "server-only";

import { unstable_cache } from "next/cache";
import { supabaseAdmin } from "@/lib/supabaseServer";
import { orderErrors, orderResult } from "../domain/types";
import { runOrderOperation } from "../application/runOrderOperation";

// Internal viewers may retain an issued photo URL for a week. Reusing its token
// also lets the browser/CDN reuse the same immutable object between page visits.
const INTERNAL_URL_TTL_SECONDS = 7 * 24 * 60 * 60;
const PUBLIC_URL_TTL_SECONDS = 15 * 60;

// Bucket visibility is deployment configuration, not a user's permission.
// Public objects get one stable URL shared by every authorized gallery viewer.
const isPhotoBucketPublic = unstable_cache(async () => {
  const { data, error } = await supabaseAdmin.storage.getBucket("photos");
  if (error || !data) throw orderErrors.uploadServiceUnavailable();
  return data.public === true;
}, ["order-photo-bucket-visibility-v1", process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""], { revalidate: 300 });

async function issueUrl(path: string, ttlSeconds: number) {
  const expiresAt = Date.now() + ttlSeconds * 1000;
  const { data, error } = await supabaseAdmin.storage.from("photos").createSignedUrl(path, ttlSeconds);
  if (error || !data?.signedUrl) throw orderErrors.uploadServiceUnavailable();
  return { url: data.signedUrl, expiresAt };
}

// Cache only the bearer URL, never the caller's authorization or photo membership.
// Both internal and public callers must authorize the current DB row first.
const cachedUrl = (path: string, ttl: number) => unstable_cache(
  issueUrl, ["order-photo-url-v2", process.env.NEXT_PUBLIC_SUPABASE_URL ?? ""], { revalidate: ttl - 120 },
)(path, ttl);

async function photoUrl(path: string, publicBucket: boolean, maximumExpiresAt?: Date | null) {
  const ttl = maximumExpiresAt !== undefined ? PUBLIC_URL_TTL_SECONDS : INTERNAL_URL_TTL_SECONDS;
  const remaining = maximumExpiresAt
    ? Math.floor((maximumExpiresAt.getTime() - Date.now()) / 1000)
    : ttl;
  if (remaining <= 0) throw orderErrors.forbidden();
  if (/^https?:\/\//i.test(path)) return path;
  if (publicBucket) return supabaseAdmin.storage.from("photos").getPublicUrl(path).data.publicUrl;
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
    // Keep private buckets and transient metadata failures on the signed path.
    // No per-photo metadata request and no caching of caller authorization.
    const hasStoragePaths = photos.some((photo) => [photo.filePath, photo.thumbnailPath]
      .some((path) => path && !/^https?:\/\//i.test(path)));
    const publicBucket = hasStoragePaths && process.env.ORDER_PHOTO_URL_MODE !== "signed"
      ? await isPhotoBucketPublic().catch(() => false)
      : false;
    const signedPhotos = await Promise.all(photos.map(async (photo) => ({
      ...photo,
      filePath: await photoUrl(photo.filePath, publicBucket, maximumExpiresAt),
      thumbnailPath: photo.thumbnailPath ? await photoUrl(photo.thumbnailPath, publicBucket, maximumExpiresAt) : null,
    })));
    return orderResult.success(signedPhotos, "Tạo đường dẫn ảnh thành công.");
  }, { photoCount: photos.length });
}
