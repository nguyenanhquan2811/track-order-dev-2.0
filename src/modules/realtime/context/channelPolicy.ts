export interface RealtimeChannelTopology {
  personalToken?: string;
  globalToken?: string;
  hasPersonalChannel: boolean;
  hasGlobalChannel: boolean;
}

export interface RealtimeChannelSyncPlan {
  removePersonalChannel: boolean;
  removeGlobalChannel: boolean;
  createPersonalChannel: boolean;
  createGlobalChannel: boolean;
}

/**
 * Channel chỉ cần được tạo lại khi topic thay đổi hoặc channel cũ đã đóng.
 * Việc access token thay đổi không thuộc topology và được xử lý bằng setAuth().
 */
export function getRealtimeChannelSyncPlan(
  current: RealtimeChannelTopology,
  next: Pick<RealtimeChannelTopology, "personalToken" | "globalToken">,
): RealtimeChannelSyncPlan {
  const personalTopicChanged = current.personalToken !== next.personalToken;
  const globalTopicChanged = current.globalToken !== next.globalToken;

  return {
    removePersonalChannel: current.hasPersonalChannel && personalTopicChanged,
    removeGlobalChannel: current.hasGlobalChannel
      && (globalTopicChanged || !next.globalToken),
    createPersonalChannel: Boolean(next.personalToken)
      && (personalTopicChanged || !current.hasPersonalChannel),
    createGlobalChannel: Boolean(next.globalToken)
      && (globalTopicChanged || !current.hasGlobalChannel),
  };
}
