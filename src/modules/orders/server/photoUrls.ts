import "server-only";

import { supabaseAdmin } from "@/lib/supabaseServer";
import { orderErrors } from "../domain/types";

const SIGNED_URL_TTL_SECONDS = 15 * 60;

export async function signPhotoPaths<T extends { filePath: string }>(photos: T[]): Promise<T[]> {
  return Promise.all(photos.map(async (photo) => {
    if (/^https?:\/\//i.test(photo.filePath)) return photo;
    const { data, error } = await supabaseAdmin.storage
      .from("photos")
      .createSignedUrl(photo.filePath, SIGNED_URL_TTL_SECONDS);
    if (error || !data?.signedUrl) {
      throw orderErrors.uploadServiceUnavailable();
    }
    return { ...photo, filePath: data.signedUrl };
  }));
}
