export const ROUTE_SCROLL_STORAGE_KEY = "app:route-scroll:v1";
export const PENDING_RESTORE_STORAGE_KEY = "app:pending-scroll-restore:v1";
export const ROUTE_STATE_PREFIX = "app:route-state:v1:";
const TASK_RETURN_KEY = "dashboard-work:return";

const MAX_SCROLL_ENTRIES = 40;
const MAX_STATE_ENTRIES = 8;
const MAX_AGE_MS = 30 * 60 * 1000;
const PENDING_MAX_AGE_MS = 2 * 60 * 1000;

type ScrollEntry = { y: number; ts: number };
type ScrollMap = Record<string, ScrollEntry>;
export type PendingRestore = { key: string; y: number | null; ts: number; fromPopState?: boolean };
type StoredState<T> = { value: T; ts: number };

let inMemoryPending: PendingRestore | null = null;
let scrollRestoreListeners: Array<() => void> = [];

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof window.sessionStorage !== "undefined";
}

/**
 * Normalize an internal URL to `pathname + search` (without hash or origin)
 * so scroll entries remain consistent across hash-based focus targets.
 */
export function normalizeScrollKey(rawUrl: string): string | null {
  try {
    const base = typeof window !== "undefined" ? window.location.origin : "https://local.invalid";
    const url = new URL(rawUrl, base);
    if (url.origin !== base) return null;
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

function readScrollMap(now = Date.now()): ScrollMap {
  if (!canUseStorage()) return {};
  try {
    const raw = window.sessionStorage.getItem(ROUTE_SCROLL_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const result: ScrollMap = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry === "object" &&
        typeof (entry as ScrollEntry).y === "number" &&
        Number.isFinite((entry as ScrollEntry).y) &&
        (entry as ScrollEntry).y >= 0 &&
        typeof (entry as ScrollEntry).ts === "number" &&
        now - (entry as ScrollEntry).ts <= MAX_AGE_MS
      ) {
        result[key] = { y: (entry as ScrollEntry).y, ts: (entry as ScrollEntry).ts };
      }
    }
    return result;
  } catch {
    return {};
  }
}

function writeScrollMap(map: ScrollMap): void {
  if (!canUseStorage()) return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => b[1].ts - a[1].ts)
      .slice(0, MAX_SCROLL_ENTRIES);
    window.sessionStorage.setItem(ROUTE_SCROLL_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore storage quota or privacy errors.
  }
}

export function saveRouteScroll(key: string, y: number): void {
  if (!key || !Number.isFinite(y) || y < 0) return;
  const map = readScrollMap();
  map[key] = { y: Math.max(0, Math.round(y)), ts: Date.now() };
  writeScrollMap(map);
}

export function readRouteScroll(key: string): number | null {
  const entry = readScrollMap()[key];
  return entry ? entry.y : null;
}

export function markPendingRestore(href: string, options?: { fromPopState?: boolean }): PendingRestore | null {
  const key = normalizeScrollKey(href);
  if (!key) return null;
  const pending: PendingRestore = {
    key,
    y: readRouteScroll(key),
    ts: Date.now(),
    fromPopState: options?.fromPopState,
  };
  inMemoryPending = pending;
  if (canUseStorage()) {
    try {
      window.sessionStorage.setItem(PENDING_RESTORE_STORAGE_KEY, JSON.stringify(pending));
    } catch {
      // Ignore storage errors; in-memory pending still works for SPA navigation.
    }
  }
  return pending;
}

