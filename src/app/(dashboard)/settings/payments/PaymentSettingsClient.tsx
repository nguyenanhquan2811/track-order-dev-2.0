"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  createCompanyBankAccountAction,
  setCompanyBankAccountActiveAction,
  setDefaultCompanyBankAccountAction,
  updatePaymentSettingsAction,
} from "@/modules/payments/actions";
import Loading from "@/shared/components/Loading";
import styles from "./page.module.css";

interface PaymentSettingsData {
  settings: {
    defaultBankAccountId: number | null;
    allowOrderCreationWithoutPaymentAccount: boolean;
    autoApprovalEnabled: boolean;
    autoApprovalMaxAmount: string;
    evidenceEnabled: boolean;
    evidenceDelayMinutes: number;
  };
  accounts: Array<{
    id: number;
    provider: string;
    bankBin: string;
    bankCode: string;
    bankName: string;
    accountNumber: string;
    accountName: string;
    isActive: boolean;
    isDefault: boolean;
    createdAt: string;
  }>;
  deployment: {
    activeProvider: "PAYOS" | "SEPAY";
    providerCredentialsConfigured: boolean;
    environment: {
      featureEnabled: boolean;
      providerRequestsEnabled: boolean;
      webhookIngestEnabled: boolean;
      autoApprovalEnabled: boolean;
      shadowMode: boolean;
      publicQrEnabled: boolean;
      publicRealtimeEnabled: boolean;
      evidenceEnabled: boolean;
    };
    effective: {
      autoApproval: boolean;
      shadowMatcher: boolean;
      publicQr: boolean;
      publicRealtime: boolean;
      evidence: boolean;
    };
  };
}

type Feedback = { type: "success" | "error"; text: string } | null;

