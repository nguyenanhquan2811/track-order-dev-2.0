"use client";

import { useState, useEffect, useCallback, useRef } from "react";

export type FeedbackType = "success" | "error";

export interface FeedbackValue {
  type: FeedbackType;
  text: string;
}

/**
 * Hook quản lý trạng thái thông báo phản hồi (success / error).
 * Tự động hủy timer sau khoảng thời gian `autoDismissMs` (mặc định 5s) và dọn dẹp khi unmount.
 */
export function useFeedback(autoDismissMs = 5000) {
  const [feedback, setFeedbackState] = useState<FeedbackValue | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearFeedback = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setFeedbackState(null);
  }, []);

  const setFeedback = useCallback((val: FeedbackValue | null) => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setFeedbackState(val);
    if (val && autoDismissMs > 0) {
      timerRef.current = setTimeout(() => {
        setFeedbackState(null);
        timerRef.current = null;
      }, autoDismissMs);
    }
  }, [autoDismissMs]);

  const setSuccess = useCallback((text: string) => {
    setFeedback({ type: "success", text });
  }, [setFeedback]);

  const setError = useCallback((text: string) => {
    setFeedback({ type: "error", text });
  }, [setFeedback]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return {
    feedback,
    setFeedback,
    setSuccess,
    setError,
    clearFeedback,
  };
}
