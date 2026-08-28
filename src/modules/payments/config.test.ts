import { describe, expect, it } from "vitest";
import { readActivePaymentProvider, readPaymentEnvironmentFlags, resolvePaymentFeatures } from "./config";

describe("payment feature flag precedence", () => {
  it("defaults every capability off and shadow mode on", () => {
    const flags = readPaymentEnvironmentFlags({});
    expect(flags).toMatchObject({
      featureEnabled: false,
      providerRequestsEnabled: false,
      webhookIngestEnabled: false,
      autoApprovalEnabled: false,
      shadowMode: true,
      publicQrEnabled: false,
      publicRealtimeEnabled: false,
      evidenceEnabled: false,
    });
  });

  it("defaults runtime provider to payOS and keeps SePay an explicit fallback", () => {
    expect(readActivePaymentProvider({})).toBe("PAYOS");
    expect(readActivePaymentProvider({ PAYMENT_PROVIDER: "sepay" })).toBe("SEPAY");
  });

  it("does not allow DB settings to override environment kill switches", () => {
    const enabledEnvironment = readPaymentEnvironmentFlags({
      PAYMENT_FEATURE_ENABLED: "true",
      PAYMENT_WEBHOOK_INGEST_ENABLED: "true",
      PAYMENT_AUTO_APPROVAL_ENABLED: "true",
      PAYMENT_SHADOW_MODE: "false",
      PAYMENT_EVIDENCE_ENABLED: "true",
    });
    expect(resolvePaymentFeatures(enabledEnvironment, {
      autoApprovalEnabled: true,
      evidenceEnabled: true,
    })).toMatchObject({ autoApproval: true, evidence: true });
    expect(resolvePaymentFeatures({ ...enabledEnvironment, featureEnabled: false }, {
      autoApprovalEnabled: true,
      evidenceEnabled: true,
    })).toMatchObject({ autoApproval: false, evidence: false });
  });
});
