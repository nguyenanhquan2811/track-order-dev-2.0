export const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024;

// Immutable companion object; callers never accept an arbitrary thumbnail path.
export const photoThumbnailPath = (originalPath: string) => `${originalPath}.thumb`;
export const PHOTO_THUMBNAIL_MAX_BYTES = 128 * 1024;
// Originals and companion thumbnails are immutable (new upload = new UUID path).
export const PHOTO_BROWSER_CACHE_SECONDS = 7 * 24 * 60 * 60;
