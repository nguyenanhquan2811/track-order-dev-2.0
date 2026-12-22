import type { ChangeEvent, ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardDateFilter from "./DashboardDateFilter";

const push = vi.hoisted(() => vi.fn());
const startNavigation = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/shared/context/LoadingContext", () => ({ useLoading: () => ({ startNavigation }) }));

type ElementProps = {
  children?: ReactElement<ElementProps> | ReactElement<ElementProps>[];
  onChange?: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => void;
  type?: string;
};

function findElements(node: ReactElement<ElementProps>, predicate: (el: ReactElement<ElementProps>) => boolean): ReactElement<ElementProps>[] {
  const matches: ReactElement<ElementProps>[] = predicate(node) ? [node] : [];
  const children = node.props?.children;
  const list = Array.isArray(children) ? children : children ? [children] : [];
  for (const child of list) {
    if (child && typeof child === "object" && "props" in child) {
      matches.push(...findElements(child, predicate));
    }
  }
  return matches;
}

describe("DashboardDateFilter", () => {
  beforeEach(() => {
    push.mockClear();
    startNavigation.mockClear();
  });

  it("keeps work=0 when switching to a preset period", () => {
    const tree = DashboardDateFilter({ defaultStartDate: "2026-12-01", defaultEndDate: "2026-12-21", defaultPeriod: "month" }) as ReactElement<ElementProps>;
    const [select] = findElements(tree, (el) => el.type === "select");
    select.props.onChange?.({ target: { value: "week" } } as ChangeEvent<HTMLSelectElement>);
    expect(startNavigation).toHaveBeenCalledOnce();
    expect(push).toHaveBeenCalledExactlyOnceWith("/?work=0&period=week", { scroll: false });
  });

  it("keeps work=0 when switching to custom via the period selector", () => {
    const tree = DashboardDateFilter({ defaultStartDate: "2026-12-01", defaultEndDate: "2026-12-21", defaultPeriod: "month" }) as ReactElement<ElementProps>;
    const [select] = findElements(tree, (el) => el.type === "select");
    select.props.onChange?.({ target: { value: "custom" } } as ChangeEvent<HTMLSelectElement>);
    expect(push).toHaveBeenCalledExactlyOnceWith("/?work=0&period=custom&startDate=2026-12-01&endDate=2026-12-21", { scroll: false });
  });

  it("keeps work=0 when changing start or end date inputs and clamps inverted ranges", () => {
    const tree = DashboardDateFilter({ defaultStartDate: "2026-12-10", defaultEndDate: "2026-12-20", defaultPeriod: "custom" }) as ReactElement<ElementProps>;
    const [startInput, endInput] = findElements(tree, (el) => el.type === "input");

    startInput.props.onChange?.({ target: { value: "2026-12-25", validity: { valid: true } } } as unknown as ChangeEvent<HTMLInputElement>);
    expect(push).toHaveBeenLastCalledWith("/?work=0&period=custom&startDate=2026-12-25&endDate=2026-12-25", { scroll: false });

    endInput.props.onChange?.({ target: { value: "2026-12-05", validity: { valid: true } } } as unknown as ChangeEvent<HTMLInputElement>);
    expect(push).toHaveBeenLastCalledWith("/?work=0&period=custom&startDate=2026-12-05&endDate=2026-12-05", { scroll: false });
  });
});
