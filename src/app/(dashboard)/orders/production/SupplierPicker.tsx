"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import type { SupplierCatalog } from "./productionPageData";
import { searchProductionSuppliers } from "./searchProductionSuppliers";
import styles from "./SupplierPicker.module.css";

type Supplier = SupplierCatalog["items"][number];
type Page = Awaited<ReturnType<typeof searchProductionSuppliers>>;
type Props = {
  catalog: SupplierCatalog;
  selected: Supplier | null;
  onSelect: (supplier: Supplier | null) => void;
  createSupplier: () => void;
  name: string;
  onName: (value: string) => void;
  disabled: boolean;
  creating: boolean;
  createFormId: string;
};

export function SupplierPicker({
  catalog,
  selected,
  onSelect,
  createSupplier,
  name,
  onName,
  disabled,
  creating,
  createFormId,
}: Props) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sequence = useRef(0);
  const initial: Page = {
    items: catalog.items,
    nextAfterSupplierId: catalog.nextAfterSupplierId,
  };
  const [page, setPage] = useState<Page>(initial);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(
    catalog.state === "error" ? "Không tải được danh sách nhà cung cấp." : "",
  );
  const [active, setActive] = useState(-1);
  const dropdownOpen = open && !disabled;
  const optionId = (index: number) => `${id}-option-${index}`;

  useEffect(() => {
    if (!dropdownOpen) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [dropdownOpen]);

  useEffect(() => () => {
    clearTimeout(timer.current);
    sequence.current++;
  }, []);

  const requestPage = async (searchText: string, cursor: string | null, version: number) => {
    try {
      const result = await searchProductionSuppliers(searchText, cursor ?? undefined);
      if (version !== sequence.current) return;
      setPage((previous) => ({
        ...result,
        items: cursor
          ? [...previous.items, ...result.items.filter((item) => !previous.items.some(({ id }) => id === item.id))]
          : result.items,
      }));
    } catch {
      if (version === sequence.current) {
        setError(cursor ? "Không tải được trang tiếp theo." : "Không tải được danh sách nhà cung cấp.");
      }
    } finally {
      if (version === sequence.current) setLoading(false);
    }
  };

  const search = (value: string) => {
    const version = ++sequence.current;
    clearTimeout(timer.current);
    setQuery(value);
    setOpen(true);
    setActive(-1);
    setError("");
    if (catalog.state === "ready" && value.trim() === "") {
      setPage(initial);
      setLoading(false);
      return;
    }
    setPage({ items: [], nextAfterSupplierId: null });
    setLoading(true);
    timer.current = setTimeout(() => void requestPage(value.trim(), null, version), 250);
  };

  const retryLoad = () => {
    const version = ++sequence.current;
    clearTimeout(timer.current);
    setError("");
    setLoading(true);
    setOpen(true);
    void requestPage(query.trim(), null, version);
  };

  const loadMore = () => {
    if (!page.nextAfterSupplierId || loading) return;
    setError("");
    setLoading(true);
    void requestPage(query.trim(), page.nextAfterSupplierId, ++sequence.current);
  };

  const choose = (item: Supplier) => {
    onSelect(item);
    input.current?.focus();
    setOpen(false);
    setActive(-1);
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (!page.items.length) return;
      const last = page.items.length - 1;
      const next = event.key === "ArrowDown" ? Math.min(active + 1, last) : active < 0 ? last : Math.max(active - 1, 0);
      setActive(next);
      requestAnimationFrame(() => document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" }));
    } else if (event.key === "Enter" && dropdownOpen) {
      event.preventDefault();
      if (page.items[active]) choose(page.items[active]);
    } else if (event.key === "Escape" && dropdownOpen) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      setActive(-1);
    }
  };

  return (
    <div className={styles.wrap}>
      {catalog.canCreate && (
        <div id={createFormId} className={styles.createRow} hidden={!creating}>
          {creating && (
            <>
              <label htmlFor={`${id}-new`}>Tên nhà cung cấp mới</label>
              <input
                id={`${id}-new`}
                className={styles.input}
                value={name}
                maxLength={255}
                disabled={disabled}
                onChange={(event) => onName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (!disabled && name.trim()) createSupplier();
                  }
                }}
              />
              <button type="button" disabled={disabled || !name.trim()} onClick={createSupplier}>
                Tạo nhà cung cấp
              </button>
            </>
          )}
        </div>
      )}
      {catalog.state === "denied" ? (
        <p>Bạn không có quyền xem danh sách nhà cung cấp.</p>
      ) : (
        <div
          ref={root}
          className={styles.wrap}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              setOpen(false);
              setActive(-1);
            }
          }}
        >
          <div className={styles.row}>
            <div className={styles.combobox}>
              <input
                ref={input}
                id={id}
                role="combobox"
                aria-label="Tìm hoặc chọn nhà cung cấp"
                aria-autocomplete="list"
                aria-expanded={dropdownOpen}
                aria-controls={dropdownOpen ? `${id}-options` : undefined}
                aria-activedescendant={dropdownOpen && active >= 0 ? optionId(active) : undefined}
                className={styles.input}
                value={dropdownOpen ? query : selected?.name ?? query}
                disabled={disabled}
                autoComplete="off"
                maxLength={100}
                placeholder="Tìm hoặc chọn nhà cung cấp…"
                onFocus={() => setOpen(true)}
                onClick={() => setOpen(true)}
                onChange={(event) => search(event.target.value)}
                onKeyDown={keyDown}
              />
              <ChevronDown size={16} aria-hidden="true" />
            </div>
            {selected && (
              <button
                type="button"
                className={styles.clear}
                disabled={disabled}
                onClick={() => {
                  onSelect(null);
                  search("");
                  input.current?.focus();
                }}
              >
                Bỏ chọn
              </button>
            )}
          </div>
          {dropdownOpen && (
            <div className={styles.dropdown}>
              <ul id={`${id}-options`} role="listbox" aria-label="Nhà cung cấp" aria-busy={loading}>
                {page.items.map((item, index) => (
                  <li
                    key={item.id}
                    id={optionId(index)}
                    role="option"
                    aria-selected={item.id === selected?.id}
                    className={index === active ? styles.active : undefined}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => choose(item)}
                  >
                    {item.name}
                  </li>
                ))}
              </ul>
              {loading && <p role="status">Đang tải nhà cung cấp…</p>}
              {error && (
                <div className={styles.errorRow}>
                  <p role="alert">{error}</p>
                  <button
                    type="button"
                    className={styles.retryBtn}
                    disabled={loading}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={retryLoad}
                  >
                    Thử tải lại
                  </button>
                </div>
              )}
              {!loading && !error && !page.items.length && (
                <p role="status">Không tìm thấy nhà cung cấp phù hợp.</p>
              )}
              {page.nextAfterSupplierId && (
                <button
                  type="button"
                  disabled={loading}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={loadMore}
                >
                  Tải thêm
                </button>
              )}
            </div>
          )}
          {!dropdownOpen && catalog.state === "error" && error && (
            <div className={styles.errorRow}>
              <p role="alert">{error}</p>
              <button type="button" className={styles.retryBtn} disabled={loading} onClick={retryLoad}>
                Thử tải lại
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
