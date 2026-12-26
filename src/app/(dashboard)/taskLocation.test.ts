import { describe, expect, it } from "vitest";
import { taskComplaintHref, taskComplaintReturn, taskLocation, taskOrderHref, taskReturn } from "./taskLocation";
import { dashboardReturn } from "./dashboardLocation";

describe("personal work navigation", () => {
  it("round trips complaint task links and preserves return focus on complaint rows", () => {
    const input = taskLocation({ group: "needs", q: "BH00002", stage: "COMPLAINT_CREATED" });
    const actionUrl = new URL(
      taskComplaintHref({ key: "complaint-4", orderId: 200 }, 4, input, {}, "accept"),
      "https://local.invalid",
    );
    expect(actionUrl.pathname).toBe("/orders/200/complaints/4");
    expect(actionUrl.searchParams.get("task")).toBe("accept");
    expect(taskComplaintReturn(actionUrl.searchParams.get("returnTo"), 4)).toBe(
      "/?work=1&stage=COMPLAINT_CREATED&q=BH00002#complaint-4",
    );
  });
  it("round trips the selected row, search, stage, SLA and page through the preview", () => {
    const input = taskLocation({ group: "waiting", q: " BH & 10 ", stage: "PULLING", sla: "overdue", cursor: "77" });
    const preview = new URL(taskOrderHref({ key: "order-9", orderId: 9 }, input), "https://local.invalid");
    expect(preview.pathname).toBe("/orders/9");
    expect([...preview.searchParams.keys()]).toEqual(["returnTo"]);
    expect(taskReturn(preview.searchParams.get("returnTo"), 9)).toBe("/?work=1&group=waiting&stage=PULLING&sla=overdue&q=BH+%26+10&cursor=77#order-9");
  });
  it("retains history anchors but drops unrelated filters, identity overrides and forged anchors", () => {
    expect(taskReturn("/tasks?group=done&actor=9&stage=CUT&sla=overdue#p-abc-1", 7)).toBe("/?work=1&group=done#p-abc-1");
    expect(taskReturn("/tasks?cursor=-1&q=x&q=y&caseId=7#order-99", 7)).toBe("/?work=1#order-7");
    expect(taskReturn("/?work=1&group=done#order-7", 7)).toBe("/?work=1&group=done#tasks-title");
    expect(taskReturn("/?work=1&group=waiting#p-abc", 7)).toBe("/?work=1&group=waiting#order-7");
  });
  it("preserves only validated report dates without mixing monitoring filters", () => {
    expect(taskReturn("/?work=1&q=one%00two&monitor=1&period=custom&startDate=2026-12-18&endDate=2026-02-31", 7))
      .toBe("/?work=1&period=custom&startDate=2026-12-18#order-7");
    expect(dashboardReturn("/?work=0&work=1", 7)).toBeNull();
    expect(dashboardReturn("/monitoring?group=waiting", 7)).toBeNull();
  });
  it.each(["//outside.invalid/tasks", "https://outside.invalid/tasks", "/tasks/../admin", "/tasks/%2e%2e", "/%74asks", "/tasks\\x", "/tasks\n", "/?work=1&work=1", "/?work=0", "/?q=BH", ["/tasks"]])("rejects a non-canonical destination %j", raw => {
    expect(taskReturn(raw, 7)).toBeNull();
  });
});
