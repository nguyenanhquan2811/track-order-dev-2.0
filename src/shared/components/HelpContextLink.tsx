"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CircleHelp } from "lucide-react";

/** Receives only links selected on the server, never the unfiltered catalog. */
export function HelpContextLink({ links }: { links: readonly { prefix: string; href: string }[] }) {
  const pathname = usePathname();
  const link = links.find(({ prefix }) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (!link) return null;
  return <div style={{ display: "flex", justifyContent: "flex-end", padding: "8px 16px 0" }}>
    <Link href={link.href} prefetch={false} style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--color-primary)", fontSize: 12, padding: "8px 0" }}><CircleHelp size={16} aria-hidden="true" />Hướng dẫn màn hình này</Link>
  </div>;
}
