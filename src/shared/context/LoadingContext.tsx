"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Loading from "@/shared/components/Loading";
import { Portal } from "@/shared/components/Portal";

export type LoadingKind = "action" | "navigation";

interface LoadingEntry {
  kind: LoadingKind;
  label?: string;
}

interface BeginOptions {
  kind?: LoadingKind;
}

interface LoadingContextValue {
  isLoading: boolean;
  begin: (label?: string, options?: BeginOptions) => () => void;
  startNavigation: (label?: string) => () => void;
  clearNavigation: () => void;
  withLoading: <T>(task: () => Promise<T>, label?: string) => Promise<T>;
}

const SHOW_DELAY_MS = 120;
const SAFETY_TIMEOUT_MS = 30_000;

const NOOP_END = () => undefined;
const FALLBACK_CONTEXT: LoadingContextValue = {
  isLoading: false,
  begin: () => NOOP_END,
  startNavigation: () => NOOP_END,
  clearNavigation: NOOP_END,
  withLoading: (task) => task(),
};

const LoadingContext = createContext<LoadingContextValue>(FALLBACK_CONTEXT);

export function LoadingProvider({ children }: { children: ReactNode }) {
  const entriesRef = useRef<Map<symbol, LoadingEntry>>(new Map());
  const isVisibleRef = useRef(false);
  const showTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [activeLabel, setActiveLabel] = useState<string | undefined>(undefined);

  const clearTimers = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
  }, []);

  const syncState = useCallback(() => {
    const entries = entriesRef.current;
    if (entries.size === 0) {
      clearTimers();
      isVisibleRef.current = false;
      setIsVisible(false);
      setActiveLabel(undefined);
      return;
    }

    // Prefer action labels over silent navigation entries.
    let nextLabel: string | undefined;
    for (const entry of entries.values()) {
      if (entry.label) nextLabel = entry.label;
    }
    setActiveLabel(nextLabel);

    if (showTimerRef.current === null && !isVisibleRef.current) {
      showTimerRef.current = window.setTimeout(() => {
        showTimerRef.current = null;
        if (entriesRef.current.size > 0) {
          isVisibleRef.current = true;
          setIsVisible(true);
        }
      }, SHOW_DELAY_MS);
    }

    if (safetyTimerRef.current === null) {
      safetyTimerRef.current = window.setTimeout(() => {
        safetyTimerRef.current = null;
        entriesRef.current.clear();
        clearTimers();
        isVisibleRef.current = false;
        setIsVisible(false);
        setActiveLabel(undefined);
      }, SAFETY_TIMEOUT_MS);
    }
  }, [clearTimers]);

  const begin = useCallback(
    (label?: string, options?: BeginOptions) => {
      const token = Symbol("loading");
      entriesRef.current.set(token, {
        kind: options?.kind ?? "action",
        label,
      });
      syncState();

      let closed = false;
      return () => {
        if (closed) return;
        closed = true;
        entriesRef.current.delete(token);
        syncState();
      };
    },
    [syncState],
  );

  const startNavigation = useCallback(
    (label?: string) => begin(label, { kind: "navigation" }),
    [begin],
  );

  const clearNavigation = useCallback(() => {
    let changed = false;
    for (const [token, entry] of entriesRef.current) {
      if (entry.kind === "navigation") {
        entriesRef.current.delete(token);
        changed = true;
      }
    }
    if (changed) syncState();
  }, [syncState]);

  const withLoading = useCallback(
    async <T,>(task: () => Promise<T>, label?: string): Promise<T> => {
      const end = begin(label, { kind: "action" });
      try {
        return await task();
      } finally {
        end();
      }
    },
    [begin],
  );

  useEffect(() => () => clearTimers(), [clearTimers]);

  const value = useMemo<LoadingContextValue>(
    () => ({ isLoading: isVisible, begin, startNavigation, clearNavigation, withLoading }),
    [isVisible, begin, startNavigation, clearNavigation, withLoading],
  );

  return (
    <LoadingContext.Provider value={value}>
      {children}
      {isVisible && (
        <Portal>
          <Loading variant="overlay" label={activeLabel} />
        </Portal>
      )}
    </LoadingContext.Provider>
  );
}

export function useLoading(): LoadingContextValue {
  return useContext(LoadingContext);
}

/**
 * Syncs an existing boolean busy state (`isPending`, `isSubmitting`, `pending`, ...)
 * with the layout-level Loading overlay and cleans up automatically on unmount.
 */
export function useLoadingScope(active: boolean, label?: string, options?: BeginOptions) {
  const { begin } = useLoading();
  const kind = options?.kind;

  useEffect(() => {
    if (!active) return;
    return begin(label, kind ? { kind } : undefined);
  }, [active, label, kind, begin]);
}
