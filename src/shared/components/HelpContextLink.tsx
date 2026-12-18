"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleHelp } from "lucide-react";
import styles from "./HelpContextLink.module.css";

/** Receives only links selected on the server, never the unfiltered catalog. */
export function HelpContextLink({
  links,
  className,
}: {
  links: readonly { prefix: string; href: string }[];
  className?: string;
}) {
  const pathname = usePathname();
  const link = links.find(({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (!link) return null;

  return (
    <Link
      href={link.href}
      prefetch={false}
      className={className ? `${styles.button} ${className}` : styles.button}
      title="Hướng dẫn màn hình này"
      aria-label="Hướng dẫn màn hình này"
    >
      <CircleHelp size={20} aria-hidden="true" />
    </Link>
  );
}
