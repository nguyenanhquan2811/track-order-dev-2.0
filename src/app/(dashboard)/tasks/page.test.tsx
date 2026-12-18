import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/modules/authz";
import type { DashboardWorkItem, DashboardWorkResult } from "@/modules/orders/queries";
import type { DashboardSearchParams } from "../dashboardLocation";
import TasksError from "./error";
import Loading from "./loading";
import TasksPage from "./page";
import { taskFocusTarget } from "./TaskReturnFocus";

const { getMyWork } = vi.hoisted(() => ({ getMyWork: vi.fn() }));
vi.mock("@/modules/orders/queries", () => ({ getMyWork }));
vi.mock("@/modules/authz", () => ({ AuthorizationError: class AuthorizationError extends Error {} }));

const empty: DashboardWorkResult = {
  counts: { needs: 0, waiting: 0, done: 0 },
  slaCounts: { overdue: 0, "due-soon": 0, "outside-window": 0, unavailable: 0 },
  stageCounts: {}, matchedCount: 0, items: [], nextCursor: null,
};
const warehouse: DashboardWorkItem = {
  key: "order-42", orderId: 42, orderCode: "BH00042", stage: "PULLING", sla: "due-soon", caseId: "test-case-do-not-render",
};
const delivery: DashboardWorkItem = {
  key: "order-51", orderId: 51, orderCode: "BH00051", stage: "START", sla: "unavailable",
};

async function render(searchParams: DashboardSearchParams = {}) {
  return renderToStaticMarkup(await TasksPage({ searchParams: Promise.resolve(searchParams) }));
}

function links(html: string) {
  return Array.from(html.matchAll(/<a\b[^>]* href="([^"]+)"/g), ([, href]) => new URL(href.replaceAll("&amp;", "&"), "https://local.invalid"));
}

beforeEach(() => {
  getMyWork.mockReset().mockResolvedValue(empty);
});

