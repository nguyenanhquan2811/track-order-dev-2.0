import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthorizationError } from "@/modules/authz";
import { BUSINESS_ACTIONS as A } from "@/lib/authorization/business-actions";
import type { MyWorkItem, MyWorkResult, MyWorkTask } from "@/modules/orders/queries";
import { dashboardLocation, type DashboardSearchParams } from "../dashboardLocation";
import TasksError from "./error";
import Loading from "./loading";
import TasksPage from "./page";
import { MyWork } from "./MyWork";
import { taskFocusTarget } from "./TaskReturnFocus";

const { getMyWork, requireActor, authorize } = vi.hoisted(() => ({ getMyWork: vi.fn(), requireActor: vi.fn(), authorize: vi.fn() }));
vi.mock("@/modules/orders/queries", () => ({ getMyWork }));
vi.mock("@/modules/authz", () => ({ AuthorizationError: class AuthorizationError extends Error {}, requireActor }));
vi.mock("@/lib/authorization/authorize-business-action.server", () => ({ authorizeBusinessAction: authorize }));
vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error(href); } }));

const empty: MyWorkResult = {
  counts: { needs: 0, waiting: 0, done: 0 },
  needsSla: { overdue: 3, dueSoon: 9 },
  stageCounts: {}, matchedCount: 0, items: [], nextCursor: null,
};
const warehouse: Extract<MyWorkItem, { group: "needs" }> = {
  group: "needs", key: "order-42", orderId: 42, orderCode: "BH00042", stage: "PULLING", sla: "due-soon",
  responsibility: "department", targetTask: "stock",
  identity: { primary: { kind: "cutOrder", value: "LCT <42>" }, secondary: { kind: "cycle", value: "2" } },
};
const delivery: Extract<MyWorkItem, { group: "needs" }> = {
  group: "needs", key: "order-51", orderId: 51, orderCode: "BH00051", stage: "START", sla: "unavailable",
  responsibility: "personal", targetTask: null, identity: { primary: null, secondary: null },
};

async function render(searchParams: DashboardSearchParams = {}) {
  return renderToStaticMarkup(await MyWork({ params: searchParams, dates: dashboardLocation(searchParams).dates }));
}

function links(html: string) {
  return Array.from(html.matchAll(/<a\b[^>]* href="([^"]+)"/g), ([, href]) => new URL(href.replaceAll("&amp;", "&"), "https://local.invalid"));
}

function groupNav(html: string) {
  return html.match(/<nav\b[^>]*aria-label="Nhóm công việc"[^>]*>[\s\S]*?<\/nav>/)?.[0] ?? "";
}

beforeEach(() => {
  getMyWork.mockReset().mockResolvedValue(empty);
  requireActor.mockReset().mockResolvedValue({ id: 4, roleSlug: "other", isActive: true, permissions: [] });
  authorize.mockReset().mockReturnValue({ allowed: false });
});

