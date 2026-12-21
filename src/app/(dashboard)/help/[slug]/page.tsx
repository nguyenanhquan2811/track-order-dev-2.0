import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Info, BookOpen, TriangleAlert } from "lucide-react";
import { getCurrentActor } from "@/modules/authz";
import { getHelpArticle, getHelpArticles } from "@/modules/help/queries";
import { HELP_CATEGORIES, type HelpSection } from "@/modules/help/types";
import { ReturnLink } from "@/shared/components/navigation/ReturnLink";
import { HelpText } from "../HelpText";
import styles from "../page.module.css";

export const dynamic = "force-dynamic";
// Generic metadata does not disclose a restricted article's title.
export const metadata = { title: "Hướng dẫn sử dụng", robots: { index: false, follow: false } };

function HelpNotice({ section }: { section: HelpSection }) {
  if (!section.note) return null;
  const kind = section.noteKind ?? "info";
  const title = kind === "limitation" ? "Giới hạn hiện tại" : kind === "warning" ? "Kiểm tra trước khi làm" : "Lưu ý";
  const Icon = kind === "info" ? Info : TriangleAlert;
  return <aside className={`${styles.note} ${kind !== "info" ? styles.warningNote : ""}`} aria-label={title}>
    <Icon size={19} aria-hidden="true" />
    <div><span className={styles.noteTitle}>{title}</span><p><HelpText text={section.note} /></p></div>
  </aside>;
}

export default async function HelpArticlePage(
  { params }: { params: Promise<{ slug: string }> }
) {
  // kiểm tra quyền user
  const actor = await getCurrentActor();
  if (!getHelpArticles(actor).length)
    redirect("/login");

  // lấy thông tin bài viết
  const { slug } = await params;
  const article = getHelpArticle(actor, slug);
  if (!article)
    notFound();

  const category = HELP_CATEGORIES.find((item) => item.id === article.category)!;
  return <main className={styles.page}>
    <ReturnLink className={styles.back} href={`/help?category=${article.category}`}>
      <ArrowLeft size={17} aria-hidden="true" />{category.title}
    </ReturnLink>

    <header className={styles.articleHeader}>
      <span className={styles.eyebrow}><BookOpen size={17} aria-hidden="true" /> HƯỚNG DẪN SỬ DỤNG</span>
      <h1>{article.title}</h1>
      <p>{article.summary}</p>
    </header>

    <div className={styles.layout}>
      <nav className={styles.sidebar} aria-label="Mục lục bài viết">
        <span className={styles.navLabel}>TRONG BÀI NÀY</span>
        {article.sections.map((section) => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}
        <Link href="/help">Tất cả hướng dẫn</Link>
      </nav>

      <article className={styles.article}>
        <p className={styles.contextNote}>Hướng dẫn theo quyền hiện tại của bạn. Trên từng đơn, hãy kiểm tra trạng thái và điều kiện trước khi thao tác.</p>
        <p className={styles.readingHint}>
          <strong>Chữ đậm</strong> giúp nhận ra tên nút, trạng thái và điểm cần chú ý. Đọc khung lưu ý trước khi làm theo các bước.
        </p>

        {/* hiển thị các mục trong bài viết */}
        {article.sections.map((section) => <section id={section.id} key={section.id} className={styles.articleSection} aria-labelledby={`heading-${section.id}`}>
          <h2 id={`heading-${section.id}`}>{section.title}</h2>

          {/* Lưu ý */}
          {section.noteKind && section.noteKind !== "info" && <HelpNotice section={section} />}

          {/* hướng dẫn */}
          {section.paragraphs?.map((paragraph) => <p key={paragraph} className={styles.paragraph}><HelpText text={paragraph} /></p>)}

          {/* các bước thao tác */}
          {section.steps && <ol className={styles.steps} role="list">{section.steps.map((step, index) => (
            <li key={step}>
              <span className={styles.stepNumber} aria-hidden="true">Bước {index + 1}</span>
              <div className={styles.stepBody}><HelpText text={step} /></div>
            </li>
          ))}</ol>}

          {(!section.noteKind || section.noteKind === "info") && <HelpNotice section={section} />}
        </section>)}

        {article.links.length > 0 &&
          <div className={styles.actions}>
            {article.links.map((link) => (
              <Link key={link.href} href={link.href} prefetch={false}>
                {link.label}
                <ArrowUpRight size={17} aria-hidden="true" />
              </Link>
            ))}
          </div>
        }

        <footer className={styles.articleFooter}>
          <span>Vẫn chưa xử lý được?</span>
          <Link href="/help/bao-loi">Xem cách báo lỗi</Link>
          <ReturnLink href="/help">Về trang hướng dẫn</ReturnLink>
        </footer>
      </article>
    </div>
  </main>;
}
