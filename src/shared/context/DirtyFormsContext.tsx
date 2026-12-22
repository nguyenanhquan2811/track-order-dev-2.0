"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

interface DirtyFormsContextValue {
  isAnyDirty: boolean;
  setFormDirty: (formId: string, dirty: boolean) => void;
}

const DirtyFormsContext = createContext<DirtyFormsContextValue | null>(null);

export function DirtyFormsProvider({ children }: { children: ReactNode }) {
  const [dirtyFormIds, setDirtyFormIds] = useState<Set<string>>(() => new Set());
  const setFormDirty = useCallback((formId: string, dirty: boolean) => {
    setDirtyFormIds((current) => {
      if (current.has(formId) === dirty) return current;
      const next = new Set(current);
      if (dirty) next.add(formId);
      else next.delete(formId);
      return next;
    });
  }, []);
  const value = useMemo(() => ({
    isAnyDirty: dirtyFormIds.size > 0,
    setFormDirty,
  }), [dirtyFormIds, setFormDirty]);

  return <DirtyFormsContext.Provider value={value}>{children}</DirtyFormsContext.Provider>;
}

export function useDirtyFormsContext() {
  return useContext(DirtyFormsContext);
}

