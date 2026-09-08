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
  const [isVisible, setIsVisible] = useState(false);
  const [mounted, setMounted] = useState(false);
  const pathname = usePathname();

  useEffect(() => {
    // Reset khi chuyển trang
    setIsVisible(false);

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
    handleScroll();

    return () => window.removeEventListener("scroll", handleScroll);
  }, [pathname, targetId, thresholdY]);

  // Điều khiển unmount sau animation thoát
  useEffect(() => {
    if (isVisible) {
      setMounted(true);
    } else {
      const timer = setTimeout(() => {
        setMounted(false);
      }, 250);
      return () => clearTimeout(timer);
    }
  }, [isVisible]);

  const scrollToTop = () => {
    window.scrollTo({
      top: 0,
      behavior: "smooth",
    });
  };

  if (!mounted && !isVisible) {
    return null;
  }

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
      aria-label="Quay lại đầu trang"
      title="Quay lại đầu trang"
    >
      <ArrowUp size={20} />
    </button>
  );
}
