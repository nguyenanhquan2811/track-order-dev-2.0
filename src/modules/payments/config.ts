export interface PaymentEnvironmentFlags {
  featureEnabled: boolean;
  providerRequestsEnabled: boolean;
  webhookIngestEnabled: boolean;
  autoApprovalEnabled: boolean;
  shadowMode: boolean;
  publicQrEnabled: boolean;
  publicRealtimeEnabled: boolean;
  evidenceEnabled: boolean;
}

export interface PaymentDatabaseFlags {
  autoApprovalEnabled: boolean;
  evidenceEnabled: boolean;
}

export type ActivePaymentProvider = "PAYOS" | "SEPAY";

export function readActivePaymentProvider(
  env: Readonly<Record<string, string | undefined>> = process.env,
): ActivePaymentProvider {
  return env.PAYMENT_PROVIDER?.trim().toLowerCase() === "sepay" ? "SEPAY" : "PAYOS";
}

function enabled(value: string | undefined): boolean {
  return value?.trim().toLowerCase() === "true";
}

export function readPaymentEnvironmentFlags(
  env: Readonly<Record<string, string | undefined>> = process.env,
): PaymentEnvironmentFlags {
  return {
    featureEnabled: enabled(env.PAYMENT_FEATURE_ENABLED),
    providerRequestsEnabled: enabled(env.PAYMENT_PROVIDER_REQUESTS_ENABLED),
    webhookIngestEnabled: enabled(env.PAYMENT_WEBHOOK_INGEST_ENABLED),
    autoApprovalEnabled: enabled(env.PAYMENT_AUTO_APPROVAL_ENABLED),
    shadowMode: env.PAYMENT_SHADOW_MODE === undefined ? true : enabled(env.PAYMENT_SHADOW_MODE),
    publicQrEnabled: enabled(env.PAYMENT_PUBLIC_QR_ENABLED),
    publicRealtimeEnabled: enabled(env.PAYMENT_PUBLIC_REALTIME_ENABLED),
    evidenceEnabled: enabled(env.PAYMENT_EVIDENCE_ENABLED),
  };
}

export function resolvePaymentFeatures(environment: PaymentEnvironmentFlags, database: PaymentDatabaseFlags) {
  return {
    autoApproval: environment.featureEnabled &&
      environment.webhookIngestEnabled &&
      environment.autoApprovalEnabled &&
      database.autoApprovalEnabled &&
      !environment.shadowMode,
    shadowMatcher: environment.featureEnabled && environment.webhookIngestEnabled && environment.shadowMode,
    publicQr: environment.featureEnabled && environment.publicQrEnabled,
    publicRealtime: environment.featureEnabled && environment.publicRealtimeEnabled,
    evidence: environment.featureEnabled && environment.evidenceEnabled && database.evidenceEnabled,
  };
}
