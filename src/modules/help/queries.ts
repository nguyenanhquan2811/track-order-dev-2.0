import "server-only";
import type { Actor } from "@/modules/authz";
import { getHelpAudience } from "./audience.server";
import { HELP_ARTICLES } from "./catalog.server";
import type { HelpArticle } from "./types";

/** Filter before serialization, search, counts, or direct article lookup. */
export function getHelpArticles(actor: Actor): HelpArticle[] {
  const audience = getHelpAudience(actor);
  if (!audience.common)
    return [];

  // Lọc các bài viết dựa trên quyền truy cập
  return HELP_ARTICLES.filter((article) => audience[article.audience]).map((article) => ({
    slug: article.slug,
    category: article.category,
    title: article.title,
    summary: article.summary,
    sections: article.sections.filter((section) => !section.audience || audience[section.audience])
      .map(({ id, title, paragraphs, steps, note, noteKind }) => ({ id, title, paragraphs, steps, note, noteKind })),
    links: (article.links ?? []).filter((link) => audience[link.audience]).map(({ label, href }) => ({ label, href })),
  }));
}

export function getHelpArticle(actor: Actor, slug: string): HelpArticle | undefined {
  return getHelpArticles(actor).find((article) => article.slug === slug);
}

function normalize(value: string) {
  return value.replace(/\*\*/g, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLocaleLowerCase("vi-VN");
}

export function searchHelpArticles(articles: readonly HelpArticle[], query: string): HelpArticle[] {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  return articles.filter((article) => {
    const text = normalize([article.title, article.summary, ...article.sections.flatMap((section) =>
      [section.title, ...(section.paragraphs ?? []), ...(section.steps ?? []), section.note ?? ""]),
    ].join(" "));
    return words.every((word) => text.includes(word));
  });
}

export function getHelpContextLinks(actor: Actor): Array<{ prefix: string; href: string }> {
  const articles = getHelpArticles(actor);
  const destinations = [
    ["/orders/create", "tao-don"],
    ["/generateLinkTracking", "link-tra-cuu"],
    ["/payments/review", "kiem-tra-giao-dich"],
    ["/settings/notifications/manage", "quy-tac-thong-bao"],
    ["/settings/notifications", "thong-bao"],
    ["/notifications", "thong-bao"],
    ["/settings/calendar", "lich-lam-viec"],
    ["/settings/vehicles", "phuong-tien"],
    ["/settings/payments", "cau-hinh-thanh-toan"],
    ["/settings/storage", "dung-luong"],
    ["/users", "nguoi-dung"],
    ["/roles", "nhom-quyen"],
    ["/audit", "lich-su"],
  ];
  const links = destinations.filter(([, slug]) => articles.some((article) => article.slug === slug))
    .map(([prefix, slug]) => ({ prefix, href: `/help/${slug}` }));
  if (articles.some((article) => article.category === "orders")) {
    links.push({ prefix: "/orders", href: "/help?category=orders" });
  }
  return links;
}
