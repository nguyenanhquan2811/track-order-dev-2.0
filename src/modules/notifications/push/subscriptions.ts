import "server-only";

import { z } from "zod";
import { prisma } from "@/infrastructure/db";

const endpointSchema = z.string().trim().max(4_096).url().refine(
  (value) => new URL(value).protocol === "https:",
  "Push endpoint must use HTTPS",
);

export const pushSubscriptionInputSchema = z.object({
  deviceId: z.string().uuid(),
  endpoint: endpointSchema,
  expirationTime: z.number().finite().nonnegative().nullable(),
  keys: z.object({
    p256dh: z.string().min(1).max(1_024),
    auth: z.string().min(1).max(512),
  }),
  deviceLabel: z.string().trim().min(1).max(100).optional(),
}).strict();

export const deactivatePushSubscriptionInputSchema = z.object({
  deviceId: z.string().uuid(),
  endpoint: endpointSchema,
}).strict();

export interface SafePushSubscription {
  id: number;
  deviceId: string;
  deviceLabel: string | null;
  active: boolean;
  expirationTime: string | null;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

type SafeSubscriptionRecord = {
  id: number;
  deviceId: string;
  deviceLabel: string | null;
  active: boolean;
  expirationTime: Date | null;
  lastSeenAt: Date;
  createdAt: Date;
  updatedAt: Date;
};

const safeSelection = {
  id: true,
  deviceId: true,
  deviceLabel: true,
  active: true,
  expirationTime: true,
  lastSeenAt: true,
  createdAt: true,
  updatedAt: true,
} as const;

function toSafeSubscription(record: SafeSubscriptionRecord): SafePushSubscription {
  return {
    ...record,
    expirationTime: record.expirationTime?.toISOString() ?? null,
    lastSeenAt: record.lastSeenAt.toISOString(),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

export async function listPushSubscriptions(userId: number): Promise<SafePushSubscription[]> {
  const records = await prisma.pushSubscription.findMany({
    where: { userId },
    select: safeSelection,
    orderBy: { lastSeenAt: "desc" },
  });
  return records.map(toSafeSubscription);
}

export async function upsertPushSubscription(
  userId: number,
  input: unknown,
): Promise<SafePushSubscription> {
  const data = pushSubscriptionInputSchema.parse(input);
  const now = new Date();
  const expirationTime = data.expirationTime === null ? null : new Date(data.expirationTime);
  if (expirationTime && expirationTime <= now) {
    throw new z.ZodError([{
      code: "custom",
      path: ["expirationTime"],
      message: "Đăng ký thông báo đã hết hạn.",
    }]);
  }

  const record = await prisma.pushSubscription.upsert({
    where: { endpoint: data.endpoint },
    create: {
      userId,
      deviceId: data.deviceId,
      endpoint: data.endpoint,
      p256dh: data.keys.p256dh,
      authKey: data.keys.auth,
      expirationTime,
      deviceLabel: data.deviceLabel,
      active: true,
      lastSeenAt: now,
    },
    update: {
      userId,
      deviceId: data.deviceId,
      p256dh: data.keys.p256dh,
      authKey: data.keys.auth,
      expirationTime,
      deviceLabel: data.deviceLabel,
      active: true,
      lastSeenAt: now,
    },
    select: safeSelection,
  });
  return toSafeSubscription(record);
}

export async function deactivatePushSubscription(
  userId: number,
  input: unknown,
): Promise<{ deactivated: boolean }> {
  const data = deactivatePushSubscriptionInputSchema.parse(input);
  const result = await prisma.pushSubscription.updateMany({
    where: {
      userId,
      deviceId: data.deviceId,
      endpoint: data.endpoint,
      active: true,
    },
    data: { active: false },
  });
  return { deactivated: result.count > 0 };
}
