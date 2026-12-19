import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Actor } from "@/modules/authz";
import { PERMISSIONS as P } from "@/permissions/registry";
import { getHelpArticle, getHelpArticles, getHelpContextLinks, searchHelpArticles } from "./queries";
import { HELP_ARTICLES } from "./catalog.server";

const allPermissions = Object.values(P).flatMap((group) => Object.values(group));
const actor = (permissions: string[], changes: Partial<Actor> = {}): Actor => ({ id: 7, name: "Test", phone: "", roleId: 2, roleSlug: "custom", isActive: true, permissions, ...changes });
const slugs = (subject: Actor) => getHelpArticles(subject).map((article) => article.slug);
const sections = (subject: Actor, slug: string) => getHelpArticle(subject, slug)?.sections.map((section) => section.id);
// Use seed definitions as fixtures to catch drift in real shipped role defaults.
const seed = readFileSync(resolve("prisma/seed.ts"), "utf8");
function seededRole(role: string) {
  const body = seed.match(new RegExp(`${role}: \\[([\\s\\S]*?)\\]`))?.[1];
  if (!body) throw new Error(`Missing seed role ${role}`);
  return actor([...body.matchAll(/"([^"]+)"/g)].map((match) => match[1]), { roleSlug: role });
}

describe("help authorization and content projection", () => {
  it.each([actor(allPermissions, { id: 0 }), actor(allPermissions, { isActive: false }), actor(allPermissions, { roleId: null }), actor(allPermissions, { roleSlug: null })])("fails closed for invalid actors", (subject) => {
    expect(getHelpArticles(subject)).toEqual([]);
    expect(getHelpArticle(subject, "duyet-thanh-toan")).toBeUndefined();
    expect(getHelpContextLinks(subject)).toEqual([]);
  });
  it("provides common help to an active custom role without business permissions", () => {
    expect(slugs(actor([]))).toEqual(["bat-dau", "thong-bao", "bat-thong-bao", "xu-ly-loi", "bao-loi"]);
  });
  it("does not grant admin content from a role slug", () => {
    expect(slugs(actor([], { roleSlug: "admin" }))).not.toContain("nhom-quyen");
    expect(slugs(actor(allPermissions, { roleSlug: "new-role" }))).toHaveLength(HELP_ARTICLES.length);
  });
  it("matches sales workflow without delivery or approval instructions", () => {
    const articles = slugs(seededRole("sales"));
    expect(articles).toEqual(expect.arrayContaining(["tao-don", "sua-don", "link-tra-cuu", "mo-lai-don", "cap-nhat-thanh-toan"]));
    expect(articles).not.toEqual(expect.arrayContaining(["giao-hang"]));
    expect(articles).not.toContain("duyet-thanh-toan");
    expect(articles).not.toContain("huy-don");
  });
  it("documents shortage and cutting without implying ordinary status access", () => {
    const statusText = HELP_ARTICLES.find((article) => article.slug === "trang-thai-don")?.sections
      .flatMap((section) => [...(section.paragraphs ?? []), ...(section.steps ?? [])]).join(" ");
    const prepare = HELP_ARTICLES.find((article) => article.slug === "soan-hang");
    const prepareText = prepare?.sections.flatMap((section) => [...(section.paragraphs ?? []), ...(section.steps ?? []), section.note ?? ""]).join(" ");

    expect(statusText).toContain("không phải trạng thái để chuyển thẳng sang **Đang soạn**");
    expect(prepare?.summary).toContain("quy trình sản xuất");
    expect(prepareText).toContain("xác nhận đã cắt");
    expect(prepareText).toContain("không cấp quyền");
    expect(getHelpArticle(seededRole("coordinator"), "soan-hang")).toBeDefined();
    expect(getHelpArticle(seededRole("sales"), "soan-hang")).toBeUndefined();
  });
  it("matches coordinator, delivery and accountant defaults", () => {
    expect(slugs(seededRole("coordinator"))).toEqual(expect.arrayContaining(["dieu-phoi", "soan-hang", "giao-hang"]));
    const delivery = seededRole("delivery");
    expect(slugs(delivery)).toEqual(expect.arrayContaining(["nhan-don", "anh-giao-hang", "giao-hang"]));
    expect(sections(delivery, "dieu-phoi")).toEqual(["vehicle"]);
    expect(slugs(delivery)).not.toContain("duyet-thanh-toan");
    expect(slugs(seededRole("accountant"))).toEqual(expect.arrayContaining(["duyet-thanh-toan", "kiem-tra-giao-dich", "doi-soat"]));
  });
  it("filters admin subsections and their search text, even when list access is granted", () => {
    const subject = actor([P.USER.VIEW_LIST, P.ROLE.VIEW_LIST, P.PAYMENT.SETTINGS_VIEW]);
    expect(sections(subject, "nguoi-dung")).toEqual(["list"]);
    expect(sections(subject, "nhom-quyen")).toEqual(["read"]);
    expect(sections(subject, "cau-hinh-thanh-toan")).toEqual(["read"]);
    expect(searchHelpArticles(getHelpArticles(subject), "Đặt lại mật khẩu")).toEqual([]);
    expect(searchHelpArticles(getHelpArticles(subject), "Lưu chính sách")).toEqual([]);
  });
  it("requires the screen entry permissions as well as action permissions", () => {
    expect(slugs(actor([P.PAYMENT.APPROVE]))).not.toContain("duyet-thanh-toan");
    expect(slugs(actor([P.USER.UPDATE]))).not.toContain("nguoi-dung");
    expect(slugs(actor([P.ORDER.UPDATE_STATUS, P.ORDER.VIEW_DETAIL]))).not.toContain("huy-don");
    expect(slugs(actor([P.ORDER.CANCEL, P.ORDER.VIEW_DETAIL]))).toContain("huy-don");
    expect(slugs(actor([P.ORDER.UPDATE_STATUS, P.ORDER.VIEW_DETAIL]))).not.toContain("soan-hang");
  });
  it("does not expose linking from transaction view alone", () => {
    expect(sections(actor([P.PAYMENT.TRANSACTION_VIEW]), "kiem-tra-giao-dich")).toEqual(["review"]);
    expect(sections(actor([P.PAYMENT.TRANSACTION_VIEW, P.PAYMENT.APPROVE]), "kiem-tra-giao-dich")).toEqual(["review", "link"]);
  });
  it("does not offer photo-upload instructions when the current UI disables the uploader", () => {
    const subject = actor([P.ORDER.VIEW, P.ORDER.VIEW_DETAIL, P.ORDER.UPDATE_DELIVERY]);
    expect(slugs(subject)).toContain("nhan-don");
    expect(slugs(subject)).not.toContain("anh-giao-hang");
    expect(slugs({ ...subject, permissions: [...subject.permissions, P.ORDER.UPDATE_STATUS] })).toContain("anh-giao-hang");
  });
  it("removes articles and contextual links immediately when the supplied actor loses rights", () => {
    const before = actor([P.ORDER.CREATE]);
    const after = actor([]);
    expect(getHelpArticle(before, "tao-don")).toBeDefined();
    expect(getHelpArticle(after, "tao-don")).toBeUndefined();
    expect(getHelpArticle(after, "does-not-exist")).toBeUndefined();
    expect(getHelpContextLinks(after).some((link) => link.prefix === "/orders/create")).toBe(false);
  });
  it("normalizes Vietnamese case, accents and whitespace", () => {
    const articles = getHelpArticles(actor(allPermissions));
    expect(searchHelpArticles(articles, "  NHAN   DON ").map((article) => article.slug)).toContain("nhan-don");
    expect(searchHelpArticles(articles, "doi soat").map((article) => article.slug)).toContain("doi-soat");
    expect(searchHelpArticles(articles, "zzzznotfound")).toEqual([]);
    expect(searchHelpArticles(articles, " ")).toEqual(articles);
  });
  it("preserves search across highlighted text and filters proof steps by upload rights", () => {
    const subject = actor([P.ORDER.CREATE]);
    expect(sections(subject, "tao-don")).not.toContain("proof");
    expect(sections(actor([P.ORDER.CREATE, P.PAYMENT.UPDATE]), "tao-don")).toContain("proof");
    expect(searchHelpArticles(getHelpArticles(actor(allPermissions)), "bam luu trang thai thanh toan").map((article) => article.slug)).toContain("cap-nhat-thanh-toan");
  });
  it("keeps slugs/anchors unique and destinations resolvable", () => {
    expect(new Set(HELP_ARTICLES.map((article) => article.slug)).size).toBe(HELP_ARTICLES.length);
    for (const article of HELP_ARTICLES) {
      expect(article.sections.length).toBeGreaterThan(0);
      expect(new Set(article.sections.map((section) => section.id)).size).toBe(article.sections.length);
      for (const link of article.links ?? []) {
        expect(existsSync(resolve(`src/app/(dashboard)${link.href}/page.tsx`)), link.href).toBe(true);
      }
    }
    for (const link of getHelpContextLinks(actor(allPermissions))) {
      if (!link.href.includes("?")) expect(getHelpArticle(actor(allPermissions), link.href.slice("/help/".length))).toBeDefined();
    }
  });
  it("never serializes eligibility predicates or the permission catalog", () => {
    const data = JSON.stringify(getHelpArticles(actor(allPermissions)));
    expect(data).not.toContain('"audience"');
    for (const permission of allPermissions) expect(data).not.toContain(permission);
  });
});
