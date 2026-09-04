import "server-only";

import { APIError, InvalidSignatureError, PayOS, type Webhook } from "@payos/node";
import { ZodError } from "zod";
import {
  payOsCreateResponseSchema,
  payOsPaymentLinkSchema,
  payOsWebhookDataSchema,
  payOsWebhookSchema,
  type PayOsCreateResponse,
  type PayOsPaymentLink,
  type PayOsWebhook,
  type PayOsWebhookData,
} from "./schema";

export class PayOsProviderError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean,
    public readonly status: number | null = null,
  ) {
    super(message);
    this.name = "PayOsProviderError";
  }
}

export interface CreatePayOsRequestInput {
  orderCode: number;
  amount: number;
  description: string;
  returnUrl: string;
  cancelUrl: string;
}

export interface PayOsGateway {
  createPaymentRequest(input: CreatePayOsRequestInput): Promise<PayOsCreateResponse>;
  getPaymentRequest(id: string | number): Promise<PayOsPaymentLink>;
  cancelPaymentRequest(id: string | number, reason: string): Promise<PayOsPaymentLink>;
  verifyWebhook(payload: unknown): Promise<PayOsWebhookData>;
}

function safeProviderErrorText(value: unknown, maxLength: number): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\s+/g, " ").trim();
  return normalized ? normalized.slice(0, maxLength) : null;
}

function apiErrorMessage(error: APIError): string {
  const status = error.status ?? null;
  const code = safeProviderErrorText(error.code, 50);
  const description = safeProviderErrorText(error.desc, 300);
  const context = [
    status === null ? null : `HTTP ${status}`,
    code ? `mã ${code}` : null,
  ].filter((value): value is string => value !== null);
  const suffix = context.length > 0 ? ` (${context.join(", ")})` : "";
  return `Yêu cầu tới payOS thất bại${suffix}${description ? `: ${description}` : ""}.`;
}

function schemaErrorMessage(error: ZodError): string {
  const details = error.issues.slice(0, 3).map((issue) => {
    const path = issue.path.length > 0 ? issue.path.map(String).join(".") : "response";
    const message = safeProviderErrorText(issue.message, 120) ?? issue.code;
    return `${path}: ${message}`;
  });
  return details.length > 0
    ? `Dữ liệu payOS trả về không đúng hợp đồng tích hợp (${details.join("; ")}).`
    : "Dữ liệu payOS trả về không đúng hợp đồng tích hợp.";
}

function providerError(error: unknown): PayOsProviderError {
  if (error instanceof PayOsProviderError) return error;
  if (error instanceof ZodError) {
    return new PayOsProviderError(schemaErrorMessage(error), false, null);
  }
  if (error instanceof InvalidSignatureError) {
    return new PayOsProviderError("Không thể xác minh chữ ký dữ liệu payOS trả về.", false, null);
  }
  if (error instanceof APIError) {
    const status = error.status ?? null;
    return new PayOsProviderError(
      status === null ? "Không thể kết nối payOS." : apiErrorMessage(error),
      status === null || status === 429 || status >= 500,
      status,
    );
  }
  return new PayOsProviderError("Không thể kết nối payOS.", true, null);
}

function createSdk(): PayOS {
  const clientId = process.env.PAYOS_CLIENT_ID;
  const apiKey = process.env.PAYOS_API_KEY;
  const checksumKey = process.env.PAYOS_CHECKSUM_KEY;
  if (!clientId || !apiKey || !checksumKey) {
    throw new PayOsProviderError("Chưa cấu hình đầy đủ thông tin kết nối payOS.", false, null);
  }
  return new PayOS({
    clientId,
    apiKey,
    checksumKey,
    timeout: 10_000,
    maxRetries: 2,
    logLevel: "off",
  });
}

export class SdkPayOsGateway implements PayOsGateway {
  constructor(private readonly sdk: PayOS = createSdk()) { }

  async createPaymentRequest(input: CreatePayOsRequestInput): Promise<PayOsCreateResponse> {
    try {
      return payOsCreateResponseSchema.parse(await this.sdk.paymentRequests.create(input));
    } catch (error) {
      throw providerError(error);
    }
  }

  async getPaymentRequest(id: string | number): Promise<PayOsPaymentLink> {
    try {
      const response = typeof id === "string"
        ? await this.sdk.paymentRequests.get(id)
        : await this.sdk.paymentRequests.get(id);
      return payOsPaymentLinkSchema.parse(response);
    } catch (error) {
      throw providerError(error);
    }
  }

  async cancelPaymentRequest(id: string | number, reason: string): Promise<PayOsPaymentLink> {
    try {
      const response = typeof id === "string"
        ? await this.sdk.paymentRequests.cancel(id, reason)
        : await this.sdk.paymentRequests.cancel(id, reason);
      return payOsPaymentLinkSchema.parse(response);
    } catch (error) {
      throw providerError(error);
    }
  }

  async verifyWebhook(payload: unknown): Promise<PayOsWebhookData> {
    const parsed: PayOsWebhook = payOsWebhookSchema.parse(payload);
    try {
      return payOsWebhookDataSchema.parse(await this.sdk.webhooks.verify(parsed as Webhook));
    } catch {
      throw new PayOsProviderError("Chữ ký webhook payOS không hợp lệ.", false, null);
    }
  }
}

export function getPayOsGateway(): PayOsGateway {
  return new SdkPayOsGateway();
}
