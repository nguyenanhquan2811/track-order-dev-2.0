"use client";

import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";
import { Portal } from "@/shared/components/Portal";
import styles from "./Modal.module.css";

export type ModalSize = "sm" | "md" | "lg";

export interface ModalProps {
  isOpen: boolean;
  onClose: () => void;
  title?: ReactNode;
  subtitle?: ReactNode;
  size?: ModalSize;
  children: ReactNode;
  closeOnBackdropClick?: boolean;
  showCloseButton?: boolean;
  titleId?: string;
  className?: string;
}

/**
 * Component khung Modal chuẩn hóa dành cho các form nhập liệu và nội dung tương tác.
 * Hỗ trợ Portal ra body, phím Escape, click ngoài để đóng, và khóa cuộn trang nền.
 */
export function Modal({
  isOpen,
  onClose,
  title,
  subtitle,
  size = "md",
  children,
  closeOnBackdropClick = true,
  showCloseButton = true,
  titleId,
  className,
}: ModalProps) {
  useEffect(() => {
    if (!isOpen) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const sizeClass = size === "sm" ? styles.sizeSm : size === "lg" ? styles.sizeLg : styles.sizeMd;

  return (
    <Portal>
      <div
        className={styles.overlay}
        role="presentation"
        onClick={() => {
          if (closeOnBackdropClick) onClose();
        }}
      >
        <div
          className={`${styles.modal} ${sizeClass} ${className ?? ""}`}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => e.stopPropagation()}
        >
          {(title || showCloseButton) && (
            <div className={styles.header}>
              <div className={styles.headerContent}>
                {title && (
                  <h2 id={titleId} className={styles.title}>
                    {title}
                  </h2>
                )}
                {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
              </div>
              {showCloseButton && (
                <button
                  type="button"
                  onClick={onClose}
                  className={styles.closeButton}
                  aria-label="Đóng"
                >
                  <X size={20} />
                </button>
              )}
            </div>
          )}
          <div className={styles.body}>{children}</div>
        </div>
      </div>
    </Portal>
  );
}
