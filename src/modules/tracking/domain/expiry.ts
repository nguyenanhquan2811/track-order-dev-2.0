import { TRACKING_EXPIRY_DAYS } from "../constants";

export function expiryAfterDelivery(deliveredAt: Date): Date {
  return new Date(deliveredAt.getTime() + TRACKING_EXPIRY_DAYS * 24 * 60 * 60 * 1000);
}

export function effectiveTrackingExpiry(
  tokenExpiresAt: Date | null,
  deliveredAt: Date | null,
): Date | null {
  const deliveryExpiry = deliveredAt ? expiryAfterDelivery(deliveredAt) : null;
  if (tokenExpiresAt && deliveryExpiry) {
    return new Date(Math.min(tokenExpiresAt.getTime(), deliveryExpiry.getTime()));
  }
  return tokenExpiresAt ?? deliveryExpiry;
}