describe("Công việc của tôi", () => {
  it("renders the three groups, marked current, and only order preview links with scoped anchors", async () => {
    getMyWork.mockResolvedValue({ ...empty, counts: { needs: 75, waiting: 4, done: 2 }, matchedCount: 75, items: [warehouse, delivery], nextCursor: 51 });
    const html = await render();

    expect(getMyWork).toHaveBeenCalledExactlyOnceWith({ group: "needs", q: undefined, stage: undefined, sla: undefined, cursor: undefined });
    expect(html).toContain("Công việc của tôi");
    for (const [count, label] of [[75, "Cần xử lý"], [4, "Chờ phối hợp"], [2, "Đã làm hôm nay"]]) {
      expect(html).toContain(`<strong>${count}</strong>${label}`);
    }
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toContain('id="order-42"');
    expect(html).toContain("Việc bộ phận");
    expect(html).toContain("Việc cá nhân");
    expect(html).toContain("Sắp đến hạn · 2 giờ");
    expect(html).toContain("Không hiện SLA");
    expect(html).toContain("75 đơn phù hợp");
    expect(html).not.toMatch(/test-case-do-not-render|\/orders\/production|view=actions|slaDeadline|Đổi tài khoản/);
    expect(links(html).filter(url => url.pathname.startsWith("/orders")).map(url => [url.pathname, [...url.searchParams]])).toEqual([
      ["/orders/42", [["returnTo", "/tasks#order-42"]]],
      ["/orders/51", [["returnTo", "/tasks#order-51"]]],
    ]);
  });

  it("sends the normalized search, step, SLA and cursor to the scoped query; clears cursor on filter/tab changes", async () => {
    getMyWork.mockResolvedValue({ ...empty, matchedCount: 62, items: [warehouse], stageCounts: { PULLING: 62 }, nextCursor: 81 });
    const html = await render({ group: "waiting", q: "  bH  ", stage: "PULLING", sla: "due-soon", cursor: "17", period: "week", actorId: "3" });
    expect(getMyWork).toHaveBeenCalledExactlyOnceWith({ group: "waiting", q: "bH", stage: "PULLING", sla: "due-soon", cursor: 17 });
    expect(html).toContain("Đang chờ Kho");
    expect(html).not.toContain("Việc bộ phận");
    expect(html).toContain('action="/tasks"');
    expect(html).toContain('maxLength="64"');
    expect(html).not.toMatch(/name="(cursor|period|actorId)"/);
    const urls = links(html);
    expect(urls.find(url => url.pathname === "/orders/42")?.searchParams.get("returnTo"))
      .toBe("/tasks?group=waiting&stage=PULLING&sla=due-soon&q=bH&cursor=17#order-42");
    expect(urls.map(url => url.search)).toEqual(expect.arrayContaining([
      "?q=bH", "?group=done&q=bH", "?group=waiting&stage=PULLING&sla=due-soon&q=bH", "?group=waiting&stage=PULLING&sla=due-soon&q=bH&cursor=81",
    ]));
  });

  it("ignores SLA and stage on done and preserves distinct event keys for one order", async () => {
    getMyWork.mockResolvedValue({ ...empty, counts: { ...empty.counts, done: 2 }, matchedCount: 2, items: [
      { ...delivery, key: "o-60", stage: null, effect: "FINISH", performedAt: "2026-12-18T08:22:00.000Z" },
      { ...delivery, key: "o-59", stage: null, effect: "START", performedAt: "2026-12-18T08:12:00.000Z" },
    ] });
    const html = await render({ group: "done", stage: "START", sla: "overdue", q: "BH" });
    expect(getMyWork).toHaveBeenCalledExactlyOnceWith({ group: "done", q: "BH", stage: undefined, sla: undefined, cursor: undefined });
    expect(html).not.toMatch(/name="(?:stage|sla)"|Không hiện SLA/);
    expect(html).toContain("2 lượt xử lý phù hợp");
    expect(html).toContain("15:22");
    expect(html).toContain("Đã hoàn tất giao hàng");
    expect(html).toContain('id="o-60"');
    expect(html).toContain('id="o-59"');
    expect(links(html).filter(url => url.pathname === "/orders/51").map(url => url.searchParams.get("returnTo"))).toEqual([
      "/tasks?group=done&q=BH#o-60", "/tasks?group=done&q=BH#o-59",
    ]);
  });

  it("announces a stale cursor and preserves filters on first-page return and next-page links", async () => {
    getMyWork.mockResolvedValue({ ...empty, cursorReset: true, matchedCount: 40, items: [warehouse], nextCursor: 73 });
    const html = await render({ q: "BH", cursor: "999" });
    expect(html).toContain("Đang hiển thị trang đầu với bộ lọc hiện tại.");
    expect(html).not.toMatch(/cursor=999|Trang đầu/);
    expect(links(html).find(url => url.pathname === "/orders/42")?.searchParams.get("returnTo")).toBe("/tasks?q=BH#order-42");
    expect(links(html).some(url => url.search === "?q=BH&cursor=73")).toBe(true);
  });

  it("reports a malformed cursor without passing it to the query", async () => {
    const html = await render({ cursor: "1.5" });
    expect(getMyWork).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ cursor: undefined }));
    expect(html).toContain("Vị trí trang không còn hợp lệ");
  });

  it("distinguishes empty groups and no matches, and clears filters within the group", async () => {
    expect(await render()).toContain("Chưa có việc trong nhóm này");
    const html = await render({ group: "waiting", q: "not-found", stage: "PULLING" });
    expect(html).toContain("Không tìm thấy kết quả phù hợp");
    expect(html).toContain("Xóa bộ lọc");
    expect(html).toContain('href="/tasks?group=waiting">Xóa bộ lọc');
  });

  it("renders denied without retry; other read failures retry in context without exposing exception text", async () => {
    getMyWork.mockRejectedValueOnce(new AuthorizationError("internal authz", "UNAUTHORIZED"));
    const denied = await render();
    expect(denied).toContain("Bạn không có quyền xem công việc");
    expect(denied).not.toMatch(/Thử lại|internal authz|Chưa có việc|Nhóm công việc/);
    getMyWork.mockRejectedValueOnce(new Error("internal query failure"));
    const failure = await render({ group: "waiting", q: "BH", cursor: "25" });
    expect(failure).toContain('role="alert"');
    expect(failure).toContain("Không thể tải công việc");
    expect(failure).toContain('href="/tasks?group=waiting&amp;q=BH&amp;cursor=25">Thử lại');
    expect(failure).not.toMatch(/internal query failure|Chưa có việc/);
  });

  it("renders distinct loading and unexpected error UI", () => {
    const pending = renderToStaticMarkup(<Loading />);
    expect(pending).toContain('role="status">Đang tải công việc…');
    expect(pending).not.toContain("Chưa có việc");
    expect(renderToStaticMarkup(<TasksError />)).toContain(">Thử lại</button>");
  });

  it("chooses the exact event row, then search or heading for missing rows", () => {
    const row = { hasAttribute: (name: string): boolean => name === "data-task-row" };
    const search = { hasAttribute: () => false };
    const title = { hasAttribute: () => false };
    const elements = new Map([["p-60", row], ["tasks-search", search], ["tasks-title", title]]);
    const doc = { getElementById: (id: string) => elements.get(id) ?? null } as Document;
    expect(taskFocusTarget(doc, "#p-60", true)).toBe(row);
    expect(taskFocusTarget(doc, "#p-59", true)).toBe(search);
    expect(taskFocusTarget(doc, "#p-59", false)).toBe(title);
    expect(taskFocusTarget(doc, "#%zz", false)).toBe(title);
    expect(taskFocusTarget(doc, "", true)).toBeNull();
  });
});
