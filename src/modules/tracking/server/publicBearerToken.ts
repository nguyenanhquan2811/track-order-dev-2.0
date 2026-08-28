import "server-only";

import { TrackingLookupError } from "../application/resolvePublicTrackingGrant";

export function readPublicTrackingBearer(authorization: string | null): string {
  if (!authorization?.startsWith("Bearer ")) {
    throw new TrackingLookupError(400, "Thiếu thông tin xác thực của link theo dõi.");
  }
  const token = authorization.slice("Bearer ".length).trim();
  if (!token) {
    throw new TrackingLookupError(400, "Thiếu thông tin xác thực của link theo dõi.");
  }
  return token;
}

