import crypto from 'crypto';
import { REALTIME_TOKEN_TTL_SECONDS } from './realtimeTokenPolicy';

/**
 * Tính HMAC-SHA256 của userId dùng CHANNEL_SECRET để tạo channel token bảo mật.
 * Token này được dùng làm suffix cho tên Supabase Realtime channel CÁ NHÂN.
 *
 * @param userId - ID người dùng
 * @returns 16 ký tự hex đầu của HMAC-SHA256
 */
export function computeChannelToken(userId: number): string {
  const secret = process.env.CHANNEL_SECRET;
  if (!secret) {
    throw new Error('CHANNEL_SECRET chưa được cấu hình trong env.');
  }
  return crypto
    .createHmac('sha256', secret)
    .update(String(userId))
    .digest('hex')
    .slice(0, 16);
}

/**
 * Tính HMAC-SHA256 của chuỗi cố định 'global_order_refresh' để tạo channel token
 * dùng chung cho tất cả authorized users (kênh global realtime).
 *
 * Giống computeChannelToken nhưng input là hằng số, không phải userId —
 * nên tất cả user được phép đều dùng chung một channel name bảo mật.
 * Attacker không thể đoán tên kênh nếu không có CHANNEL_SECRET.
 *
 * @returns 16 ký tự hex đầu của HMAC-SHA256
 */
export function computeGlobalChannelToken(): string {
  const secret = process.env.CHANNEL_SECRET;
  if (!secret) {
    throw new Error('CHANNEL_SECRET chưa được cấu hình trong env.');
  }
  return crypto
    .createHmac('sha256', secret)
    .update('global_order_refresh')
    .digest('hex')
    .slice(0, 16);
}

export interface RealtimeCredentials {
  accessToken: string;
  accessTokenExpiresAt: number;
  channelToken: string;
  globalChannelToken?: string;
}

/**
 * Tạo JWT ngắn hạn cho Supabase Realtime Authorization.
 *
 * SUPABASE_JWT_SECRET là Legacy JWT secret trong Supabase Dashboard. Nếu thiếu
 * secret, private Realtime bị vô hiệu hóa; app không fallback về public channel.
 */
export function createRealtimeCredentials(
  userId: number,
  permissions: string[],
  sessionVersion: number,
  authorizationVersion: number,
): RealtimeCredentials | null {
  const jwtSecret = process.env.SUPABASE_JWT_SECRET;
  if (!jwtSecret) return null;

  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + REALTIME_TOKEN_TTL_SECONDS;
  const channelToken = computeChannelToken(userId);
  const canReceiveGlobalOrderRefresh = permissions.some(
    (code) => code === 'order:view' || code === 'order:view:detail' || code === 'production:view',
  );
  const globalChannelToken = canReceiveGlobalOrderRefresh
    ? computeGlobalChannelToken()
    : undefined;

  const header = { alg: 'HS256', typ: 'JWT' };
  const payload = {
    aud: 'authenticated',
    role: 'authenticated',
    sub: String(userId),
    iat: now,
    exp: expiresAt,
    channel_token: channelToken,
    global_channel_token: globalChannelToken,
    permissions,
    session_version: sessionVersion,
    authorization_version: authorizationVersion,
  };

  const encodedHeader = Buffer.from(JSON.stringify(header)).toString('base64url');
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const unsignedToken = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', jwtSecret)
    .update(unsignedToken)
    .digest('base64url');

  return {
    accessToken: `${unsignedToken}.${signature}`,
    accessTokenExpiresAt: expiresAt * 1000,
    channelToken,
    globalChannelToken,
  };
}
