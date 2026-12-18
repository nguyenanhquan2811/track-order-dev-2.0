import styles from "./Loading.module.css";

export default function Loading() {
  return (
    <div className={styles.container}>
      <svg className={styles.spinner} viewBox="0 0 50 50" xmlns="http://www.w3.org/2000/svg">
        <circle className={styles.path} cx="25" cy="25" r="20" fill="none" strokeWidth="10" />
      </svg>
    </div>
  );
}