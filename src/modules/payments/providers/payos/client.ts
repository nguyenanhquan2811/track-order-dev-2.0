import "server-only";

import { APIError, PayOS, type Webhook } from "@payos/node";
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

function providerError(error: unknown): PayOsProviderError {
  if (error instanceof PayOsProviderError) return error;
  if (error instanceof ZodError) {
    return new PayOsProviderError("Dữ liệu payOS trả về không đúng hợp đồng tích hợp.", false, null);
  }
  if (error instanceof APIError) {
    const status = error.status ?? null;
    return new PayOsProviderError(
      "Yêu cầu tới payOS thất bại.",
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
  constructor(private readonly sdk: PayOS = createSdk()) {}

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
