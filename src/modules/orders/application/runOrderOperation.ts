import "server-only";

import { ZodError } from "zod";
import { logger } from "@/infrastructure/logger";
import {
  isOrderOperationFailure,
  orderErrors,
  orderResult,
  type OrderOperationResult,
} from "../domain/types";

export async function runOrderOperation<T>(
  command: string,
  operation: () => Promise<OrderOperationResult<T>>,
  context: Record<string, unknown> = {},
): Promise<OrderOperationResult<T>> {
  try {
    return await operation();
  } catch (error) {
    const errorName = error instanceof Error ? error.name : undefined;
    const errorCode = error && typeof error === "object" && "code" in error
      ? String(error.code)
      : undefined;
    if (errorName === "AuthorizationError") {
      return orderResult.failure(
        errorCode === "UNAUTHENTICATED" ? orderErrors.unauthenticated() : orderErrors.forbidden(),
      );
    }
    if (errorName === "PaymentConfigurationError") {
      return orderResult.failure(orderErrors.defaultBankAccountRequired());
    }
    if (isOrderOperationFailure(error)) return orderResult.failure(error);
    if (error instanceof ZodError) return orderResult.failure(orderErrors.invalidInput());

    logger.error("Unexpected order operation failure", {
      command,
      ...context,
      errorType: error instanceof Error ? error.name : "UnknownError",
    });
    return orderResult.failure(orderErrors.operationFailed());
  }
}