function readPendingRestoreRaw(): PendingRestore | null {
  const now = Date.now();
  if (inMemoryPending && now - inMemoryPending.ts <= PENDING_MAX_AGE_MS) {
    return inMemoryPending;
  }
  if (!canUseStorage()) return null;
  try {
    const raw = window.sessionStorage.getItem(PENDING_RESTORE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingRestore;
    if (
      !parsed ||
      typeof parsed.key !== "string" ||
      typeof parsed.ts !== "number" ||
      now - parsed.ts > PENDING_MAX_AGE_MS ||
      (parsed.y !== null && (typeof parsed.y !== "number" || !Number.isFinite(parsed.y) || parsed.y < 0))
    ) {
      window.sessionStorage.removeItem(PENDING_RESTORE_STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function peekPendingRestore(key: string): boolean {
  const pending = readPendingRestoreRaw();
  return pending !== null && pending.key === key;
}

export function consumePendingRestore(key: string): PendingRestore | null {
  const pending = readPendingRestoreRaw();
  if (!pending || pending.key !== key) return null;
  clearPendingRestore();
  return pending;
}

export function clearPendingRestore(): void {
  inMemoryPending = null;
  if (canUseStorage()) {
    try {
      window.sessionStorage.removeItem(PENDING_RESTORE_STORAGE_KEY);
    } catch {
      // Ignore storage errors.
    }
  }
}

export function hasActiveTaskReturnFocus(): boolean {
  if (!canUseStorage()) return false;
  try {
    return window.sessionStorage.getItem(TASK_RETURN_KEY) !== null;
  } catch {
    return false;
  }
}

export function notifyScrollRestored(): void {
  for (const listener of scrollRestoreListeners) {
    listener();
  }
}

export function subscribeScrollRestored(listener: () => void): () => void {
  scrollRestoreListeners.push(listener);
  return () => {
    scrollRestoreListeners = scrollRestoreListeners.filter((item) => item !== listener);
  };
}

function stateStorageKey(namespace: string, key: string): string {
  return `${ROUTE_STATE_PREFIX}${namespace}:${key}`;
}

function pruneRouteStateStorage(namespace: string): void {
  if (!canUseStorage()) return;
  try {
    const prefix = `${ROUTE_STATE_PREFIX}${namespace}:`;
    const now = Date.now();
    const entries: Array<{ storageKey: string; ts: number }> = [];
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const storageKey = window.sessionStorage.key(i);
      if (!storageKey || !storageKey.startsWith(prefix)) continue;
      const raw = window.sessionStorage.getItem(storageKey);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as StoredState<unknown>;
        if (!parsed || typeof parsed.ts !== "number" || now - parsed.ts > MAX_AGE_MS) {
          window.sessionStorage.removeItem(storageKey);
          i -= 1;
          continue;
        }
        entries.push({ storageKey, ts: parsed.ts });
      } catch {
        window.sessionStorage.removeItem(storageKey);
        i -= 1;
      }
    }
    if (entries.length > MAX_STATE_ENTRIES) {
      entries.sort((a, b) => b.ts - a.ts);
      for (const extra of entries.slice(MAX_STATE_ENTRIES)) {
        window.sessionStorage.removeItem(extra.storageKey);
      }
    }
  } catch {
    // Ignore storage errors.
  }
}

export function saveRouteState<T>(namespace: string, key: string, value: T): void {
  if (!canUseStorage() || !key) return;
  const payload: StoredState<T> = { value, ts: Date.now() };
  try {
    window.sessionStorage.setItem(stateStorageKey(namespace, key), JSON.stringify(payload));
    pruneRouteStateStorage(namespace);
  } catch {
    // If quota is exceeded, prune older snapshots and try once more silently.
    try {
      const prefix = `${ROUTE_STATE_PREFIX}${namespace}:`;
      for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(prefix)) window.sessionStorage.removeItem(k);
      }
      window.sessionStorage.setItem(stateStorageKey(namespace, key), JSON.stringify(payload));
    } catch {
      // Ignore if still unable to store.
    }
  }
}

export function consumeRouteState<T>(namespace: string, key: string): T | null {
  if (!canUseStorage() || !key) return null;
  const storageKey = stateStorageKey(namespace, key);
  try {
    const raw = window.sessionStorage.getItem(storageKey);
    if (!raw) return null;
    window.sessionStorage.removeItem(storageKey);
    const parsed = JSON.parse(raw) as StoredState<T>;
    if (!parsed || typeof parsed.ts !== "number" || Date.now() - parsed.ts > MAX_AGE_MS) {
      return null;
    }
    return parsed.value;
  } catch {
    return null;
  }
}
