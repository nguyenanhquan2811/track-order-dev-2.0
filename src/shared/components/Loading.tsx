import styles from "./Loading.module.css";

export type LoadingVariant = "overlay" | "section" | "inline";
export type LoadingSize = "sm" | "md" | "lg";

export interface LoadingProps {
  variant?: LoadingVariant;
  size?: LoadingSize;
  label?: string;
  className?: string;
  ariaLabel?: string;
}

const DEFAULT_SIZE: Record<LoadingVariant, LoadingSize> = {
  overlay: "lg",
  section: "md",
  inline: "sm",
};

const STROKE_WIDTH: Record<LoadingSize, number> = {
  sm: 6,
  md: 6,
  lg: 10,
};

export default function Loading({
  variant = "overlay",
  size,
  label,
  className,
  ariaLabel = "Đang tải…",
}: LoadingProps) {
  const resolvedSize = size ?? DEFAULT_SIZE[variant];
  const containerClass = [styles[variant], className].filter(Boolean).join(" ");
  const pathClass = [styles.path, variant === "inline" ? styles.inlinePath : ""].filter(Boolean).join(" ");
  const labelClass = variant === "overlay" ? styles.overlayLabel : styles.label;

  return (
    <span
      className={containerClass}
      role="status"
      aria-live="polite"
      aria-label={label ? undefined : ariaLabel}
      data-loading-overlay={variant === "overlay" ? "" : undefined}
    >
      <svg
        className={`${styles.spinner} ${styles[resolvedSize]}`}
        viewBox="0 0 50 50"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <circle
          className={pathClass}
          cx="25"
          cy="25"
          r="20"
          fill="none"
          strokeWidth={STROKE_WIDTH[resolvedSize]}
        />
      </svg>
      {label ? <span className={labelClass}>{label}</span> : null}
    </span>
  );
}
