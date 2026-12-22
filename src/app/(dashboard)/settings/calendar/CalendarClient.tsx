"use client";

import { useState } from "react";
import { 
    Calendar, 
    Clock, 
    Trash2, 
    Plus, 
    Save, 
    AlertCircle, 
    CheckCircle2 
} from "lucide-react";
import styles from "./page.module.css";
import { 
    updateScheduleSettingsAction, 
    addHolidayAction, 
    deleteHolidayAction 
} from "@/modules/calendar/actions";
import { ConfirmDialog } from "@/shared/components/ConfirmDialog";
import Loading from "@/shared/components/Loading";
import { useLoadingScope } from "@/shared/context/LoadingContext";

interface CalendarClientProps {
    initialSettings: {
        workDays: string;
        workStartTime: string;
        workEndTime: string;
    };
    holidays: Array<{
        id: number;
        date: Date;
        name: string;
        isRecurring: boolean;
    }>;
}

const DAYS_OF_WEEK = [
    { value: 1, label: "Thứ 2" },
    { value: 2, label: "Thứ 3" },
    { value: 3, label: "Thứ 4" },
    { value: 4, label: "Thứ 5" },
    { value: 5, label: "Thứ 6" },
    { value: 6, label: "Thứ 7" },
    { value: 0, label: "Chủ nhật" },
];

