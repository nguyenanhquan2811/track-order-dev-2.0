"use client";

import { useEffect, useState } from "react";
import { ArrowUp } from "lucide-react";
import styles from "./ScrollToTopButton.module.css";

interface ScrollToTopButtonProps {
  targetId?: string;
  thresholdY?: number;
}

export function ScrollToTopButton({
  targetId = "orders-filter-card",
  thresholdY = 350,
}: ScrollToTopButtonProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const targetElement = targetId ? document.getElementById(targetId) : null;

    if (targetElement && typeof IntersectionObserver !== "undefined") {
      const observer = new IntersectionObserver(
        ([entry]) => {
          // Hiện nút khi targetElement (form filter) đã bị cuộn vượt qua hoàn toàn khỏi cạnh trên màn hình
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

    // Fallback: lắng nghe scroll window nếu không tìm thấy targetElement
    const handleScroll = () => {
      setIsVisible(window.scrollY > thresholdY);
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();

    return () => window.removeEventListener("scroll", handleScroll);
  }, [targetId, thresholdY]);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  return (
    <button
      type="button"
      className={`${styles.button} ${isVisible ? styles.visible : ""}`}
      onClick={scrollToTop}
      aria-label="Quay lại đầu trang"
      title="Quay lại đầu trang"
    >
      <ArrowUp size={22} />
    </button>
  );
}
