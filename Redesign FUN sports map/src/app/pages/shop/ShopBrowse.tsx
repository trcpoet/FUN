import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { ChevronDown, Search, SlidersHorizontal, X } from "lucide-react";
import { useQuery } from "../../../hooks/useCachedQuery";
import { SHOP_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import {
  PRICE_BANDS,
  SHOP_PAGE_SIZE,
  SORT_LABELS,
  SHOP_SORTS,
  activeFilterCount,
  clearFilters,
  parseShopFilters,
  shopFiltersToParams,
  toggleFilterValue,
  withCategory,
  type ShopFilters,
  type ShopSort,
} from "../../../lib/shop/filters";
import { ProductGrid, ProductGridSkeleton } from "../../components/shop/ProductCard";
import { ShopFilterPanel, ShopFiltersSheet } from "../../components/shop/ShopFiltersSheet";
import { SHOP_FOCUS, SHOP_PRIMARY_BUTTON, SHOP_SECONDARY_BUTTON, ShopNotice, ShopPage } from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";

const GENDER_LABEL: Record<string, string> = { men: "Men", women: "Women", unisex: "Unisex", kids: "Kids" };

/** One page of results; pages after the first render under it as "Load more" is pressed. */
function ResultsPage({ filters, page }: { filters: ShopFilters; page: number }) {
  const q = useQuery(shopQueries.search(filters, page), SHOP_TTL_MS);
  if (q.loading) return <ProductGridSkeleton count={4} beside />;
  if (q.error && !q.data) return <p className="py-4 text-center text-sm text-slate-400">Couldn&apos;t load more.</p>;
  return <ProductGrid products={q.data?.items ?? []} priorityCount={0} beside />;
}

/**
 * /shop/browse — the grid, filtered by the URL (see lib/shop/filters). A filtered
 * grid is a link someone can share; a reload lands on the same results.
 */
export default function ShopBrowse() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseShopFilters(params), [params]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [pages, setPages] = useState(1);
  const [q, setQ] = useState(filters.q);
  const canonical = shopFiltersToParams(filters).toString();

  // New filters start over at the first page; a new search term refills the box.
  useEffect(() => {
    setPages(1);
  }, [canonical]);
  useEffect(() => {
    setQ(filters.q);
  }, [filters.q]);

  const first = useQuery(shopQueries.search(filters, 0), SHOP_TTL_MS);
  const facets = useQuery(shopQueries.facets(filters.category), SHOP_TTL_MS);
  const total = first.data?.total ?? null;

  const categoryName = facets.data?.categories.find((c) => c.id === filters.category)?.name ?? null;
  const title = filters.q ? `“${filters.q}”` : (categoryName ?? (filters.sport ? `${filters.sport} gear` : "All gear"));

  useEffect(() => {
    const previous = document.title;
    document.title = `${filters.q ? `Search: ${filters.q}` : (categoryName ?? "All gear")} · FUN Shop`;
    return () => {
      document.title = previous;
    };
  }, [filters.q, categoryName]);

  const apply = (next: ShopFilters, push = false) => {
    setParams(shopFiltersToParams(next), { replace: !push, preventScrollReset: true });
  };

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    // A new search is a new place: push it, so Back returns to what was there before.
    apply({ ...filters, q: q.trim(), sort: q.trim() ? "relevance" : "featured" }, true);
  };

  const count = activeFilterCount(filters);
  const chips: { key: string; label: string; remove: () => ShopFilters }[] = [
    ...(filters.category ? [{ key: "category", label: categoryName ?? filters.category, remove: () => withCategory(filters, null) }] : []),
    ...(filters.sport ? [{ key: "sport", label: filters.sport, remove: () => ({ ...filters, sport: null }) }] : []),
    ...filters.genders.map((g) => ({ key: `g-${g}`, label: GENDER_LABEL[g] ?? g, remove: () => toggleFilterValue(filters, "genders", g) })),
    ...filters.colors.map((c) => ({ key: `c-${c}`, label: c, remove: () => toggleFilterValue(filters, "colors", c) })),
    ...filters.sizes.map((s) => ({ key: `s-${s}`, label: `Size ${s}`, remove: () => toggleFilterValue(filters, "sizes", s) })),
    ...(filters.price ? [{ key: "price", label: PRICE_BANDS.find((b) => b.id === filters.price)?.label ?? filters.price, remove: () => ({ ...filters, price: null }) }] : []),
    ...(filters.onSale ? [{ key: "sale", label: "On sale", remove: () => ({ ...filters, onSale: false }) }] : []),
    ...(filters.inStock ? [{ key: "stock", label: "In stock", remove: () => ({ ...filters, inStock: false }) }] : []),
  ];

  const shownSoFar = Math.min(total ?? 0, pages * SHOP_PAGE_SIZE);

  return (
    <ShopPage
      title={title}
      eyebrow={total == null ? "FUN Shop" : `${total} ${total === 1 ? "product" : "products"}`}
      backTo="/shop"
      wide="xl"
    >
      <div className="lg:grid lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-8">
      {/* Wide screens keep the filters in view beside the grid; narrower ones open them in a sheet. */}
      <aside aria-labelledby="browse-filters-title" className="hidden lg:block">
        <div className="sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto pb-6 pr-1 [scrollbar-width:thin]">
          <div className="flex items-center justify-between gap-2">
            <h2 id="browse-filters-title" className="text-sm font-extrabold uppercase tracking-[0.08em] text-white">
              Filters
            </h2>
            <button
              type="button"
              disabled={count === 0}
              onClick={() => apply(clearFilters(filters))}
              className={cn("inline-flex min-h-11 items-center px-2 text-xs text-slate-400 underline-offset-4 hover:text-white hover:underline disabled:opacity-40", SHOP_FOCUS)}
            >
              Clear all
            </button>
          </div>
          <ShopFilterPanel filters={filters} onChange={(next) => apply(next)} facets={facets.data ?? undefined} dense />
        </div>
      </aside>

      <div className="min-w-0">
      <form role="search" onSubmit={submitSearch} className="flex gap-2">
        <label htmlFor="browse-search" className="sr-only">
          Search the shop
        </label>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            id="browse-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search gear"
            autoComplete="off"
            enterKeyHint="search"
            className={cn("h-11 w-full rounded-full border border-white/10 bg-black/40 pl-11 pr-4 text-sm text-white placeholder:text-slate-400", SHOP_FOCUS)}
          />
        </div>
        <button type="submit" className={cn(SHOP_SECONDARY_BUTTON, "px-4")}>
          Search
        </button>
      </form>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className={cn(SHOP_SECONDARY_BUTTON, "px-4 lg:hidden")}
          aria-label={count > 0 ? `Filters, ${count} applied` : "Filters"}
        >
          <SlidersHorizontal className="size-4" aria-hidden />
          Filters
          {count > 0 ? (
            <span aria-hidden className="rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground">
              {count}
            </span>
          ) : null}
        </button>

        <div className="relative">
          <label htmlFor="browse-sort" className="sr-only">
            Sort by
          </label>
          <select
            id="browse-sort"
            value={filters.sort}
            onChange={(e) => apply({ ...filters, sort: e.target.value as ShopSort })}
            className={cn(
              "h-11 appearance-none rounded-full border border-white/15 bg-white/[0.04] pl-4 pr-10 text-sm text-slate-200",
              SHOP_FOCUS,
            )}
          >
            {SHOP_SORTS.filter((s) => s !== "relevance" || filters.q).map((s) => (
              <option key={s} value={s} className="bg-slate-900">
                {SORT_LABELS[s]}
              </option>
            ))}
          </select>
          <ChevronDown className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        </div>

        {chips.length > 0 ? (
          <ul className="flex flex-wrap gap-2" aria-label="Applied filters">
            {chips.map((chip) => (
              <li key={chip.key}>
                <button
                  type="button"
                  onClick={() => apply(chip.remove())}
                  className={cn(
                    "inline-flex min-h-11 items-center gap-1 rounded-full border border-primary/30 bg-primary/10 px-3 text-xs capitalize text-white transition hover:border-primary/60",
                    SHOP_FOCUS,
                  )}
                  aria-label={`Remove filter: ${chip.label}`}
                >
                  {chip.label}
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
            <li>
              <button
                type="button"
                onClick={() => apply(clearFilters(filters))}
                className={cn("inline-flex min-h-11 items-center px-2 text-xs text-slate-400 underline-offset-4 hover:text-white hover:underline", SHOP_FOCUS)}
              >
                Clear all
              </button>
            </li>
          </ul>
        ) : null}
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {total == null ? "" : `${total} ${total === 1 ? "product" : "products"} found`}
      </p>

      <div className="mt-6">
        {first.loading ? (
          <ProductGridSkeleton count={8} beside />
        ) : first.error && !first.data ? (
          <ShopNotice
            title="Couldn't load products"
            body={first.error.message}
            action={
              <button type="button" onClick={first.refetch} className={SHOP_PRIMARY_BUTTON}>
                Try again
              </button>
            }
          />
        ) : total === 0 ? (
          <ShopNotice
            title="Nothing matches yet"
            body={count > 0 ? "Try removing a filter or two." : "Try another word — or browse every department."}
            action={
              <button type="button" onClick={() => apply(count > 0 ? clearFilters(filters) : clearFilters({ ...filters, q: "" }), true)} className={SHOP_PRIMARY_BUTTON}>
                {count > 0 ? "Clear filters" : "Browse all gear"}
              </button>
            }
          />
        ) : (
          <div className="grid gap-3">
            <ProductGrid products={first.data?.items ?? []} heading="Products" beside />
            {Array.from({ length: pages - 1 }, (_, i) => (
              <ResultsPage key={`${canonical}:${i + 1}`} filters={filters} page={i + 1} />
            ))}
            {total != null && shownSoFar < total ? (
              <div className="mt-4 flex flex-col items-center gap-2">
                <p className="text-xs text-slate-400">
                  Showing {shownSoFar} of {total}
                </p>
                <button type="button" onClick={() => setPages((p) => p + 1)} className={SHOP_SECONDARY_BUTTON}>
                  Load more
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>

      </div>
      </div>

      <ShopFiltersSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        filters={filters}
        onChange={(next) => apply(next)}
        facets={facets.data ?? undefined}
        total={total}
      />
    </ShopPage>
  );
}
