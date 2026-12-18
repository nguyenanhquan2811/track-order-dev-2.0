import { describe, expect, it } from "vitest";
import { taskLocation, taskOrderHref, taskReturn } from "./taskLocation";

describe("personal work navigation", () => {
  it("round trips the selected row, search, stage, SLA and page through the preview", () => {
    const input = taskLocation({ group: "waiting", q: " BH & 10 ", stage: "PULLING", sla: "overdue", cursor: "77" });
    const preview = new URL(taskOrderHref({ key: "order-9", orderId: 9 }, input), "https://local.invalid");
    expect(preview.pathname).toBe("/orders/9");
    expect([...preview.searchParams.keys()]).toEqual(["returnTo"]);
    expect(taskReturn(preview.searchParams.get("returnTo"), 9)).toBe("/tasks?group=waiting&stage=PULLING&sla=overdue&q=BH+%26+10&cursor=77#order-9");
  });
  it("retains history anchors but drops unrelated filters, identity overrides and forged anchors", () => {
    expect(taskReturn("/tasks?group=done&actor=9&stage=CUT&sla=overdue#p-abc-1", 7)).toBe("/tasks?group=done#p-abc-1");
    expect(taskReturn("/tasks?cursor=-1&q=x&q=y&caseId=7#order-99", 7)).toBe("/tasks#order-7");
  });
  it.each(["//outside.invalid/tasks", "https://outside.invalid/tasks", "/tasks/../admin", "/tasks\\x", "/tasks\n", ["/tasks"]])("rejects a non-canonical destination %j", raw => {
    expect(taskReturn(raw, 7)).toBeNull();
  });
});
