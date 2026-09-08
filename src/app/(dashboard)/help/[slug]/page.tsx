import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, ArrowUpRight, Info, BookOpen } from "lucide-react";
import { getCurrentActor } from "@/modules/authz";
import { getHelpArticle, getHelpArticles } from "@/modules/help/queries";
import { HELP_CATEGORIES } from "@/modules/help/types";
import styles from "../page.module.css";

export const dynamic = "force-dynamic";
// Generic metadata does not disclose a restricted article's title.
export const metadata = { title: "Hướng dẫn sử dụng", robots: { index: false, follow: false } };

export default async function HelpArticlePage({ params }: { params: Promise<{ slug: string }> }) {
  const actor = await getCurrentActor();
  if (!getHelpArticles(actor).length) redirect("/login");
  const { slug } = await params;
  const article = getHelpArticle(actor, slug);
  if (!article) notFound();
  const category = HELP_CATEGORIES.find((item) => item.id === article.category)!;
  return <main className={styles.page}>
    <Link className={styles.back} href={`/help?category=${article.category}`}><ArrowLeft size={17} aria-hidden="true" />{category.title}</Link>
    <header className={styles.articleHeader}><span className={styles.eyebrow}><BookOpen size={17} aria-hidden="true" /> HƯỚNG DẪN SỬ DỤNG</span><h1>{article.title}</h1><p>{article.summary}</p></header>
    <div className={styles.layout}>
      <nav className={styles.sidebar} aria-label="Mục lục bài viết"><span className={styles.navLabel}>TRONG BÀI NÀY</span>{article.sections.map((section) => <a key={section.id} href={`#${section.id}`}>{section.title}</a>)}<Link href="/help">Tất cả hướng dẫn</Link></nav>
      <article className={styles.article}>
        <p className={styles.contextNote}>Hướng dẫn theo quyền hiện tại của bạn. Trên từng đơn, hãy kiểm tra trạng thái và điều kiện trước khi thao tác.</p>
        {article.sections.map((section) => <section id={section.id} key={section.id} className={styles.articleSection} aria-labelledby={`heading-${section.id}`}>
          <h2 id={`heading-${section.id}`}>{section.title}</h2>
          {section.paragraphs?.map((paragraph) => <p key={paragraph} className={styles.paragraph}>{paragraph}</p>)}
          {section.steps && <ol className={styles.steps}>{section.steps.map((step) => <li key={step}>{step}</li>)}</ol>}
          {section.note && <aside className={styles.note}><Info size={18} aria-hidden="true" /><p>{section.note}</p></aside>}
        </section>)}
        {article.links.length > 0 && <div className={styles.actions}>{article.links.map((link) => <Link key={link.href} href={link.href} prefetch={false}>{link.label}<ArrowUpRight size={17} aria-hidden="true" /></Link>)}</div>}
        <footer className={styles.articleFooter}><span>Vẫn chưa xử lý được?</span><Link href="/help/bao-loi">Xem cách báo lỗi</Link><Link href="/help">Về trang hướng dẫn</Link></footer>
      </article>
    </div>
  </main>;
}
