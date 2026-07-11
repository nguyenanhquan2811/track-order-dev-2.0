"use client";

import { useState, useEffect } from "react";
import styles from "./RefreshButton.module.css";
import { Loader2, RefreshCw } from "lucide-react";
import Loading from "./Loading";

interface RefreshButtonProps {
  url?: string;
  className?: string;
  label?: string;
}

export function RefreshButton({
  url,
  className,
  label = "Làm mới trang",
}: RefreshButtonProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);

  const handleRefresh = () => {
    setIsRefreshing(true);
    if (url) {
      window.location.href = url;
    } else {
      window.location.reload();
    }
  };

  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        handleRefresh();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [url]);

  return (
    <button
      type="button"
      className={`${styles.button} ${className || ""}`.trim()}
      onClick={handleRefresh}
      disabled={isRefreshing}

    >
      {isRefreshing ? <Loading /> : <RefreshCw size={24} />}
    </button>
  );
}
