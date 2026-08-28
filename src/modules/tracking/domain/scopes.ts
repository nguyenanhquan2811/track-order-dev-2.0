export const TRACKING_SCOPES = {
  ORDER_STATUS: "order:status",
  ORDER_DELIVERY: "order:delivery",
  ORDER_PHOTOS: "order:photos",
  PAYMENT_VIEW: "payment:view",
  PAYMENT_EVIDENCE_CREATE: "payment:evidence:create",
} as const;

export type TrackingScope = typeof TRACKING_SCOPES[keyof typeof TRACKING_SCOPES];

export function parseTrackingScopes(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((scope): scope is string => typeof scope === "string")
    : [];
}

