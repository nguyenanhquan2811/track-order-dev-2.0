import { describe, expect, it } from "vitest";
import { getRealtimeChannelSyncPlan } from "./channelPolicy";

describe("getRealtimeChannelSyncPlan", () => {
  it("giữ nguyên channel khi chỉ access token thay đổi", () => {
    expect(getRealtimeChannelSyncPlan({
      personalToken: "personal-a",
      globalToken: "global-a",
      hasPersonalChannel: true,
      hasGlobalChannel: true,
    }, {
      personalToken: "personal-a",
      globalToken: "global-a",
    })).toEqual({
      removePersonalChannel: false,
      removeGlobalChannel: false,
      createPersonalChannel: false,
      createGlobalChannel: false,
    });
  });

  it("chỉ thay channel có topic thay đổi", () => {
    expect(getRealtimeChannelSyncPlan({
      personalToken: "personal-a",
      globalToken: "global-a",
      hasPersonalChannel: true,
      hasGlobalChannel: true,
    }, {
      personalToken: "personal-a",
      globalToken: "global-b",
    })).toEqual({
      removePersonalChannel: false,
      removeGlobalChannel: true,
      createPersonalChannel: false,
      createGlobalChannel: true,
    });
  });

  it("tạo lại channel đã đóng dù topic không đổi", () => {
    expect(getRealtimeChannelSyncPlan({
      personalToken: "personal-a",
      globalToken: "global-a",
      hasPersonalChannel: false,
      hasGlobalChannel: false,
    }, {
      personalToken: "personal-a",
      globalToken: "global-a",
    })).toMatchObject({
      createPersonalChannel: true,
      createGlobalChannel: true,
    });
  });
});
