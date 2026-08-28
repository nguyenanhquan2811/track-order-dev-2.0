import styles from "@/shared/components/order/orderDetail.module.css";

export type ActionFeedbackValue = { type: "success" | "error"; text: string } | null;

export function ActionFeedback({ value }: { value: ActionFeedbackValue }) {
  if (!value) return null;
  return (
    <div
      className={value.type === "success" ? styles.successText : styles.errorText}
      role={value.type === "error" ? "alert" : "status"}
    >
      {value.type === "success" ? "✓" : "⚠"} {value.text}
    </div>
  );
}
