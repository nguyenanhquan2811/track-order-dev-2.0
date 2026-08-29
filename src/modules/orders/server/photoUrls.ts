import "server-only";

import { supabaseAdmin } from "@/lib/supabaseServer";
import { orderErrors, orderResult } from "../domain/types";
import { runOrderOperation } from "../application/runOrderOperation";

const SIGNED_URL_TTL_SECONDS = 15 * 60;

export async function signPhotoPaths<T extends { filePath: string }>(photos: T[]) {
  return runOrderOperation("order.signPhotoPaths", async () => {
    const signedPhotos: T[] = [];
    for (const photo of photos) {
      if (/^https?:\/\//i.test(photo.filePath)) {
        signedPhotos.push(photo);
        continue;
      }
      const { data, error } = await supabaseAdmin.storage
        .from("photos")
        .createSignedUrl(photo.filePath, SIGNED_URL_TTL_SECONDS);
      if (error || !data?.signedUrl) {
        return orderResult.failure(orderErrors.uploadServiceUnavailable());
      }
      signedPhotos.push({ ...photo, filePath: data.signedUrl });
    }
    return orderResult.success(signedPhotos, "Tạo đường dẫn ảnh thành công.");
  }, { photoCount: photos.length });
}
