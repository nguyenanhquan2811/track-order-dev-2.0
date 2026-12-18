import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Actor } from "@/modules/authz";
import { PERMISSIONS } from "@/permissions/registry";

const { getActor } = vi.hoisted(() => ({ getActor: vi.fn() }));
vi.mock("@/modules/authz", () => ({ getCurrentActor: getActor }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => { throw new Error(`REDIRECT:${path}`); },
  notFound: () => { throw new Error("NOT_FOUND"); },
}));
import HelpPage from "./page";
import HelpArticlePage from "./[slug]/page";
import styles from "./page.module.css";
import { HelpText } from "./HelpText";

const actor: Actor = { id: 12, name: "Fixture", phone: "", roleId: 8, roleSlug: "fixture", isActive: true, permissions: [] };
const fullActor: Actor = { ...actor, permissions: Object.values(PERMISSIONS).flatMap((group) => Object.values(group)) };

beforeEach(() => getActor.mockResolvedValue(actor));

describe("server-rendered help pages", () => {
  it("renders emphasis as semantic text while escaping HTML", () => {
    const markup = renderToStaticMarkup(<HelpText text={'Chọn **Lưu**. **<img src=x onerror=alert(1)>**'} />);
    expect(markup).toContain('<strong>Lưu</strong>');
    expect(markup).toContain('&lt;img');
    expect(markup).not.toContain('<img');
    expect(markup).not.toContain('**');
  });
  it("explains the four My Work cards without pointing to a second group navigator", async () => {
    const markup = renderToStaticMarkup(await HelpArticlePage({ params: Promise.resolve({ slug: "bat-dau" }) }));
    for (const label of ["Cần xử lý", "Quá hạn", "Chờ phối hợp", "Đã làm hôm nay"]) {
      expect(markup).toContain(`<strong>${label}</strong>`);
    }
    expect(markup).toContain("mã đang tìm được giữ lại và danh sách về trang đầu");
    expect(markup).toContain("<strong>Tổng quan</strong> để xem báo cáo hoặc <strong>Công việc của tôi</strong> để xem danh sách riêng");
    expect(markup).toContain("<strong>Đang lọc</strong>");
    expect(markup).not.toContain("đổi nhóm bên dưới");
  });
  it("places a current limitation before the actionable steps", async () => {
    getActor.mockResolvedValue(fullActor);
    const markup = renderToStaticMarkup(await HelpArticlePage({ params: Promise.resolve({ slug: "doi-soat" }) }));
    expect(markup).toContain('aria-label="Giới hạn hiện tại"');
    expect(markup.indexOf('aria-label="Giới hạn hiện tại"')).toBeLessThan(markup.indexOf('<ol'));
    expect(markup).toContain('<strong>Có tranh chấp</strong>');
    expect(markup).toContain('Bước 1');
    expect(markup).not.toContain('**');
  });
  it("redirects anonymous users before rendering any article", async () => {
    getActor.mockResolvedValue({ ...actor, id: 0, isActive: false });
    await expect(HelpPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/login");
    await expect(HelpArticlePage({ params: Promise.resolve({ slug: "tao-don" }) })).rejects.toThrow("REDIRECT:/login");
  });
  it("returns not-found for restricted and unknown article URLs", async () => {
    for (const slug of ["duyet-thanh-toan", "not-an-article"]) {
      await expect(HelpArticlePage({ params: Promise.resolve({ slug }) })).rejects.toThrow("NOT_FOUND");
    }
  });
  it("filters search and does not serialize denied categories/headings", async () => {
    const markup = renderToStaticMarkup(await HelpPage({ searchParams: Promise.resolve({ q: "duyệt thanh toán" }) }));
    expect(markup).toContain("Chưa tìm thấy hướng dẫn");
    expect(markup).not.toContain("href=\"/help/duyet-thanh-toan\"");
    expect(markup).not.toContain("Quản lý người dùng");
    expect(markup).not.toContain("id=\"category-admin\"");
  });
  it("renders only allowed subsections in both table of contents and body", async () => {
    getActor.mockResolvedValue({ ...actor, permissions: [PERMISSIONS.USER.VIEW_LIST] });
    const markup = renderToStaticMarkup(await HelpArticlePage({ params: Promise.resolve({ slug: "nguoi-dung" }) }));
    expect(markup).toContain("Xem tài khoản");
    expect(markup).not.toContain("Đặt lại mật khẩu");
    expect(markup).not.toContain('href="#password"');
  });
  it("combines category and search, escapes input and accepts repeated URL values safely", async () => {
    getActor.mockResolvedValue(fullActor);
    const markup = renderToStaticMarkup(await HelpPage({ searchParams: Promise.resolve({ q: "giao hang", category: "orders" }) }));
    expect(markup).toContain('/help/giao-hang');
    expect(markup).not.toContain('id="category-payments"');
    const escaped = renderToStaticMarkup(await HelpPage({ searchParams: Promise.resolve({ q: '<script>alert(1)</script>' }) }));
    expect(escaped).not.toContain('<script>alert(1)</script>');
    expect(escaped).toContain('&lt;script&gt;');
    await expect(HelpPage({ searchParams: Promise.resolve({ q: ["one", "two"], category: ["admin"] }) })).resolves.toBeDefined();
  });
  it("renders all articles and optionally exports real page markup for visual QA", async () => {
    getActor.mockResolvedValue(fullActor);
    const { getHelpArticles } = await import("@/modules/help/queries");
    const dir = process.env.HELP_PREVIEW_DIR;
    function exportPreview(name: string, markup: string) {
      if (!dir) return;
      mkdirSync(dir, { recursive: true });
      const css = readFileSync(resolve("src/app/(dashboard)/help/page.module.css"), "utf8")
        .replace(/\.([a-zA-Z][\w-]*)/g, (original, key: string) => styles[key] ? `.${styles[key]}` : original);
      const globals = readFileSync(resolve("src/app/globals.css"), "utf8");
      writeFileSync(join(dir, name), `<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Help visual fixture</title><style>${globals}\n${css}\nbody{font-family:Arial,sans-serif;margin:0} .qa-shell{margin-left:220px;padding:24px} @media(max-width:768px){.qa-shell{margin-left:0;padding:0}}</style></head><body><div class="qa-shell">${markup}</div></body></html>`);
    }
    const home = renderToStaticMarkup(await HelpPage({ searchParams: Promise.resolve({}) }));
    exportPreview("index.html", home);
    for (const article of getHelpArticles(fullActor)) {
      const markup = renderToStaticMarkup(await HelpArticlePage({ params: Promise.resolve({ slug: article.slug }) }));
      expect(markup).toContain(article.title);
      exportPreview(`${article.slug}.html`, markup);
    }
    getActor.mockResolvedValue(actor);
    exportPreview("common.html", renderToStaticMarkup(await HelpPage({ searchParams: Promise.resolve({}) })));
  });
});
