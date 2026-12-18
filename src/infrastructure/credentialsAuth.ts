import "server-only";

import bcrypt from "bcryptjs";
import { CredentialsSignin } from "@auth/core/errors";
import { prisma } from "@/infrastructure/db";
import { consumeDistributedRateLimit } from "@/infrastructure/distributedRateLimit";
import { getClientIpFromHeaders } from "@/infrastructure/getClientIp";
import type { RoleSlug } from "@/types/auth";

const LOGIN_PRECHECK_LIMIT = { limit: 30, windowSecs: 60 } as const;
const LOGIN_IP_LIMIT = { limit: 7, windowSecs: 60 } as const;
const LOGIN_ACCOUNT_LIMIT = { limit: 10, windowSecs: 300 } as const;
const DUMMY_PASSWORD_HASH = "$2b$12$UBvSIPqIS83WBk7hi5oyLeh2H/eY3XEqs1aNoLw2qb3c.nyRDv2yC";

export class InactiveAccountError extends CredentialsSignin {
  code = "INACTIVE_ACCOUNT";
}

export class IncorrectPasswordError extends CredentialsSignin {
  code = "INCORRECT_PASSWORD";
}

export class CaptchaVerificationError extends CredentialsSignin {
  code = "CAPTCHA_FAILED";
}

export class LoginRateLimitedError extends CredentialsSignin {
  code = "RATE_LIMITED";
}

interface CredentialUserRecord {
  id: number;
  name: string;
  phone_number: string;
  password: string;
  isActive: boolean;
  roleId: number | null;
  sessionVersion: number;
  authorizationVersion: number;
  role: {
    slug: string;
    rolePermissions: Array<{ permission: { code: string } }>;
  } | null;
}

export interface CredentialAuthDependencies {
  consumeRateLimit: typeof consumeDistributedRateLimit;
  verifyTurnstile: (token: string, ip: string) => Promise<boolean>;
  findUser: (phone: string) => Promise<CredentialUserRecord | null>;
  comparePassword: (plainText: string, hash: string) => Promise<boolean>;
}

async function verifyTurnstile(token: string, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret || !token) return false;

  try {
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ secret, response: token, remoteip: ip }),
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    if (!response.ok) return false;
    const result = await response.json() as { success?: boolean };
    return result.success === true;
  } catch {
    return false;
  }
}

const defaultDependencies: CredentialAuthDependencies = {
  consumeRateLimit: consumeDistributedRateLimit,
  verifyTurnstile,
  findUser: (phone) => prisma.user.findUnique({
    where: { phone_number: phone },
    include: {
      role: {
        include: {
          rolePermissions: { include: { permission: true } },
        },
      },
    },
  }),
  comparePassword: bcrypt.compare,
};

export async function authorizeCredentials(
  credentials: Partial<Record<"phone" | "password" | "turnstileResponse", unknown>>,
  request: Request,
  dependencies: CredentialAuthDependencies = defaultDependencies,
) {
  const ip = getClientIpFromHeaders(request.headers);
  const precheck = await dependencies.consumeRateLimit({
    identifier: ip,
    route: "auth:login:precheck",
    ...LOGIN_PRECHECK_LIMIT,
  });
  if (!precheck.allowed) throw new LoginRateLimitedError();

  const phone = typeof credentials.phone === "string" ? credentials.phone.trim() : "";
  const password = typeof credentials.password === "string" ? credentials.password : "";
  const turnstileToken = typeof credentials.turnstileResponse === "string"
    ? credentials.turnstileResponse
    : "";

  if (!await dependencies.verifyTurnstile(turnstileToken, ip)) {
    throw new CaptchaVerificationError();
  }

  const [ipLimit, accountLimit] = await Promise.all([
    dependencies.consumeRateLimit({ identifier: ip, route: "auth:login:ip", ...LOGIN_IP_LIMIT }),
    dependencies.consumeRateLimit({
      identifier: phone || "unknown",
      route: "auth:login:account",
      ...LOGIN_ACCOUNT_LIMIT,
    }),
  ]);
  if (!ipLimit.allowed || !accountLimit.allowed) throw new LoginRateLimitedError();
  if (!phone || !password) return null;

  const user = await dependencies.findUser(phone);
  const passwordMatches = await dependencies.comparePassword(
    password,
    user?.password ?? DUMMY_PASSWORD_HASH,
  );
  if (!user) return null;
  if (!passwordMatches) throw new IncorrectPasswordError();
  if (!user.isActive || !user.roleId || !user.role) throw new InactiveAccountError();

  return {
    id: String(user.id),
    name: user.name,
    phone: user.phone_number,
    roleId: user.roleId,
    roleSlug: user.role.slug as RoleSlug,
    permissions: user.role.rolePermissions.map((item) => item.permission.code),
    active: user.isActive,
    sessionVersion: user.sessionVersion,
    authorizationVersion: user.authorizationVersion,
  };
}
