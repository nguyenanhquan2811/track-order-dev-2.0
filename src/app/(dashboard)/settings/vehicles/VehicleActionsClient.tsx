"use client";

import { useRef, useState, useTransition } from "react";
import { Plus, Power, PowerOff, X } from "lucide-react";
import {
  createVehicleAction,
  toggleVehicleActiveAction,
  updateVehicleAction,
} from "@/modules/vehicles/actions";
import type { VehicleListItem } from "@/modules/vehicles/types";
import { Portal } from "@/shared/components/Portal";
import styles from "./page.module.css";

interface VehicleFormValue {
  name: string;
  licensePlate: string;
  vehicleType: string;
  capacity: string;
  note: string;
}

const EMPTY_VEHICLE: VehicleFormValue = {
  name: "",
  licensePlate: "",
  vehicleType: "",
  capacity: "",
  note: "",
};

function readVehicleForm(form: HTMLFormElement): VehicleFormValue {
  const data = new FormData(form);
  return {
    name: String(data.get("name") ?? ""),
    licensePlate: String(data.get("licensePlate") ?? ""),
    vehicleType: String(data.get("vehicleType") ?? ""),
    capacity: String(data.get("capacity") ?? ""),
    note: String(data.get("note") ?? ""),
  };
}

function VehicleFormFields({ value, pending }: { value: VehicleFormValue; pending: boolean }) {
  return (
    <div className={styles.formGrid}>
      <div className={styles.formGroup}>
        <label htmlFor="vehicle-name" className={styles.formLabel}>Tên gợi nhớ *</label>
        <input
          id="vehicle-name"
          name="name"
          type="text"
          defaultValue={value.name}
          placeholder="Ví dụ: Xe tải 01"
          maxLength={60}
          className={styles.formInput}
          disabled={pending}
          required
          autoFocus
        />
      </div>
      <div className={styles.formGroup}>
        <label htmlFor="vehicle-license-plate" className={styles.formLabel}>Biển số xe *</label>
        <input
          id="vehicle-license-plate"
          name="licensePlate"
          type="text"
          defaultValue={value.licensePlate}
          placeholder="51C-123.45"
          maxLength={20}
          className={styles.formInput}
          disabled={pending}
          required
        />
      </div>
      <div className={styles.formGroup}>
        <label htmlFor="vehicle-type" className={styles.formLabel}>Loại xe *</label>
        <input
          id="vehicle-type"
          name="vehicleType"
          type="text"
          defaultValue={value.vehicleType}
          placeholder="Xe tải thùng, xe máy..."
          maxLength={60}
          className={styles.formInput}
          disabled={pending}
          required
        />
      </div>
      <div className={styles.formGroup}>
        <label htmlFor="vehicle-capacity" className={styles.formLabel}>Tải trọng / quy cách</label>
        <input
          id="vehicle-capacity"
          name="capacity"
          type="text"
          defaultValue={value.capacity}
          placeholder="Ví dụ: 1.5 tấn"
          maxLength={40}
          className={styles.formInput}
          disabled={pending}
        />
      </div>
      <div className={`${styles.formGroup} ${styles.fullWidth}`}>
        <label htmlFor="vehicle-note" className={styles.formLabel}>Ghi chú</label>
        <textarea
          id="vehicle-note"
          name="note"
          defaultValue={value.note}
          placeholder="Thông tin nhận diện hoặc lưu ý khi sử dụng xe..."
          maxLength={500}
          rows={3}
          className={styles.formTextarea}
          disabled={pending}
        />
      </div>
    </div>
  );
}

function ModalHeader({
  title,
  titleId,
  subtitle,
  onClose,
}: {
  title: string;
  titleId: string;
  subtitle: string;
  onClose: () => void;
}) {
  return (
    <div className={styles.modalHeader}>
      <div>
        <h2 id={titleId} className={styles.modalTitle}>{title}</h2>
        <p className={styles.modalSubtitle}>{subtitle}</p>
      </div>
      <button type="button" className={styles.iconButton} onClick={onClose} aria-label="Đóng">
        <X size={18} />
      </button>
    </div>
  );
}