export function CalendarClient({ initialSettings, holidays }: CalendarClientProps) {
    // State cho Lịch làm việc tuần
    const [selectedDays, setSelectedDays] = useState<number[]>(() => 
        initialSettings.workDays.split(",").map(Number)
    );
    const [startTime, setStartTime] = useState(initialSettings.workStartTime);
    const [endTime, setEndTime] = useState(initialSettings.workEndTime);
    
    // Status message states
    const [scheduleMsg, setScheduleMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
    const [holidayMsg, setHolidayMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);
    
    // Form loading states
    const [isSavingSchedule, setIsSavingSchedule] = useState(false);
    const [isAddingHoliday, setIsAddingHoliday] = useState(false);
    const [deletingId, setDeletingId] = useState<number | null>(null);
    useLoadingScope(deletingId !== null, "Đang xóa ngày nghỉ…");
    const [holidayToDelete, setHolidayToDelete] = useState<{ id: number; name: string } | null>(null);

    // Form inputs for new holiday
    const [newHolidayName, setNewHolidayName] = useState("");
    const [newHolidayDate, setNewHolidayDate] = useState("");
    const [isRecurring, setIsRecurring] = useState(false);

    // Xử lý thay đổi ngày làm việc
    const handleDayToggle = (day: number) => {
        setSelectedDays(prev => 
            prev.includes(day)
                ? prev.filter(d => d !== day)
                : [...prev, day].sort()
        );
    };

    // Lưu cấu hình lịch làm việc
    const handleSaveSchedule = async (e: React.FormEvent) => {
        e.preventDefault();
        setScheduleMsg(null);
        setIsSavingSchedule(true);

        if (selectedDays.length === 0) {
            setScheduleMsg({ type: "error", text: "Vui lòng chọn ít nhất 1 ngày làm việc trong tuần." });
            setIsSavingSchedule(false);
            return;
        }

        const formData = new FormData();
        formData.append("workDays", selectedDays.join(","));
        formData.append("workStartTime", startTime);
        formData.append("workEndTime", endTime);

        const res = await updateScheduleSettingsAction(formData);
        setIsSavingSchedule(false);

        if (res.success) {
            setScheduleMsg({ type: "success", text: "Cập nhật lịch làm việc thành công!" });
        } else {
            setScheduleMsg({ type: "error", text: res.error || "Không thể cập nhật lịch." });
        }
    };

    // Thêm ngày nghỉ mới
    const handleAddHoliday = async (e: React.FormEvent) => {
        e.preventDefault();
        setHolidayMsg(null);
        setIsAddingHoliday(true);

        if (!newHolidayName.trim() || !newHolidayDate) {
            setHolidayMsg({ type: "error", text: "Vui lòng điền đầy đủ tên và ngày nghỉ." });
            setIsAddingHoliday(false);
            return;
        }

        const formData = new FormData();
        formData.append("name", newHolidayName.trim());
        formData.append("date", newHolidayDate);
        formData.append("isRecurring", isRecurring ? "true" : "false");

        const res = await addHolidayAction(formData);
        setIsAddingHoliday(false);

        if (res.success) {
            setHolidayMsg({ type: "success", text: "Thêm ngày nghỉ mới thành công!" });
            setNewHolidayName("");
            setNewHolidayDate("");
            setIsRecurring(false);
        } else {
            setHolidayMsg({ type: "error", text: res.error || "Không thể thêm ngày nghỉ." });
        }
    };

    // Xóa ngày nghỉ
    const handleDeleteHoliday = (id: number, name: string) => {
        setHolidayToDelete({ id, name });
    };

    const handleConfirmDeleteHoliday = async () => {
        if (!holidayToDelete) return;
        const id = holidayToDelete.id;

        setHolidayMsg(null);
        setDeletingId(id);
        const formData = new FormData();
        formData.append("id", String(id));

        try {
            const res = await deleteHolidayAction(formData);
            if (res.success) {
                setHolidayMsg({ type: "success", text: "Đã xóa ngày nghỉ." });
                setHolidayToDelete(null);
            } else {
                setHolidayMsg({ type: "error", text: res.error || "Không thể xóa ngày nghỉ." });
                setHolidayToDelete(null);
            }
        } catch {
            setHolidayMsg({ type: "error", text: "Không thể xóa ngày nghỉ. Vui lòng thử lại." });
            setHolidayToDelete(null);
        } finally {
            setDeletingId(null);
        }
    };

    // Định dạng ngày hiển thị
    const formatShowDate = (date: Date, isRecurring: boolean) => {
        const d = new Date(date);
        const day = String(d.getUTCDate()).padStart(2, "0");
        const month = String(d.getUTCMonth() + 1).padStart(2, "0");
        const year = d.getUTCFullYear();
        
        return isRecurring ? `${day}/${month} (Lặp lại hàng năm)` : `${day}/${month}/${year}`;
    };

    return (
        <div className={styles.container}>
            {/* Cấu hình thời gian làm việc & Thêm ngày nghỉ */}
            <div className={styles.settingsGrid}>
                {/* Cấu hình lịch làm việc hành chính */}
                <form onSubmit={handleSaveSchedule} className={styles.card}>
                    <h2 className={styles.cardTitle}>
                        <Clock size={20} className={styles.icon} />
                        Lịch Hoạt Động Tuần
                    </h2>

                    {scheduleMsg && (
                        <div className={`${styles.alert} ${scheduleMsg.type === "success" ? styles.alertSuccess : styles.alertError}`}>
                            {scheduleMsg.type === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                            <span>{scheduleMsg.text}</span>
                        </div>
                    )}

                    <div className={styles.formGroup}>
                        <label className={styles.label}>Ngày làm việc trong tuần</label>
                        <div className={styles.daysList}>
                            {DAYS_OF_WEEK.map(day => (
                                <label key={day.value} className={styles.dayCheckboxWrapper}>
                                    <input 
                                        type="checkbox"
                                        checked={selectedDays.includes(day.value)}
                                        onChange={() => handleDayToggle(day.value)}
                                    />
                                    <span className={styles.dayBadge}>{day.label}</span>
                                </label>
                            ))}
                        </div>
                    </div>

                    <div className={styles.timeRow}>
                        <div className={styles.formGroup}>
                            <label htmlFor="workStartTime" className={styles.label}>Giờ bắt đầu hành chính</label>
                            <input 
                                id="workStartTime"
                                type="time"
                                className={styles.input}
                                value={startTime}
                                onChange={(e) => setStartTime(e.target.value)}
                                required
                            />
                        </div>
                        <div className={styles.formGroup}>
                            <label htmlFor="workEndTime" className={styles.label}>Giờ kết thúc hành chính</label>
                            <input 
                                id="workEndTime"
                                type="time"
                                className={styles.input}
                                value={endTime}
                                onChange={(e) => setEndTime(e.target.value)}
                                required
                            />
                        </div>
                    </div>

                    <button 
                        type="submit" 
                        className={styles.submitBtn} 
                        disabled={isSavingSchedule}
                    >
                        {isSavingSchedule ? (
                            <Loading variant="inline" size="sm" label="Đang lưu..." />
                        ) : (
                            <>
                                <Save size={16} />
                                Lưu cấu hình
                            </>
                        )}
                    </button>
                </form>

                {/* Thêm ngày nghỉ tùy chọn */}
                <form onSubmit={handleAddHoliday} className={styles.card}>
                    <h2 className={styles.cardTitle}>
                        <Calendar size={20} className={styles.icon} />
                        Thêm Ngày Nghỉ / Lễ / Tết
                    </h2>

                    {holidayMsg && (
                        <div className={`${styles.alert} ${holidayMsg.type === "success" ? styles.alertSuccess : styles.alertError}`}>
                            {holidayMsg.type === "success" ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
                            <span>{holidayMsg.text}</span>
                        </div>
                    )}

                    <div className={styles.formGroup}>
                        <label htmlFor="holidayName" className={styles.label}>Tên ngày nghỉ</label>
                        <input 
                            id="holidayName"
                            type="text"
                            placeholder="Ví dụ: Tết Nguyên Đán, Giỗ tổ Hùng Vương..."
                            className={styles.input}
                            value={newHolidayName}
                            onChange={(e) => setNewHolidayName(e.target.value)}
                            required
                        />
                    </div>

                    <div className={styles.formGroup}>
                        <label htmlFor="holidayDate" className={styles.label}>Ngày nghỉ</label>
                        <input 
                            id="holidayDate"
                            type="date"
                            className={styles.input}
                            value={newHolidayDate}
                            onChange={(e) => setNewHolidayDate(e.target.value)}
                            required
                        />
                    </div>

                    <div className={styles.formGroup}>
                        <label className={styles.checkboxGroup}>
                            <input 
                                type="checkbox"
                                className={styles.checkboxInput}
                                checked={isRecurring}
                                onChange={(e) => setIsRecurring(e.target.checked)}
                            />
                            Lặp lại hàng năm (Ví dụ: 30/04, 01/05, 02/09)
                        </label>
                    </div>

                    <button 
                        type="submit" 
                        className={styles.submitBtn}
                        disabled={isAddingHoliday}
                    >
                        <Plus size={16} />
                        {isAddingHoliday ? "Đang thêm..." : "Thêm ngày nghỉ"}
                    </button>
                </form>
            </div>

            {/* Danh sách ngày nghỉ đã cấu hình */}
            <div className={`${styles.card} ${styles.fullWidthCard}`}>
                <h2 className={styles.cardTitle}>
                    <Calendar size={20} className={styles.icon} />
                    Danh Sách Ngày Nghỉ Đã Cấu Hình ({holidays.length})
                </h2>

                {holidays.length === 0 ? (
                    <div style={{ textAlign: "center", color: "var(--color-muted)", padding: "2rem 0" }}>
                        Chưa có ngày nghỉ nào được định nghĩa trong hệ thống.
                    </div>
                ) : (
                    <div className={styles.tableScroll}>
                        <table className={styles.table}>
                            <thead>
                                <tr>
                                    <th>Ngày</th>
                                    <th>Tên Ngày Nghỉ</th>
                                    <th>Loại Ngày Nghỉ</th>
                                    <th style={{ width: "80px", textAlign: "center" }}>Thao tác</th>
                                </tr>
                            </thead>
                            <tbody>
                                {holidays.map(h => (
                                    <tr key={h.id}>
                                        <td data-label="Ngày">
                                            {formatShowDate(h.date, h.isRecurring)}
                                        </td>
                                        <td data-label="Tên Ngày Nghỉ" style={{ fontWeight: 600 }}>
                                            {h.name}
                                        </td>
                                        <td data-label="Loại Ngày Nghỉ">
                                            {h.isRecurring ? (
                                                <span className={`${styles.badge} ${styles.badgeRecurring}`}>Lặp lại hàng năm</span>
                                            ) : (
                                                <span className={`${styles.badge} ${styles.badgeOnetime}`}>Một lần</span>
                                            )}
                                        </td>
                                        <td data-label="Thao tác" style={{ textAlign: "center" }}>
                                            <button 
                                                onClick={() => handleDeleteHoliday(h.id, h.name)}
                                                className={styles.deleteBtn}
                                                disabled={deletingId === h.id}
                                                title="Xóa ngày nghỉ"
                                            >
                                                <Trash2 size={16} />
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {holidayToDelete && (
                <ConfirmDialog
                    isOpen={holidayToDelete !== null}
                    title="Xác nhận xóa ngày nghỉ"
                    description={`Bạn có chắc chắn muốn xóa ngày nghỉ "${holidayToDelete.name}" không?`}
                    variant="danger"
                    confirmText={deletingId !== null ? "Đang xóa..." : "Xóa ngày nghỉ"}
                    cancelText="Hủy"
                    isSubmitting={deletingId !== null}
                    onConfirm={handleConfirmDeleteHoliday}
                    onCancel={() => setHolidayToDelete(null)}
                />
            )}
        </div>
    );
}
