// Immutable companion object; callers never accept an arbitrary thumbnail path.
export const photoThumbnailPath = (originalPath: string) => `${originalPath}.thumb`;
export const PHOTO_THUMBNAIL_MAX_BYTES = 128 * 1024;
export const PHOTO_BROWSER_CACHE_SECONDS = 3600;
