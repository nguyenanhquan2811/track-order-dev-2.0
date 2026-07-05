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
