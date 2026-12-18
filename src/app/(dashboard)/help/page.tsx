import Link from "next/link";
import { redirect } from "next/navigation";
import { BookOpen, Search, ArrowUpRight, LifeBuoy, ShieldCheck } from "lucide-react";
import { getCurrentActor } from "@/modules/authz";
import { getHelpArticles, searchHelpArticles } from "@/modules/help/queries";
import { HELP_CATEGORIES } from "@/modules/help/types";
import styles from "./page.module.css";

export const dynamic = "force-dynamic";
export const metadata = { title: "Hướng dẫn sử dụng", robots: { index: false, follow: false } };

export default async function HelpPage({ searchParams }: {
  searchParams: Promise<{ q?: string | string[]; category?: string | string[] }>;
}) {
  const actor = await getCurrentActor();
  const articles = getHelpArticles(actor);
  if (!articles.length) redirect("/login");
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.slice(0, 200).trim() : "";
  const category = HELP_CATEGORIES.find((item) => item.id === params.category)?.id;
  const visibleCategories = HELP_CATEGORIES.filter((item) => articles.some((article) => article.category === item.id));
  const results = searchHelpArticles(articles, query).filter((article) => !category || article.category === category);
  const sectionHref = (id?: string) => {
    const values = new URLSearchParams();
    if (query) values.set("q", query);
    if (id) values.set("category", id);
    return values.size ? `/help?${values}` : "/help";
  };

  return <main className={styles.page}>
    <header className={styles.hero}>
      <span className={styles.eyebrow}><BookOpen size={17} aria-hidden="true" /> TRỢ GIÚP TRONG CÔNG VIỆC</span>
      <h1>Hôm nay bạn cần làm gì?</h1>
      <p>Tìm các bước thao tác, điều kiện cần có và cách xử lý khi gặp vấn đề.</p>
      <form action="/help" method="get" className={styles.search} role="search">
        <label htmlFor="help-search" className={styles.srOnly}>
          Tìm hướng dẫn sử dụng
        </label>
        <Search size={20} aria-hidden="true" />
        <input
          id="help-search"
          name="q"
          type="search"
          defaultValue={query}
          maxLength={200}
          placeholder="Ví dụ: nhận đơn, ảnh giao hàng, thông báo…"
        />
        {category && (
          <input type="hidden" name="category" value={category} />
        )}
        <button type="submit">Tìm kiếm</button>
      </form>
      <div className={styles.access}>
        <ShieldCheck size={17} aria-hidden="true" />
        <span>
          Nội dung phù hợp với quyền hiện tại của bạn. Từng đơn vẫn có điều kiện thao tác riêng.
        </span>
      </div>
    </header>
    <div className={styles.layout}>
      <nav className={styles.sidebar} aria-label="Chủ đề hướng dẫn">
        <span className={styles.navLabel}>MỤC LỤC</span>
        <Link
          href={sectionHref()}
          aria-current={!category ? "page" : undefined}
          prefetch={false}
        >
          Tất cả hướng dẫn
          <span>{articles.length + 1}</span>
        </Link>

        {/* hiển thị danh mục */}
        {visibleCategories.map((item) => (
          <Link
            key={item.id}
            href={sectionHref(item.id)}
            aria-current={category === item.id ? "page" : undefined}
            prefetch={false}
          >
            {item.title}
            <span>{articles.filter((article) => article.category === item.id).length}</span>
          </Link>
        ))}

        <Link href="/settings/notifications/install-guide" prefetch={false}>
          Hướng dẫn cài đặt App
          <span>1</span>
        </Link>

        {/* hiển thị mục báo lỗi  */}
        <div className={styles.supportBox}>
          <LifeBuoy size={22} aria-hidden="true" />
          <strong>Cần người hỗ trợ?</strong>
          <p>Chuẩn bị thông tin để người phụ trách kiểm tra nhanh hơn.</p>
          <Link href="/help/bao-loi" prefetch={false}>
            Cách báo lỗi <ArrowUpRight size={15} aria-hidden="true" />
          </Link>
        </div>
      </nav>

      {/* phần hiển thị kết quả tìm kiếm và danh sách bài viết */}
      <div className={styles.content}>

        {/* hiển thị kết quả tìm kiếm */}
        {(query || category) && (
          <div className={styles.resultLine}>
            <p>
              {results.length} hướng dẫn{query ? ` cho “${query}”` : " trong chủ đề"}
            </p>
            <Link href="/help" prefetch={false}>Xóa bộ lọc</Link>
          </div>
        )}

        {/* hiển thị thông báo khi không tìm thấy bài viết */}
        {results.length === 0 && (
          <div className={styles.empty}>
            <Search size={28} aria-hidden="true" />
            <h2>Chưa tìm thấy hướng dẫn</h2>
            <p>
              Thử từ ngắn hơn, tìm không dấu hoặc xóa bộ lọc. Kết quả chỉ gồm nội dung trong quyền của bạn.
            </p>
            <Link href="/help" prefetch={false}>Xem các hướng dẫn của bạn</Link>
          </div>
        )}

        {/* hiển thị danh sách các bài viết theo danh mục */}
        {visibleCategories
          .filter((item) => results.some((article) => article.category === item.id))
          .map((item) => (
            <section key={item.id} aria-labelledby={`category-${item.id}`} className={styles.category}>
              <div className={styles.sectionHeading}>
                <h2 id={`category-${item.id}`}>{item.title}</h2>
                <p>{item.description}</p>
              </div>
              <div className={styles.grid}>
                {results
                  .filter((article) => article.category === item.id)
                  .map((article) => (
                    <Link
                      key={article.slug}
                      href={`/help/${article.slug}`}
                      className={styles.card}
                      prefetch={false}
                    >
                      <div>
                        <h3>{article.title}</h3>
                        <p>{article.summary}</p>
                      </div>
                      <span className={styles.cardFooter}>
                        Xem hướng dẫn <ArrowUpRight size={17} aria-hidden="true" />
                      </span>
                    </Link>
                  ))}
              </div>
            </section>
          ))}
      </div>
    </div>
  </main>;
}
