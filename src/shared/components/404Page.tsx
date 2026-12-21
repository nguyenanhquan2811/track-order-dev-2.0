import Link from "next/link";
import { PackageSearch, FileQuestion, SearchX, ArrowLeft, Home, HelpCircle } from "lucide-react";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import styles from "./404Page.module.css";

export interface NotFoundProps {
    title?: string;
    description?: string;
    href?: string;
    backText?: string;
    showHomeButton?: boolean;
    homeHref?: string;
    homeText?: string;
    errorCode?: string | number;
    hintText?: string | null;
    iconType?: "order" | "page" | "search";
}

export default function NotFound({
    title = "Không tìm thấy đơn hàng",
    description = "Đơn hàng bạn đang tìm kiếm không tồn tại, đã bị xóa hoặc tài khoản của bạn chưa được cấp quyền xem đơn hàng này.",
    href = "/orders",
    backText = "Quay lại danh sách",
    showHomeButton = true,
    homeHref = "/",
    homeText = "Về trang chủ",
    errorCode = "404",
    hintText = "Gợi ý: Kiểm tra lại mã đơn hàng trên thanh địa chỉ hoặc liên hệ Quản trị viên để được cấp quyền.",
    iconType = "order",
}: NotFoundProps) {
    const renderIcon = () => {
        switch (iconType) {
            case "page":
                return <FileQuestion size={40} strokeWidth={1.75} />;
            case "search":
                return <SearchX size={40} strokeWidth={1.75} />;
            case "order":
            default:
                return <PackageSearch size={40} strokeWidth={1.75} />;
        }
    };

    return (
        <main className={styles.container}>
            <section className={styles.card} aria-labelledby="not-found-title">
                <div className={styles.ambientGlow} aria-hidden="true" />

                <div className={styles.iconWrapper}>
                    <div className={styles.iconBadge} aria-hidden="true">
                        {renderIcon()}
                    </div>
                    {errorCode && (
                        <span className={styles.errorCodeBadge}>
                            {errorCode}
                        </span>
                    )}
                </div>

                <h1 id="not-found-title" className={styles.title}>
                    {title}
                </h1>

                <p className={styles.description}>
                    {description}
                </p>

                {hintText && (
                    <div className={styles.hintBox}>
                        <HelpCircle size={16} className={styles.hintIcon} aria-hidden="true" />
                        <span className={styles.hintText}>{hintText}</span>
                    </div>
                )}

                <div className={styles.actions}>
                    <ReturnLink href={href} className={styles.primaryButton} prefetch={false}>
                        <ArrowLeft size={16} aria-hidden="true" />
                        <span>{backText}</span>
                    </ReturnLink>

                    {showHomeButton && (
                        <Link href={homeHref} className={styles.secondaryButton} prefetch={false}>
                            <Home size={16} aria-hidden="true" />
                            <span>{homeText}</span>
                        </Link>
                    )}
                </div>
            </section>
        </main>
    );
}