describe("Công việc của tôi", () => {
  it("offers role-specific empty-work destinations only with matching permission and no refinements", async () => {
    requireActor.mockResolvedValue({ id: 8, roleSlug: "delivery", isActive: true, permissions: [] });
    authorize.mockReturnValue({ allowed: true });
    expect(await render()).toContain('href="/orders"');
    expect(authorize).toHaveBeenLastCalledWith(expect.objectContaining({ roleSlug: "delivery" }), A.ORDER.LIST_VIEW, undefined);

    requireActor.mockResolvedValue({ id: 9, roleSlug: "sales", isActive: true, permissions: [] });
    const sales = await render();
    expect(sales).toContain('href="/orders/create"');
    expect(authorize).toHaveBeenLastCalledWith(expect.objectContaining({ roleSlug: "sales" }), A.ORDER.CREATE_PAGE_VIEW, undefined);

    authorize.mockReturnValue({ allowed: false });
    expect(await render()).not.toContain('href="/orders/create"');
    expect(await render({ q: "BH" })).not.toContain('href="/orders"');
    expect(await render({ cursor: "20" })).not.toContain('href="/orders"');
    getMyWork.mockResolvedValue({ ...empty, counts: { needs: 1, waiting: 0, done: 0 } });
    expect(await render()).not.toContain('href="/orders/create"');
  });

  it("renders one group nav with four cards, separate pagination, and a distinct CTA only where provided", async () => {
    getMyWork.mockResolvedValue({ ...empty, counts: { needs: 75, waiting: 4, done: 2 }, matchedCount: 75, items: [warehouse, delivery], nextCursor: 51 });
    const html = await render();

    expect(getMyWork).toHaveBeenCalledExactlyOnceWith({ group: "needs", q: undefined, stage: undefined, sla: undefined, cursor: undefined });
    expect(html).toContain("Công việc của tôi");
    for (const [count, label] of [[75, "Cần xử lý"], [3, "Quá hạn"], [4, "Chờ phối hợp"], [2, "Đã làm hôm nay"]]) {
      expect(html).toContain(`${label}<strong>${count}</strong>`);
    }
    const cards = groupNav(html);
    expect(Array.from(html.matchAll(/<nav\b[^>]*aria-label="([^"]+)"/g), ([, label]) => label)).toEqual([
      "Nhóm công việc",
    ]);
    expect(html).toContain("Đang tải thêm công việc…");
    expect(links(cards).map(url => url.search)).toEqual(["?work=1", "?work=1&sla=overdue", "?work=1&group=waiting", "?work=1&group=done"]);
    expect(links(cards.match(/<a\b[^>]*aria-current="true"[^>]*>/)?.[0] ?? "").map(url => url.search)).toEqual(["?work=1"]);
    expect(html).toContain('id="order-42"');
    expect(html).toContain("Việc bộ phận");
    expect(html).toContain("Việc cá nhân");
    expect(html).toContain("Sắp đến hạn · 2 giờ");
    expect(html).toContain("Không hiện SLA");
    expect(html).toContain("75 đơn phù hợp");
    expect(html).toContain("<span>Mã đơn</span><span>Mức hạn</span><span>Thông tin đơn hàng</span><span>Công việc</span>");
    expect(html).toMatch(/>BH00042<\/a><span[^>]*>.*?Sắp đến hạn · 2 giờ<\/span><div[^>]*><strong>Lệnh cắt: LCT &lt;42&gt;<\/strong><small>Đợt: 2<\/small><\/div><div[^>]*><strong>Chụp ảnh nhập kho \(Kho\)<\/strong><small>Việc bộ phận<\/small><\/div>/);
    expect(html.match(/data-task-trigger="action"/g)).toHaveLength(1);
    expect(html).not.toMatch(/\/orders\/production|slaDeadline|Đổi tài khoản/);
    expect(links(html).filter(url => url.pathname.startsWith("/orders")).map(url => [url.pathname, [...url.searchParams]])).toEqual([
      ["/orders/42", [["returnTo", "/?work=1#order-42"]]],
      ["/orders/42", [["view", "actions"], ["task", "stock"], ["returnTo", "/?work=1#order-42"]]],
      ["/orders/51", [["returnTo", "/?work=1#order-51"]]],
    ]);
  });

  it.each([
    ["needs", "due-soon", "?work=1&q=BH"],
    ["needs", "overdue", "?work=1&sla=overdue&q=BH"],
    ["waiting", "overdue", "?work=1&group=waiting&q=BH"],
    ["done", "overdue", "?work=1&group=done&q=BH"],
  ])("marks exactly one current card for %s with %s, search and cursor", async (group, sla, expected) => {
    const cards = groupNav(await render({ group, sla, q: "BH", stage: "PULLING", cursor: "17" }));
    const active = Array.from(cards.matchAll(/<a\b[^>]*aria-current="true"[^>]*>/g), ([tag]) => tag).join("");
    expect(links(active).map(url => url.search)).toEqual([expected]);
  });

  it("gives the same four cards and their loading placeholders a two-column grid in narrow containers", () => {
    const css = readFileSync(new URL("./page.module.css", import.meta.url), "utf8");
    expect(css).toMatch(/\.metrics, \.skeletonMetrics\s*\{[^}]*grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/);
    expect(css).toMatch(/@container tasks \(max-width: 750px\)\s*\{[^]*?:is\(\.metrics, \.skeletonMetrics\)\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
    expect(css).not.toMatch(/\.tabs?\b/);
  });

  it.each<[MyWorkTask, string]>([
    ["check_stock", "Kiểm tra hàng"], ["prepare", "Xử lý soạn"], ["cut", "Lập lệnh cắt"],
    ["start_cutting", "Bắt đầu cắt"], ["finish_cutting", "Đã cắt xong"],
    ["pulling", "Đang kéo"], ["stock", "Xác nhận có hàng"],
    ["dispatch", "Phân công"], ["start", "Bắt đầu giao"], ["finish", "Hoàn tất giao"], ["pickup", "Bàn giao"],
  ])("names the %s action from targetTask rather than stage", async (targetTask, label) => {
    getMyWork.mockResolvedValue({ ...empty, matchedCount: 1, items: [{ ...warehouse, targetTask }] });
    const html = await render();
    const action = html.match(/<a data-task-trigger="action"[^>]*>[^<]+/)?.[0];
    expect(action).toContain(`aria-label="${label} – đơn BH00042">${label} `);
    expect(links(html).find(url => url.searchParams.get("view") === "actions")?.searchParams.get("task")).toBe(targetTask);
  });

  it("renders a Xem chi tiết link to the main order detail page when openDetail is set", async () => {
    getMyWork.mockResolvedValue({
      ...empty,
      matchedCount: 1,
      items: [{ ...delivery, targetTask: null, openDetail: true }],
    });
    const html = await render();
    const action = html.match(/<a data-task-trigger="action"[^>]*>[^<]+/)?.[0];
    expect(action).toContain('aria-label="Xem chi tiết – đơn BH00051">Xem chi tiết ');
    expect(links(html).filter(url => url.pathname === "/orders/51").map(url => [...url.searchParams])).toEqual([
      [["returnTo", "/?work=1#order-51"]],
      [["returnTo", "/?work=1#order-51"]],
    ]);
  });

  it("renders complaint replacement orders (BHxxxxx-KNn) in MyWork with identical row structure to standard orders", async () => {
    getMyWork.mockResolvedValue({
      ...empty,
      counts: { needs: 1, waiting: 0, done: 0 },
      matchedCount: 1,
      items: [
        {
          group: "needs",
          key: "order-88",
          orderId: 88,
          orderCode: "BH12345-KN1",
          stage: "DISPATCH",
          sla: "due-soon",
          responsibility: "personal",
          targetTask: "dispatch",
          complaintBadge: { code: "KN1", resolution: "COMPENSATE" },
          identity: {
            primary: { kind: "address", value: "12 Nguyễn Văn Linh" },
            secondary: { kind: "customer", value: "Minh Phát" },
          },
        },
      ],
    });
    const html = await render();
    expect(html).toContain(">BH12345-KN1</a>");
    expect(html).toContain("Phân công giao/nhận");
    expect(html).toContain('aria-label="Phân công – đơn BH12345-KN1">Phân công ');
  });

  it("renders open complaint tickets in Warehouse MyWork needs with direct accept/decide CTAs", async () => {
    getMyWork.mockResolvedValue({
      ...empty,
      counts: { needs: 1, waiting: 0, done: 0 },
      stageCounts: { COMPLAINT_CREATED: 1 },
      matchedCount: 1,
      items: [
        {
          group: "needs",
          key: "complaint-4",
          orderId: 200,
          orderCode: "BH00002 · KN1",
          stage: "COMPLAINT_CREATED",
          sla: "unavailable",
          responsibility: "department",
          targetTask: null,
          complaintTarget: {
            complaintId: 4,
            complaintCode: "KN1",
            task: "accept",
          },
          identity: {
            primary: { kind: "customer", value: "Công ty Minh Phát" },
            secondary: { kind: "complaint", value: "Giao thiếu 1 cuộn" },
          },
        },
      ],
    });
    const html = await render();
    expect(html).toContain('id="complaint-4"');
    expect(html).toContain(">BH00002 · KN1</a>");
    expect(html).toContain("Phiếu khiếu nại");
    expect(html).toContain("Tiếp nhận khiếu nại (Kho)");
    expect(html).toContain('aria-label="Tiếp nhận – đơn BH00002 · KN1">Tiếp nhận ');
    expect(html).toContain("/orders/200/complaints/4?task=accept");
  });

  it("keeps normalized search and report period on every card, but drops stage, SLA and cursor", async () => {
    getMyWork.mockResolvedValue({ ...empty, matchedCount: 62, items: [{
      group: "waiting", key: warehouse.key, orderId: warehouse.orderId, orderCode: warehouse.orderCode,
      stage: warehouse.stage, sla: warehouse.sla, identity: warehouse.identity,
    }], stageCounts: { PULLING: 62 }, nextCursor: 81 });
    const html = await render({ group: "waiting", q: "  bH  ", stage: "PULLING", sla: "due-soon", cursor: "17", period: "week", actorId: "3" });
    expect(getMyWork).toHaveBeenCalledExactlyOnceWith({ group: "waiting", q: "bH", stage: "PULLING", sla: "due-soon", cursor: 17 });
    expect(html).toContain("Đang chờ Kho");
    expect(html).not.toContain("Việc bộ phận");
    expect(html).toContain('action="/#tasks-title"');
    expect(html).toContain('maxLength="64"');
    expect(html).toContain('name="period" value="week"');
    expect(html).toMatch(/<details class="[^"]+"><summary[^>]+>Lọc[^<]*\(2\)/);
    expect(html).toContain('role="status">Đang lọc: Mã: bH · Chụp ảnh nhập kho (Kho) · Sắp đến hạn · 2 giờ');
    expect(html).not.toMatch(/name="(cursor|actorId)"|view=actions/);
    const urls = links(html);
    expect(urls.find(url => url.pathname === "/orders/42")?.searchParams.get("returnTo"))
      .toBe("/?work=1&group=waiting&stage=PULLING&sla=due-soon&q=bH&cursor=17&period=week#order-42");
    expect(links(groupNav(html)).map(url => url.search)).toEqual([
      "?work=1&q=bH&period=week", "?work=1&sla=overdue&q=bH&period=week",
      "?work=1&group=waiting&q=bH&period=week", "?work=1&group=done&q=bH&period=week",
    ]);
    expect(urls.map(url => url.search)).toEqual(expect.arrayContaining([
      "?work=1&group=waiting&stage=PULLING&sla=due-soon&q=bH&period=week",
    ]));
    expect(html).toContain("Đang tải thêm công việc…");
    expect(html).toContain("Trang đầu");
  });

  it("ignores SLA and stage on done and displays the latest action per matching order", async () => {
    getMyWork.mockResolvedValue({ ...empty, counts: { ...empty.counts, done: 1 }, matchedCount: 1, items: [
      { group: "done", orderId: 51, orderCode: "BH00051", identity: delivery.identity, key: "o-60", effect: "FINISH", performedAt: "2026-12-18T08:22:00.000Z" },
    ] });
    const html = await render({ group: "done", stage: "START", sla: "overdue", q: "BH" });
    expect(getMyWork).toHaveBeenCalledExactlyOnceWith({ group: "done", q: "BH", stage: undefined, sla: undefined, cursor: undefined });
    expect(html).not.toMatch(/name="(?:stage|sla)"|Không hiện SLA|view=actions/);
    expect(html).toContain("1 đơn phù hợp");
    expect(html).toContain("15:22");
    expect(html).toContain("Đã hoàn tất giao hàng");
    expect(html).toContain('id="o-60"');
    expect(links(html).filter(url => url.pathname === "/orders/51").map(url => url.searchParams.get("returnTo"))).toEqual([
      "/?work=1&group=done&q=BH#o-60",
    ]);
  });

  it("announces a stale cursor and preserves filters on first-page return with infinite scroll footer", async () => {
    getMyWork.mockResolvedValue({ ...empty, cursorReset: true, matchedCount: 40, items: [warehouse], nextCursor: 73 });
    const html = await render({ q: "BH", cursor: "999" });
    expect(html).toContain("Đang hiển thị trang đầu với bộ lọc hiện tại.");
    expect(html).not.toMatch(/cursor=999|Trang đầu|Trang sau/);
    expect(links(html).find(url => url.pathname === "/orders/42")?.searchParams.get("returnTo")).toBe("/?work=1&q=BH#order-42");
    expect(html).toContain("Đang tải thêm công việc…");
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
    expect(html).toContain('href="/?work=1&amp;group=waiting">Xóa bộ lọc');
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
    expect(failure).toContain('href="/?work=1&amp;group=waiting&amp;q=BH&amp;cursor=25#tasks-title">Thử lại');
    expect(failure).not.toMatch(/internal query failure|Chưa có việc/);
  });

  it("renders distinct loading and unexpected error UI", () => {
    const pending = renderToStaticMarkup(<Loading />);
    expect(pending).toContain('role="status"');
    expect(pending).toContain("Đang tải công việc…");
    expect(pending).not.toContain("Chưa có việc");
    expect(renderToStaticMarkup(<TasksError />)).toContain(">Thử lại</button>");
  });

  it("distinguishes hidden SLA from zero and does not link an unavailable KPI", async () => {
    getMyWork.mockResolvedValue({ ...empty, needsSla: null });
    const html = await render();
    expect(html).toContain("Quá hạn<small>Không hiện SLA</small>");
    expect(html).not.toMatch(/sla=overdue|value="due-soon"/);
    const bookmarked = groupNav(await render({ sla: "overdue", q: "BH" }));
    expect(bookmarked).toMatch(/<div\b[^>]*aria-current="true"[^>]*>.*Quá hạn<small>Không hiện SLA<\/small>/);
    expect(links(bookmarked)).toHaveLength(3);
  });

  it("redirects the legacy page without querying personal work or sending a fragment", async () => {
    await expect(TasksPage({ searchParams: Promise.resolve({ group: "waiting", stage: "PULLING", q: ["x", "y"], cursor: "3", period: "week" }) }))
      .rejects.toThrow("/?work=1&group=waiting&stage=PULLING&cursor=3&period=week");
    expect(getMyWork).not.toHaveBeenCalled();
  });

  it("restores the exact CTA or code; stale rows fall back to search, then heading", () => {
    const action = {}, code = {}, search = {}, title = {};
    const row = (hasAction: boolean) => ({
      hasAttribute: (key: string) => key === "data-task-row", closest: () => ({}),
      querySelector: (selector: string) => selector.includes('"action"') ? (hasAction ? action : null) : code,
    });
    const elements = new Map<string, object>([["order-42", row(true)], ["p-60", row(false)], ["tasks-search", search], ["tasks-title", title]]);
    const doc = { getElementById: (id: string) => elements.get(id) ?? null } as unknown as Document;
    expect(taskFocusTarget(doc, "#order-42", "needs", "action")).toBe(action);
    expect(taskFocusTarget(doc, "#p-60", "done", "action")).toBe(code);
    expect(taskFocusTarget(doc, "#p-60", "needs")).toBe(search);
    expect(taskFocusTarget(doc, "#order-99", "needs")).toBe(search);
    elements.delete("tasks-search");
    expect(taskFocusTarget(doc, "#%zz", "done")).toBe(title);
    expect(taskFocusTarget(doc, "", "done")).toBeNull();
  });
});
