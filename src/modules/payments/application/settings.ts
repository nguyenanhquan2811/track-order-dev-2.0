import "server-only";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { prisma } from "@/infrastructure/db";
import { requireBusinessActionV1 } from "@/modules/authz";
import { BUSINESS_ACTIONS } from "@/lib/authorization/business-actions";
import { parseVndAmount, serializeVndAmount, vndAmountStringSchema } from "../domain/amount";
import { readActivePaymentProvider, readPaymentEnvironmentFlags, resolvePaymentFeatures } from "../config";

const createBankAccountSchema = z.object({
  bankBin: z.string().trim().regex(/^[0-9]{6}$/, "BIN ngân hàng phải gồm 6 chữ số"),
  bankCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,20}$/, "Mã ngân hàng không hợp lệ"),
  bankName: z.string().trim().min(2).max(100),
  accountNumber: z.string().trim().regex(/^[A-Za-z0-9]{4,32}$/, "Số tài khoản không hợp lệ"),
  accountName: z.string().trim().min(2).max(255),
  makeDefault: z.boolean().default(false),
});

const updateSettingsSchema = z.object({
  allowOrderCreationWithoutPaymentAccount: z.boolean(),
  autoApprovalEnabled: z.boolean(),
  autoApprovalMaxAmount: vndAmountStringSchema,
  evidenceEnabled: z.boolean(),
  evidenceDelayMinutes: z.number().int().min(0).max(10_080),
});

const bankAccountIdSchema = z.number().int().positive();

export async function getPaymentSettings() {
  await requireBusinessActionV1(BUSINESS_ACTIONS.PAYMENT.SETTINGS_VIEW, undefined);
  const [settings, accounts] = await Promise.all([
    prisma.paymentSettings.findUnique({ where: { id: 1 } }),
    prisma.companyBankAccount.findMany({ orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] }),
  ]);
  const databaseFlags = {
    autoApprovalEnabled: settings?.autoApprovalEnabled ?? false,
    evidenceEnabled: settings?.evidenceEnabled ?? false,
  };
  const environmentFlags = readPaymentEnvironmentFlags();
  const activeProvider = readActivePaymentProvider();
  return {
    settings: {
      defaultBankAccountId: settings?.defaultBankAccountId ?? null,
      allowOrderCreationWithoutPaymentAccount: settings?.allowOrderCreationWithoutPaymentAccount ?? false,
      autoApprovalEnabled: settings?.autoApprovalEnabled ?? false,
      autoApprovalMaxAmount: serializeVndAmount(settings?.autoApprovalMaxAmount ?? BigInt(50_000_000)),
      evidenceEnabled: settings?.evidenceEnabled ?? false,
      evidenceDelayMinutes: settings?.evidenceDelayMinutes ?? 15,
    },
    accounts: accounts.map((account) => ({
      id: account.id,
      provider: account.provider,
      bankBin: account.bankBin,
      bankCode: account.bankCode,
      bankName: account.bankName,
      accountNumber: account.accountNumber,
      accountName: account.accountName,
      isActive: account.isActive,
      isDefault: account.isDefault,
      createdAt: account.createdAt.toISOString(),
    })),
    deployment: {
      activeProvider,
      providerCredentialsConfigured: activeProvider === "PAYOS"
        ? Boolean(process.env.PAYOS_CLIENT_ID && process.env.PAYOS_API_KEY && process.env.PAYOS_CHECKSUM_KEY)
        : Boolean(process.env.SEPAY_API_TOKEN && process.env.SEPAY_WEBHOOK_SECRET),
      environment: environmentFlags,
      effective: resolvePaymentFeatures(environmentFlags, databaseFlags),
    },
  };
}

