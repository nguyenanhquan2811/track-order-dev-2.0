"use client";

import Link, { type LinkProps } from "next/link";
import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";
import { markPendingRestore } from "./scrollMemory";

type ReturnLinkProps = LinkProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> & {
    children: ReactNode;
  };

function resolveHrefString(href: LinkProps["href"]): string | null {
  if (typeof href === "string") return href;
  if (!href.pathname) return null;
  const query = new URLSearchParams();
  if (href.query) {
    for (const [key, value] of Object.entries(href.query)) {
      if (value === undefined || value === null) continue;
      if (Array.isArray(value)) {
        for (const item of value) query.append(key, String(item));
      } else {
        query.set(key, String(value));
      }
    }
  }
  const search = query.toString();
  const hash = href.hash ? (href.hash.startsWith("#") ? href.hash : `#${href.hash}`) : "";
  return `${href.pathname}${search ? `?${search}` : ""}${hash}`;
}

export function ReturnLink({
  href,
  onClick,
  prefetch = false,
  scroll = false,
  children,
  ...rest
}: ReturnLinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    onClick?.(event);
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const targetHref = resolveHrefString(href);
    if (targetHref) {
      markPendingRestore(targetHref);
    }
  };

  return (
    <Link
      href={href}
      prefetch={prefetch}
      scroll={scroll}
      data-restore-scroll="true"
      onClick={handleClick}
      {...rest}
    >
      {children}
    </Link>
  );
}
