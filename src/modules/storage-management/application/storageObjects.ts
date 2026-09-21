/** Accept legacy URLs only for this project's bucket, never an arbitrary host. */
export function normalizeStoragePath(bucket: string, value: string, projectUrl: string): string {
  let path = value;
  if (/^https?:\/\//i.test(value)) {
    const url = new URL(value);
    const project = new URL(projectUrl);
    const match = url.pathname.match(/^\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/);
    if (url.origin !== project.origin || url.username || url.password || !match ||
        decodeURIComponent(match[1]) !== bucket) throw new Error("INVALID_STORAGE_TARGET");
    path = decodeURIComponent(match[2]);
  }
  if (!bucket || !path || path.startsWith("/") || /[\u0000-\u001f\\]/.test(path) ||
      /^[a-z][a-z0-9+.-]*:/i.test(path) || path.split("/").some((part) => !part || part === "." || part === "..")) {
    throw new Error("INVALID_STORAGE_TARGET");
  }
  return path;
}

type StorageFailure = { statusCode?: string | number; status?: number; message: string };
type StorageApi = {
  remove(paths: string[]): Promise<{ data: { name: string }[] | null; error: StorageFailure | null }>;
  info(path: string): Promise<{ data: unknown; error: StorageFailure | null }>;
};

/** An empty delete response is not evidence of absence: verify unacknowledged keys. */
export async function removeStorageObjectsVerified(storage: StorageApi, paths: string[]): Promise<Set<string>> {
  const { data, error } = await storage.remove(paths);
  if (error) throw new Error("STORAGE_REMOVE_FAILED");
  const removed = new Set((data ?? []).map((object) => object.name));
  for (const path of paths) {
    if (removed.has(path)) continue;
    const result = await storage.info(path);
    if (result.error && String(result.error.statusCode ?? result.error.status) === "404") continue;
    // Permission failures, outages and existing objects must all remain retryable.
    throw new Error("STORAGE_DELETE_NOT_CONFIRMED");
  }
  return removed;
}
