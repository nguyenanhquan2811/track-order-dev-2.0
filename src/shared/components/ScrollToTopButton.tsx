"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ArrowUp } from "lucide-react";
import styles from "./ScrollToTopButton.module.css";

interface ScrollToTopButtonProps {
  targetId?: string;
  thresholdY?: number;
  className?: string;
}

export function ScrollToTopButton({
  targetId = "orders-filter-card",
  thresholdY = 300,
  className,
}: ScrollToTopButtonProps) {
  const pathname = usePathname();
  return <ScrollToTopControl key={`${pathname}:${targetId}:${thresholdY}`} targetId={targetId} thresholdY={thresholdY} className={className} />;
}

function ScrollToTopControl({ targetId, thresholdY = 300, className }: ScrollToTopButtonProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const targetElement = targetId ? document.getElementById(targetId) : null;

    if (targetElement && typeof IntersectionObserver !== "undefined") {
      const observer = new IntersectionObserver(
        ([entry]) => {
          // Hiện nút khi targetElement đã bị cuộn vượt qua hoàn toàn khỏi cạnh trên màn hình
          const isScrolledPast =
            (!entry.isIntersecting && entry.boundingClientRect.top < 0) ||
            entry.boundingClientRect.bottom <= 0;
          setIsVisible(isScrolledPast);
        },
        {
          root: null,
          threshold: 0,
        }
      );

      observer.observe(targetElement);
      return () => observer.disconnect();
    }

    // Fallback: lắng nghe scroll window nếu không có targetElement (dùng cho mọi trang khác)
    const handleScroll = () => {
      setIsVisible(window.scrollY > thresholdY);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    const frame = requestAnimationFrame(handleScroll);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", handleScroll);
    };
  }, [targetId, thresholdY]);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  const combinedClassName = [
    styles.button,
    isVisible ? styles.visible : "",
    className || "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <button
      type="button"
      className={combinedClassName}
      onClick={scrollToTop}
      aria-hidden={!isVisible}
      tabIndex={isVisible ? 0 : -1}
      aria-label="Quay lại đầu trang"
      title="Quay lại đầu trang"
    >
      <ArrowUp size={20} />
    </button>
  );
}