export function PaymentSettingsClient({ initialData, canUpdate }: { initialData: PaymentSettingsData; canUpdate: boolean }) {
  const router = useRouter();
  const [allowOrderCreationWithoutPaymentAccount, setAllowOrderCreationWithoutPaymentAccount] = useState(
    initialData.settings.allowOrderCreationWithoutPaymentAccount,
  );
  const [autoApprovalEnabled, setAutoApprovalEnabled] = useState(initialData.settings.autoApprovalEnabled);
  const [maxAmount, setMaxAmount] = useState(initialData.settings.autoApprovalMaxAmount);
  const [evidenceEnabled, setEvidenceEnabled] = useState(initialData.settings.evidenceEnabled);
  const [evidenceDelayMinutes, setEvidenceDelayMinutes] = useState(String(initialData.settings.evidenceDelayMinutes));
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [defaultingId, setDefaultingId] = useState<number | null>(null);
  const [changingActiveId, setChangingActiveId] = useState<number | null>(null);

  async function saveSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setIsSaving(true);
    try {
      const result = await updatePaymentSettingsAction({
        allowOrderCreationWithoutPaymentAccount,
        autoApprovalEnabled,
        autoApprovalMaxAmount: maxAmount,
        evidenceEnabled,
        evidenceDelayMinutes: Number(evidenceDelayMinutes),
      });
      setFeedback(result.success
        ? { type: "success", text: "Đã lưu chính sách thanh toán." }
        : { type: "error", text: result.error });
      if (result.success) router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi lưu chính sách thanh toán. Vui lòng thử lại." });
    } finally {
      setIsSaving(false);
    }
  }

  async function createAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    setIsCreating(true);
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const result = await createCompanyBankAccountAction({
        bankBin: form.get("bankBin"),
        bankCode: form.get("bankCode"),
        bankName: form.get("bankName"),
        accountNumber: form.get("accountNumber"),
        accountName: form.get("accountName"),
        makeDefault: form.get("makeDefault") === "on",
      });
      setFeedback(result.success
        ? { type: "success", text: "Đã thêm tài khoản ngân hàng." }
        : { type: "error", text: result.error });
      if (result.success) {
        formElement.reset();
        router.refresh();
      }
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi thêm tài khoản ngân hàng. Vui lòng thử lại." });
    } finally {
      setIsCreating(false);
    }
  }

  async function makeDefault(accountId: number) {
    setFeedback(null);
    setDefaultingId(accountId);
    try {
      const result = await setDefaultCompanyBankAccountAction(accountId);
      setFeedback(result.success
        ? { type: "success", text: "Đã đổi tài khoản mặc định. Yêu cầu thanh toán cũ không bị thay đổi." }
        : { type: "error", text: result.error });
      if (result.success) router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi đổi tài khoản mặc định. Vui lòng thử lại." });
    } finally {
      setDefaultingId(null);
    }
  }

  async function changeActive(accountId: number, isActive: boolean) {
    setFeedback(null);
    setChangingActiveId(accountId);
    try {
      const result = await setCompanyBankAccountActiveAction(accountId, isActive);
      setFeedback(result.success
        ? { type: "success", text: isActive ? "Đã kích hoạt tài khoản ngân hàng." : "Đã ngừng tài khoản ngân hàng." }
        : { type: "error", text: result.error });
      if (result.success) router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Mất kết nối khi cập nhật tài khoản ngân hàng. Vui lòng thử lại." });
    } finally {
      setChangingActiveId(null);
    }
  }

  return (
    <div className={styles.grid}>
      {feedback && (
        <div className={feedback.type === "success" ? styles.success : styles.error} role={feedback.type === "error" ? "alert" : "status"}>
          {feedback.text}
        </div>
      )}
      <div className={styles.card}>
        <div className={styles.deploymentHeader}>
          <h2 className={styles.deploymentTitle}>Trạng thái triển khai</h2>
          <div className={styles.providerGroup}>
            <span className={styles.providerBadge}>{initialData.deployment.activeProvider}</span>
            <span className={initialData.deployment.providerCredentialsConfigured ? styles.statusBadgeActive : styles.statusBadgeWarning}>
              <span className={initialData.deployment.providerCredentialsConfigured ? styles.statusDotSuccess : styles.statusDotWarning} />
              {initialData.deployment.providerCredentialsConfigured ? "Đã cấu hình" : "Chưa cấu hình"}
            </span>
          </div>
        </div>

        <div className={styles.statusGroup}>
          <span className={styles.statusGroupTitle}>Môi trường hệ thống</span>
          <div className={styles.statusGrid}>
            <div className={styles.statusItem}>
              <span className={styles.statusItemLabel}>Chức năng thanh toán</span>
              <span className={initialData.deployment.environment.featureEnabled ? styles.statusBadgeActive : styles.statusBadgeInactive}>
                <span className={initialData.deployment.environment.featureEnabled ? styles.statusDotSuccess : styles.statusDotMuted} />
                {initialData.deployment.environment.featureEnabled ? "Đang bật" : "Đang tắt"}
              </span>
            </div>
            <div className={styles.statusItem}>
              <span className={styles.statusItemLabel}>Tạo yêu cầu thanh toán</span>
              <span className={initialData.deployment.environment.providerRequestsEnabled ? styles.statusBadgeActive : styles.statusBadgeInactive}>
                <span className={initialData.deployment.environment.providerRequestsEnabled ? styles.statusDotSuccess : styles.statusDotMuted} />
                {initialData.deployment.environment.providerRequestsEnabled ? "Đang bật" : "Đang tắt"}
              </span>
            </div>
            <div className={styles.statusItem}>
              <span className={styles.statusItemLabel}>Nhận webhook</span>
              <span className={initialData.deployment.environment.webhookIngestEnabled ? styles.statusBadgeActive : styles.statusBadgeInactive}>
                <span className={initialData.deployment.environment.webhookIngestEnabled ? styles.statusDotSuccess : styles.statusDotMuted} />
                {initialData.deployment.environment.webhookIngestEnabled ? "Đang bật" : "Đang tắt"}
              </span>
            </div>
            <div className={styles.statusItem}>
              <span className={styles.statusItemLabel}>Theo dõi thử nghiệm</span>
              <span className={initialData.deployment.environment.shadowMode ? styles.statusBadgeActive : styles.statusBadgeInactive}>
                <span className={initialData.deployment.environment.shadowMode ? styles.statusDotSuccess : styles.statusDotMuted} />
                {initialData.deployment.environment.shadowMode ? "Đang bật" : "Đang tắt"}
              </span>
            </div>
          </div>
        </div>

        <div className={styles.statusGroup}>
          <span className={styles.statusGroupTitle}>Hiệu lực tính năng</span>
          <div className={styles.statusGrid}>
            <div className={styles.statusItem}>
              <span className={styles.statusItemLabel}>QR công khai</span>
              <span className={initialData.deployment.effective.publicQr ? styles.statusBadgeActive : styles.statusBadgeInactive}>
                <span className={initialData.deployment.effective.publicQr ? styles.statusDotSuccess : styles.statusDotMuted} />
                {initialData.deployment.effective.publicQr ? "Có hiệu lực" : "Chưa hiệu lực"}
              </span>
            </div>
            <div className={styles.statusItem}>
              <span className={styles.statusItemLabel}>Cập nhật trực tiếp</span>
              <span className={initialData.deployment.effective.publicRealtime ? styles.statusBadgeActive : styles.statusBadgeInactive}>
                <span className={initialData.deployment.effective.publicRealtime ? styles.statusDotSuccess : styles.statusDotMuted} />
                {initialData.deployment.effective.publicRealtime ? "Có hiệu lực" : "Chưa hiệu lực"}
              </span>
            </div>
            <div className={styles.statusItem}>
              <span className={styles.statusItemLabel}>Ảnh xác nhận</span>
              <span className={initialData.deployment.effective.evidence ? styles.statusBadgeActive : styles.statusBadgeInactive}>
                <span className={initialData.deployment.effective.evidence ? styles.statusDotSuccess : styles.statusDotMuted} />
                {initialData.deployment.effective.evidence ? "Có hiệu lực" : "Chưa hiệu lực"}
              </span>
            </div>
            <div className={styles.statusItem}>
              <span className={styles.statusItemLabel}>Tự động xác nhận</span>
              <span className={initialData.deployment.effective.autoApproval ? styles.statusBadgeActive : styles.statusBadgeInactive}>
                <span className={initialData.deployment.effective.autoApproval ? styles.statusDotSuccess : styles.statusDotMuted} />
                {initialData.deployment.effective.autoApproval ? "Có hiệu lực" : "Chưa hiệu lực"}
              </span>
            </div>
          </div>
        </div>
      </div>
      <form className={styles.card} onSubmit={saveSettings}>
        <fieldset disabled={!canUpdate} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <h2>Chính sách</h2>

        <div className={styles.switchRow}>
          <div className={styles.switchContent}>
            <label htmlFor="allowOrderCreationWithoutPaymentAccount" className={styles.switchLabel}>
              Cho phép tạo đơn khi chưa cấu hình tài khoản thanh toán
            </label>
            <p className={styles.hint}>
              Khi bật, đơn không dùng tiền mặt vẫn được lưu nhưng chưa có mã QR hoặc yêu cầu thanh toán tự động cho đến khi tài khoản nhận tiền được cấu hình.
            </p>
          </div>
          <label className={styles.iosSwitchContainer} htmlFor="allowOrderCreationWithoutPaymentAccount">
            <span className={styles.iosSwitch}>
              <input
                id="allowOrderCreationWithoutPaymentAccount"
                type="checkbox"
                checked={allowOrderCreationWithoutPaymentAccount}
                onChange={(event) => setAllowOrderCreationWithoutPaymentAccount(event.target.checked)}
              />
              <span className={styles.slider} />
            </span>
          </label>
        </div>

        <hr className={styles.divider} />

        <div className={styles.switchRow}>
          <div className={styles.switchContent}>
            <label htmlFor="autoApprovalEnabled" className={styles.switchLabel}>
              Cho phép tự động xác nhận trong cơ sở dữ liệu
            </label>
          </div>
          <label className={styles.iosSwitchContainer} htmlFor="autoApprovalEnabled">
            <span className={styles.iosSwitch}>
              <input
                id="autoApprovalEnabled"
                type="checkbox"
                checked={autoApprovalEnabled}
                onChange={(event) => setAutoApprovalEnabled(event.target.checked)}
              />
              <span className={styles.slider} />
            </span>
          </label>
        </div>
        <label>
          Ngưỡng tự động xác nhận (VND)
          <input value={maxAmount} onChange={(event) => setMaxAmount(event.target.value.replace(/\D/g, ""))} inputMode="numeric" required />
        </label>

        <hr className={styles.divider} />

        <div className={styles.switchRow}>
          <div className={styles.switchContent}>
            <label htmlFor="evidenceEnabled" className={styles.switchLabel}>
              Cho phép nhận ảnh xác nhận trong cơ sở dữ liệu
            </label>
          </div>
          <label className={styles.iosSwitchContainer} htmlFor="evidenceEnabled">
            <span className={styles.iosSwitch}>
              <input
                id="evidenceEnabled"
                type="checkbox"
                checked={evidenceEnabled}
                onChange={(event) => setEvidenceEnabled(event.target.checked)}
              />
              <span className={styles.slider} />
            </span>
          </label>
        </div>
        <label>
          Thời gian chờ ảnh xác nhận (phút)
          <input type="number" min={0} max={10080} value={evidenceDelayMinutes} onChange={(event) => setEvidenceDelayMinutes(event.target.value)} required />
        </label>
        <button disabled={isSaving}>
          {isSaving ? <Loading variant="inline" size="sm" label="Đang lưu..." /> : "Lưu chính sách"}
        </button>
        </fieldset>
      </form>

      {canUpdate && <form className={styles.card} onSubmit={createAccount}>
        <h2>Thêm tài khoản nhận tiền</h2>
        <label>
          BIN ngân hàng
          <input name="bankBin" placeholder="012345" inputMode="numeric" maxLength={6} required />
        </label>
        <label>
          Mã ngân hàng
          <input name="bankCode" placeholder="VCB" required />
        </label>
        <label>
          Tên ngân hàng
          <input name="bankName" placeholder="Vietcombank" required />
        </label>
        <label>
          Số tài khoản
          <input name="accountNumber" placeholder="123456789012" inputMode="numeric" maxLength={16} required />
        </label>
        <label>
          Tên chủ tài khoản
          <p className={styles.hint}>Lưu ý: Tên tài khoản ngân hàng phải khớp chính xác với tên chủ tài khoản</p>
          <input name="accountName" placeholder="LE CHI" required />
        </label>
        <div className={styles.switchRow}>
          <div className={styles.switchContent}>
            <label htmlFor="makeDefault" className={styles.switchLabel}>
              Đặt làm mặc định
            </label>
          </div>
          <label className={styles.iosSwitchContainer} htmlFor="makeDefault">
            <span className={styles.iosSwitch}>
              <input id="makeDefault" type="checkbox" name="makeDefault" />
              <span className={styles.slider} />
            </span>
          </label>
        </div>
        <button disabled={isCreating}>{isCreating ? "Đang thêm..." : "Thêm tài khoản"}</button>
      </form>}

      <div className={`${styles.card} ${styles.accounts}`}>
        <h2>Tài khoản công ty</h2>
        {initialData.accounts.length === 0 ? (
          <p>
            Chưa có tài khoản. {initialData.settings.allowOrderCreationWithoutPaymentAccount
              ? "Đơn mới vẫn có thể được tạo theo công tắc bỏ khóa ở trên."
              : "Không thể tạo đơn chuyển khoản mới cho đến khi cấu hình tài khoản nhận tiền hoặc bật công tắc bỏ khóa."}
          </p>
        ) : initialData.accounts.map((account) => (
          <article key={account.id} className={styles.account}>
            <div>
              <strong>{account.bankName} ({account.bankCode})</strong>
              <div>{account.accountNumber} — {account.accountName}</div>
              <small>{account.provider} · BIN {account.bankBin} · {account.isActive ? "Đang hoạt động" : "Ngừng hoạt động"}</small>
            </div>
            {account.isDefault ? (
              <span className={styles.badge}>Mặc định</span>
            ) : account.isActive && canUpdate ? (
              <button type="button" onClick={() => void makeDefault(account.id)} disabled={defaultingId !== null}>
                {defaultingId === account.id ? "Đang đổi..." : "Đặt mặc định"}
              </button>
            ) : null}
            {canUpdate && !account.isDefault && (
              <button
                type="button"
                onClick={() => void changeActive(account.id, !account.isActive)}
                disabled={changingActiveId !== null}
              >
                {changingActiveId === account.id
                  ? <Loading variant="inline" size="sm" label="Đang cập nhật..." />
                  : account.isActive ? "Ngừng sử dụng" : "Kích hoạt lại"}
              </button>
            )}
          </article>
        ))}
      </div>
    </div>
  );
}
