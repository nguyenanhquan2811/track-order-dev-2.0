/* Browser-only test doubles. No production API, credentials, or database access. */
import React from "react";
const qa = () => window.mobileQA;
const router = { refresh: () => { qa().routerRefreshes += 1; } };
export const useRouter = () => router;
export const usePathname = () => "/orders/1";
export default function Image(props) {
  const attributes = { ...props };
  delete attributes.unoptimized;
  delete attributes.priority;
  return React.createElement("img", attributes);
}
export const PhotoType = { AFTER_DELIVERY: "AFTER_DELIVERY" };
export async function compressImages(files) { qa().compressCalls += 1; return files; }
export async function compressImage(file) { return file; }
export function canvasToBlob() {
  return new Promise(resolve => { qa().finishEncode = () => resolve(new Blob(["photo"], { type: "image/jpeg" })); });
}
export const getImageExtension = () => ".jpg";
export async function uploadOrderPhotosDirect() {
  qa().uploadCalls += 1;
  if (qa().holdUpload) await new Promise(resolve => { qa().finishUpload = resolve; });
  return { success: true, data: { version: 1 } };
}
export async function deletePhotoCommand({ photoId }) {
  qa().deletedIds.push(photoId);
  return { success: true };
}
export const getSupabaseBrowser = () => ({ storage: { from: () => ({
  uploadToSignedUrl: async () => { qa().evidenceUploads += 1; return { error: null }; },
}) } });
