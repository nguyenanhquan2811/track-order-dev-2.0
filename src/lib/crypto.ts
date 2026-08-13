import crypto from 'crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96-bit IV recommended for GCM
const AUTH_TAG_LENGTH = 16;

/**
 * Lấy encryption key từ env.
 * Key phải là chuỗi hex 64 ký tự (32 bytes).
 */
function getKey(): Buffer {
  const hex = process.env.TRACKING_ENCRYPTION_KEY;
  if (!hex || hex.length !== 64) {
    throw new Error(
      'TRACKING_ENCRYPTION_KEY phải là chuỗi hex 64 ký tự (32 bytes). ' +
      'Generate bằng: openssl rand -hex 32'
    );
  }
  return Buffer.from(hex, 'hex');
}

/**
 * Mã hoá orderCode bằng AES-256-GCM.
 * Trả về chuỗi URL-safe: `{iv_hex}.{ciphertext_hex}.{authTag_hex}`
 */
export function encryptOrderCode(orderCode: string): string {
  const key = getKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });

  let encrypted = cipher.update(orderCode, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  const authTag = cipher.getAuthTag().toString('hex');

  // Dùng dấu chấm (.) thay vì dấu hai chấm (:) để URL-safe hơn
  return `${iv.toString('hex')}.${encrypted}.${authTag}`;
}

/**
 * Giải mã token trả về orderCode gốc.
 * Throw lỗi nếu token không hợp lệ hoặc bị tamper.
 */
export function decryptOrderCode(token: string): string {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Token không hợp lệ');
  }

  const [ivHex, ciphertextHex, authTagHex] = parts;
  const key = getKey();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(authTagHex, 'hex');

  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(ciphertextHex, 'hex', 'utf8');
  decrypted += decipher.final('utf8');

  return decrypted;
}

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
): RealtimeCredentials | null {
  const jwtSecret = process.env.SUPABASE_JWT_SECRET;
  if (!jwtSecret) return null;

  const now = Math.floor(Date.now() / 1000);
  const expiresAt = now + 60 * 60;
  const channelToken = computeChannelToken(userId);
  const hasOrderView = permissions.includes('order:view');
  const globalChannelToken = hasOrderView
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
