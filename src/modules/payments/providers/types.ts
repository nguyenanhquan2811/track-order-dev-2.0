import type {
  PaymentProvider,
  ProviderTransactionNamespace,
} from "@prisma/client";

/** Provider-neutral representation persisted by the payment ledger. */
export interface CanonicalProviderTransaction {
  provider: PaymentProvider;
  identifier: {
    namespace: ProviderTransactionNamespace;
    externalId: string;
  };
  direction: "IN" | "OUT";
  destinationAccount: string;
  amount: string;
  occurredAt: string;
  content: string;
  bankReference: string | null;
  paymentCode: string | null;
  providerPaymentId: string | null;
  providerOrderCode: string | null;
  bankBrandName: string;
}

