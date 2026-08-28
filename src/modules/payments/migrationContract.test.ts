import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const foundation = readFileSync(resolve(
  process.cwd(),
  "prisma/migrations/20260828120000_auto_confirm_payment_foundations/migration.sql",
), "utf8");
const realtime = readFileSync(resolve(
  process.cwd(),
  "prisma/migrations/20260828160000_public_payment_realtime/migration.sql",
), "utf8");
const payos = readFileSync(resolve(
  process.cwd(),
  "prisma/migrations/20260828190000_payos_payment_requests/migration.sql",
), "utf8");
const payosSchema = readFileSync(resolve(
  process.cwd(),
  "prisma/migrations/20260828190100_payos_payment_request_schema/migration.sql",
), "utf8");

describe("contract migration thanh toán", () => {
  it("giữ các giới hạn tài chính và tính duy nhất bắt buộc", () => {
    expect(foundation).toContain('"totalAmount" > 0 AND "totalAmount" <= 9999999999999');
    expect(foundation).toContain('"payment_intents_one_active_per_order_key"');
    expect(foundation).toContain('"payment_allocations_one_active_per_transaction_key"');
    expect(foundation).toContain('WHERE "releasedAt" IS NULL');
    expect(foundation).toContain('"payment_evidence_submissions_paymentIntentId_key"');
  });

  it("giữ audit bất biến và giới hạn tối đa ba ảnh", () => {
    expect(foundation).toContain('CREATE TRIGGER "payment_audit_events_no_update"');
    expect(foundation).toContain('CREATE TRIGGER "payment_audit_events_no_delete"');
    expect(foundation).toContain('CREATE TRIGGER "payment_evidence_files_max_three"');
    expect(foundation).toContain("payment evidence submission accepts at most three files");
  });

  it("khởi tạo mọi công tắc nghiệp vụ ở trạng thái an toàn", () => {
    expect(foundation).toMatch(/VALUES \(1, false, 50000000, false, 15, CURRENT_TIMESTAMP\)/);
    expect(foundation).toContain("('inbox', 'UNKNOWN', CURRENT_TIMESTAMP)");
    expect(foundation).toContain("('reconciliation', 'UNKNOWN', CURRENT_TIMESTAMP)");
    expect(foundation).toContain("('retention', 'UNKNOWN', CURRENT_TIMESTAMP)");
  });

  it("realtime công khai chỉ có policy nhận đúng topic và không cấp quyền gửi", () => {
    expect(realtime).toContain("FOR SELECT");
    expect(realtime).toContain("realtime_kind");
    expect(realtime).toContain("public_payment_");
    expect(realtime).not.toMatch(/FOR\s+INSERT/i);
    expect(realtime).not.toMatch(/FOR\s+ALL/i);
  });

  it("khóa duy nhất correlation payOS và giữ lifecycle provisioning fail-closed", () => {
    expect(payosSchema).toContain("payment_provider_requests_provider_providerOrderCode_key");
    expect(payosSchema).toContain("payment_provider_requests_provider_providerPaymentId_key");
    expect(payosSchema).toContain("payment_provider_requests_ready_check");
    expect(payos).toContain("PAYOS_REFERENCE");
  });
});
