import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ transition: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/infrastructure/commandTimer", () => ({
  withCommandTimer: (_name: string, command: () => Promise<unknown>) => command(),
}));
vi.mock("@/modules/authz/server/guards", () => ({
  AuthorizationError: class AuthorizationError extends Error {
    constructor(public readonly code: string) {
      super(code);
    }
  },
}));
vi.mock("./application/commands/assignDriver", () => ({ assignDriverCommand: vi.fn() }));
vi.mock("./application/commands/createOrder", () => ({ createOrderCommand: vi.fn() }));
vi.mock("./application/commands/photo/deletePhoto", () => ({ deletePhotoCommand: vi.fn() }));
vi.mock("./application/commands/photo/discardUploads", () => ({ discardUploadsCommand: vi.fn() }));
vi.mock("./application/commands/photo/finalizeUploads", () => ({ finalizeUploadsCommand: vi.fn() }));
vi.mock("./application/commands/photo/issueUploadUrl", () => ({ issueUploadUrlCommand: vi.fn() }));
vi.mock("./application/commands/deleteOrder", () => ({ deleteOrderCommand: vi.fn() }));
vi.mock("./application/commands/transitionOrderStatus", () => ({ transitionOrderStatusCommand: mocks.transition }));
vi.mock("./application/commands/updateBasicInfo", () => ({ updateBasicInfoCommand: vi.fn() }));
vi.mock("./application/commands/updateDeliveryFromPanel", () => ({ updateDeliveryFromPanelCommand: vi.fn() }));
vi.mock("./application/commands/updatePayment", () => ({ updatePaymentCommand: vi.fn() }));
vi.mock("./application/commands/saveOrderTablePreference", () => ({ saveOrdersTablePreference: vi.fn() }));

import { transitionOrderStatusCommand } from "./actions";
import { orderErrors } from "./domain/types";

describe("order Server Action result contract", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns command data on success", async () => {
    mocks.transition.mockResolvedValue({
      success: true,
      message: "Cập nhật trạng thái đơn hàng thành công.",
      data: { version: 4 },
    });

    await expect(transitionOrderStatusCommand({ orderId: 1 })).resolves.toEqual({
      success: true,
      message: "Cập nhật trạng thái đơn hàng thành công.",
      data: { version: 4 },
    });
  });

  it("returns an expected business error as data instead of rejecting", async () => {
    mocks.transition.mockResolvedValue({
      success: false,
      error: orderErrors.invalidStatusTransition("⚠ Thiếu thông tin điều phối"),
    });

    await expect(transitionOrderStatusCommand({ orderId: 1 })).resolves.toEqual({
      success: false,
      error: {
        code: "INVALID_STATUS_TRANSITION",
        message: "⚠ Thiếu thông tin điều phối.",
      },
    });
  });
});
