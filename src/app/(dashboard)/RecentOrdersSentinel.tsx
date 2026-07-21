"use client";

import { useEffect, useRef, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";

export default function RecentOrdersSentinel({
  hasMore,
  currentLimit,
}: {
  hasMore: boolean;
  currentLimit: number;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [isPending, startTransition] = useTransition();
  const sentinelRef = useRef<HTMLTableRowElement>(null);

  const loadMore = () => {
    if (isPending || !hasMore) return;
    const nextLimit = currentLimit + 100;

    const params = new URLSearchParams(searchParams.toString());
    params.set("limit", nextLimit.toString());

    startTransition(() => {
      // scroll: false để không scroll lên đầu trang
      router.push(`/?${params.toString()}`, { scroll: false });
    });
  };

  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          loadMore();
        }
      },
      {
        rootMargin: "0px 0px 200px 0px",
        threshold: 0,
      }
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasMore, isPending, currentLimit]);

  if (!hasMore) return null;

  return (
    <tr ref={sentinelRef}>
      <td colSpan={5} style={{ textAlign: "center", padding: "1rem", color: "var(--color-muted)" }}>
        {isPending ? "Đang tải thêm đơn hàng..." : ""}
      </td>
    </tr>
  );
}
