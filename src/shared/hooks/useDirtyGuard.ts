"use client";
import { useState, useCallback, useEffect, useId, useRef } from "react";
import { useDirtyFormsContext } from "@/shared/context/DirtyFormsContext";

/**
 * Tracks whether a form has unsaved changes.
 * When dirty, blocks realtime refreshes that would clobber the form.
 * 
 * Usage:
 *   const { isDirty, markDirty, markClean, guardedRefresh } = useDirtyGuard(refresh);
 *   <input onChange={() => markDirty()} />
 *   <button onClick={markClean}>Save</button>
 */
export function useDirtyGuard(onRefresh: () => void) {
  const [isDirty, setIsDirty] = useState(false);
  const pendingRefreshRef = useRef(false);
  const formId = useId();
  const setCoordinatedDirty = useDirtyFormsContext()?.setFormDirty;

  const markDirty = useCallback(() => {
    setIsDirty(true);
    setCoordinatedDirty?.(formId, true);
  }, [formId, setCoordinatedDirty]);
  const markClean = useCallback(() => {
    setIsDirty(false);
    setCoordinatedDirty?.(formId, false);
    // If a refresh was pending while form was dirty, execute it now
    if (pendingRefreshRef.current) {
      pendingRefreshRef.current = false;
      onRefresh();
    }
  }, [formId, onRefresh, setCoordinatedDirty]);

  useEffect(() => () => setCoordinatedDirty?.(formId, false), [formId, setCoordinatedDirty]);

  /**
   * Refresh that respects dirty state:
   * - If form is clean: refreshes immediately
   * - If form is dirty: queues the refresh to run after markClean()
   */
  const guardedRefresh = useCallback(() => {
    if (isDirty) {
      pendingRefreshRef.current = true; // queue, don't execute
    } else {
      onRefresh();
    }
  }, [isDirty, onRefresh]);

  return { isDirty, markDirty, markClean, guardedRefresh };
}