export function CreateVehicleButton() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  function close() {
    if (pending) return;
    setOpen(false);
    setFeedback(null);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    const input = readVehicleForm(event.currentTarget);
    startTransition(async () => {
      const result = await createVehicleAction(input);
      if (!result.success) {
        setFeedback({ type: "error", text: result.error });
        return;
      }
      setFeedback({ type: "success", text: result.message });
      formRef.current?.reset();
      window.setTimeout(() => close(), 700);
    });
  }

  return (
    <>
      <button
        type="button"
        className={styles.createButton}
        onClick={() => { setOpen(true); setFeedback(null); }}
      >
        <Plus size={17} /> Thêm xe
      </button>
      {open && (
        <Portal>
          <div className={styles.modalOverlay} onMouseDown={(event) => event.target === event.currentTarget && close()}>
            <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="create-vehicle-title">
              <ModalHeader
                title="Thêm xe mới"
                titleId="create-vehicle-title"
                subtitle="Xe hoạt động sẽ xuất hiện ngay trong danh sách chọn của đơn hàng."
                onClose={close}
              />
              <form ref={formRef} onSubmit={submit}>
                <VehicleFormFields value={EMPTY_VEHICLE} pending={pending} />
                {feedback && <p className={feedback.type === "success" ? styles.successMessage : styles.errorMessage}>{feedback.text}</p>}
                <div className={styles.modalActions}>
                  <button type="button" className={styles.secondaryButton} onClick={close} disabled={pending}>Hủy</button>
                  <button type="submit" className={styles.primaryButton} disabled={pending}>
                    {pending ? "Đang thêm..." : "Thêm vào danh mục"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}

export function EditVehicleButton({ vehicle }: { vehicle: VehicleListItem }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const value: VehicleFormValue = {
    name: vehicle.name,
    licensePlate: vehicle.licensePlate,
    vehicleType: vehicle.vehicleType,
    capacity: vehicle.capacity ?? "",
    note: vehicle.note ?? "",
  };

  function close() {
    if (pending) return;
    setOpen(false);
    setFeedback(null);
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFeedback(null);
    const input = readVehicleForm(event.currentTarget);
    startTransition(async () => {
      const result = await updateVehicleAction({ id: vehicle.id, ...input });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error });
        return;
      }
      setFeedback({ type: "success", text: result.message });
      window.setTimeout(() => close(), 700);
    });
  }

  function toggleActive() {
    setFeedback(null);
    startTransition(async () => {
      const result = await toggleVehicleActiveAction({ id: vehicle.id, isActive: !vehicle.isActive });
      if (!result.success) {
        setFeedback({ type: "error", text: result.error });
        return;
      }
      setFeedback({ type: "success", text: result.message });
      window.setTimeout(() => close(), 700);
    });
  }

  return (
    <>
      <button type="button" className={styles.editButton} onClick={() => { setOpen(true); setFeedback(null); }}>
        Chỉnh sửa
      </button>
      {open && (
        <Portal>
          <div className={styles.modalOverlay} onMouseDown={(event) => event.target === event.currentTarget && close()}>
            <div className={styles.modal} role="dialog" aria-modal="true" aria-labelledby="edit-vehicle-title">
              <ModalHeader
                title="Chỉnh sửa thông tin xe"
                titleId="edit-vehicle-title"
                subtitle={`${vehicle.name} · ${vehicle.licensePlate}`}
                onClose={close}
              />
              <form onSubmit={submit}>
                <VehicleFormFields value={value} pending={pending} />
                {feedback && <p className={feedback.type === "success" ? styles.successMessage : styles.errorMessage}>{feedback.text}</p>}
                <div className={styles.modalActionsBetween}>
                  <button
                    type="button"
                    className={vehicle.isActive ? styles.deactivateButton : styles.activateButton}
                    onClick={toggleActive}
                    disabled={pending}
                  >
                    {vehicle.isActive ? <PowerOff size={16} /> : <Power size={16} />}
                    {vehicle.isActive ? "Ngừng sử dụng" : "Cho hoạt động"}
                  </button>
                  <div className={styles.modalActions}>
                    <button type="button" className={styles.secondaryButton} onClick={close} disabled={pending}>Hủy</button>
                    <button type="submit" className={styles.primaryButton} disabled={pending}>
                      {pending ? "Đang lưu..." : "Lưu thay đổi"}
                    </button>
                  </div>
                </div>
              </form>
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