export async function createCompanyBankAccount(input: unknown) {
  await requireBusinessActionV1(BUSINESS_ACTIONS.PAYMENT.SETTINGS_UPDATE, undefined);
  const data = createBankAccountSchema.parse(input);
  const activeProvider = readActivePaymentProvider();
  const account = await prisma.$transaction(async (tx) => {
    if (data.makeDefault) {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('payment-settings-default-account'))::text`;
      await tx.companyBankAccount.updateMany({ data: { isDefault: false } });
    }
    const created = await tx.companyBankAccount.create({
      data: {
        provider: activeProvider,
        bankBin: data.bankBin,
        bankCode: data.bankCode,
        bankName: data.bankName,
        accountNumber: data.accountNumber,
        accountName: data.accountName,
        isDefault: data.makeDefault,
      },
    });
    if (data.makeDefault) {
      await tx.paymentSettings.upsert({
        where: { id: 1 },
        update: { defaultBankAccountId: created.id },
        create: { id: 1, defaultBankAccountId: created.id },
      });
    }
    return created;
  });
  revalidatePath("/settings/payments");
  return { success: true as const, accountId: account.id };
}

export async function setDefaultCompanyBankAccount(input: unknown) {
  await requireBusinessActionV1(BUSINESS_ACTIONS.PAYMENT.SETTINGS_UPDATE, undefined);
  const accountId = bankAccountIdSchema.parse(input);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('payment-settings-default-account'))::text`;
    const account = await tx.companyBankAccount.findUnique({ where: { id: accountId } });
    if (!account?.isActive) throw new Error("Tài khoản ngân hàng không tồn tại hoặc đã ngừng hoạt động");
    if (account.provider !== readActivePaymentProvider()) {
      throw new Error("Tài khoản không thuộc nhà cung cấp thanh toán đang hoạt động");
    }
    await tx.companyBankAccount.updateMany({ where: { id: { not: accountId } }, data: { isDefault: false } });
    await tx.companyBankAccount.update({ where: { id: accountId }, data: { isDefault: true } });
    await tx.paymentSettings.upsert({
      where: { id: 1 },
      update: { defaultBankAccountId: accountId },
      create: { id: 1, defaultBankAccountId: accountId },
    });
  });
  revalidatePath("/settings/payments");
  return { success: true as const };
}

export async function updatePaymentSettings(input: unknown) {
  const actor = await requireBusinessActionV1(BUSINESS_ACTIONS.PAYMENT.SETTINGS_UPDATE, undefined);
  const data = updateSettingsSchema.parse(input);
  await prisma.paymentSettings.upsert({
    where: { id: 1 },
    update: {
      allowOrderCreationWithoutPaymentAccount: data.allowOrderCreationWithoutPaymentAccount,
      autoApprovalEnabled: data.autoApprovalEnabled,
      autoApprovalMaxAmount: parseVndAmount(data.autoApprovalMaxAmount),
      evidenceEnabled: data.evidenceEnabled,
      evidenceDelayMinutes: data.evidenceDelayMinutes,
      updatedById: actor.id,
    },
    create: {
      id: 1,
      allowOrderCreationWithoutPaymentAccount: data.allowOrderCreationWithoutPaymentAccount,
      autoApprovalEnabled: data.autoApprovalEnabled,
      autoApprovalMaxAmount: parseVndAmount(data.autoApprovalMaxAmount),
      evidenceEnabled: data.evidenceEnabled,
      evidenceDelayMinutes: data.evidenceDelayMinutes,
      updatedById: actor.id,
    },
  });
  revalidatePath("/settings/payments");
  return { success: true as const };
}

export async function setCompanyBankAccountActive(input: unknown) {
  await requireBusinessActionV1(BUSINESS_ACTIONS.PAYMENT.SETTINGS_UPDATE, undefined);
  const data = z.object({ accountId: bankAccountIdSchema, isActive: z.boolean() }).parse(input);
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('payment-settings-default-account'))::text`;
    const account = await tx.companyBankAccount.findUnique({ where: { id: data.accountId } });
    if (!account) throw new Error("Tài khoản ngân hàng không tồn tại.");
    if (!data.isActive && account.isDefault) {
      throw new Error("Vui lòng chọn tài khoản mặc định khác trước khi ngừng tài khoản này.");
    }
    await tx.companyBankAccount.update({
      where: { id: account.id },
      data: { isActive: data.isActive },
    });
  });
  revalidatePath("/settings/payments");
  return { success: true as const };
}
