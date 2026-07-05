import Link from "next/link";

interface NotFoundProps {
    href: string;
}

export default function NotFound({ href = "/" }: NotFoundProps) {
    return (
        <div style={{ padding: "2rem", textAlign: "center" }}>
            <h2 style={{ fontSize: "1.5rem", fontWeight: "700" }}>404 - Không tìm thấy đơn hàng</h2>
            <p style={{ color: "var(--color-text-muted)", marginTop: "0.5rem" }}>
                Đơn hàng không tồn tại hoặc bạn không có quyền xem đơn hàng này.
            </p>
            <Link href={href} style={backLink}>
                Quay lại
            </Link>
        </div>
    )
}

const backLink: React.CSSProperties = {
    marginTop: "1rem",
    display: "inline-flex",
    alignItems: "center",
    gap: "0.35rem",
    color: "var(--color-primary)",
    textDecoration: "underline",
    fontSize: "2rem",
}
// {
//     display: "inline-flex",
//     alignItems: "center",
//     gap: "0.35rem",
//     color: "var(--color-primary)",
//     textDecoration: "none",
//     fontSize: "0.9rem",
//     margin - bottom: 1rem;
// }

// .backLink:hover {
//     text - decoration: underline;
// }

// { marginTop: "1rem", display: "inline-flex" }
// }