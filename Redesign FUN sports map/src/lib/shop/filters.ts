/**
 * The browse page's filters live in the URL, as they did in the Nike reference
 * (`parseFilterParams` / `toggleArrayParam`): a filtered grid is a link you can
 * share and a reload lands where you were. Filter taps replace the history entry
 * (no Back-button trail of every chip); a new search pushes one.
 *
 * `parseShopFilters` is the only door from the URL in — it validates every value,
 * because the query string is whatever someone typed or pasted. `shopFiltersToParams`
 * writes the canonical form back (sorted lists, defaults omitted) so the same filters
 * always make the same URL, which is also the cache key.
 */

import type { ColorFamily, ShopGender } from "./types";

export const SHOP_SORTS = ["featured", "newest", "price_asc", "price_desc", "relevance"] as const;
export type ShopSort = (typeof SHOP_SORTS)[number];

export const SORT_LABELS: Record<ShopSort, string> = {
  featured: "Featured",
  newest: "Newest",
  price_asc: "Price: low to high",
  price_desc: "Price: high to low",
  relevance: "Best match",
};

export const SHOP_GENDERS: ShopGender[] = ["men", "women", "unisex", "kids"];

export const COLOR_FAMILIES: ColorFamily[] = [
  "black", "white", "grey", "blue", "cyan", "green", "red",
  "orange", "yellow", "purple", "pink", "brown", "multi",
];

/** Preset bands in whole dollars, like a store's price filter. `max` null = no ceiling. */
export const PRICE_BANDS: { id: string; label: string; min: number; max: number | null }[] = [
  { id: "0-25", label: "Under $25", min: 0, max: 25 },
  { id: "25-50", label: "$25 – $50", min: 25, max: 50 },
  { id: "50-100", label: "$50 – $100", min: 50, max: 100 },
  { id: "100-150", label: "$100 – $150", min: 100, max: 150 },
  { id: "150-", label: "Over $150", min: 150, max: null },
];

export type ShopFilters = {
  q: string;
  category: string | null;
  sport: string | null;
  genders: ShopGender[];
  colors: ColorFamily[];
  sizes: string[];
  /** A PRICE_BANDS id. */
  price: string | null;
  onSale: boolean;
  inStock: boolean;
  sort: ShopSort;
};

export const EMPTY_FILTERS: ShopFilters = {
  q: "",
  category: null,
  sport: null,
  genders: [],
  colors: [],
  sizes: [],
  price: null,
  onSale: false,
  inStock: false,
  sort: "featured",
};

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
// Sport ids are catalog labels ("Beach Volleyball", "Strength Training").
const SPORT = /^[A-Za-z][A-Za-z ]{0,39}$/;
// Sizes are short labels: "M", "10.5", "Size 7", "4 3/8", "S (M 6–7)", "24 oz".
const SIZE = /^[\w ./()–-]{1,20}$/u;

function list(params: URLSearchParams, key: string): string[] {
  return params
    .getAll(key)
    .flatMap((v) => v.split(","))
    .map((v) => v.trim())
    .filter(Boolean);
}

function uniqueSorted<T extends string>(values: T[]): T[] {
  return [...new Set(values)].sort();
}

export function parseShopFilters(params: URLSearchParams): ShopFilters {
  const q = (params.get("q") ?? "").trim().slice(0, 80);
  const category = params.get("category");
  const sport = params.get("sport");
  const price = params.get("price");
  const sort = params.get("sort") as ShopSort | null;
  return {
    q,
    category: category && SLUG.test(category) ? category : null,
    sport: sport && SPORT.test(sport) ? sport : null,
    genders: uniqueSorted(list(params, "gender").filter((g): g is ShopGender => (SHOP_GENDERS as string[]).includes(g))),
    colors: uniqueSorted(list(params, "color").filter((c): c is ColorFamily => (COLOR_FAMILIES as string[]).includes(c))),
    sizes: uniqueSorted(list(params, "size").filter((s) => SIZE.test(s))).slice(0, 20),
    price: price && PRICE_BANDS.some((b) => b.id === price) ? price : null,
    onSale: params.get("sale") === "1",
    inStock: params.get("instock") === "1",
    // With a search term and no explicit sort, the best match leads.
    sort: sort && (SHOP_SORTS as readonly string[]).includes(sort) ? sort : q ? "relevance" : "featured",
  };
}

/** Canonical query string: stable order, defaults omitted. */
export function shopFiltersToParams(f: ShopFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set("q", f.q.trim());
  if (f.category) p.set("category", f.category);
  if (f.sport) p.set("sport", f.sport);
  if (f.genders.length) p.set("gender", uniqueSorted(f.genders).join(","));
  if (f.colors.length) p.set("color", uniqueSorted(f.colors).join(","));
  if (f.sizes.length) p.set("size", uniqueSorted(f.sizes).join(","));
  if (f.price) p.set("price", f.price);
  if (f.onSale) p.set("sale", "1");
  if (f.inStock) p.set("instock", "1");
  const defaultSort: ShopSort = f.q.trim() ? "relevance" : "featured";
  if (f.sort !== defaultSort) p.set("sort", f.sort);
  return p;
}

export function shopBrowsePath(f: Partial<ShopFilters> = {}): string {
  const qs = shopFiltersToParams({ ...EMPTY_FILTERS, ...f }).toString();
  return qs ? `/shop/browse?${qs}` : "/shop/browse";
}

type ListKey = "genders" | "colors" | "sizes";

/** Add the value if absent, remove it if present. */
export function toggleFilterValue<K extends ListKey>(f: ShopFilters, key: K, value: ShopFilters[K][number]): ShopFilters {
  const current = f[key] as string[];
  const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
  return { ...f, [key]: uniqueSorted(next) } as ShopFilters;
}

/** Everything a shopper narrowed by, except the search term and the sort. */
export function activeFilterCount(f: ShopFilters): number {
  return (
    (f.category ? 1 : 0) +
    (f.sport ? 1 : 0) +
    f.genders.length +
    f.colors.length +
    f.sizes.length +
    (f.price ? 1 : 0) +
    (f.onSale ? 1 : 0) +
    (f.inStock ? 1 : 0)
  );
}

/** Clear the narrowing but keep what they searched for and how it's sorted. */
export function clearFilters(f: ShopFilters): ShopFilters {
  return { ...EMPTY_FILTERS, q: f.q, sort: f.sort };
}

/** Changing category resets sizes: S/M/L means nothing among shoe sizes. */
export function withCategory(f: ShopFilters, category: string | null): ShopFilters {
  return { ...f, category, sizes: category === f.category ? f.sizes : [] };
}

export const SHOP_PAGE_SIZE = 24;

/** The RPC arguments for `shop_search_products`. */
export function toSearchArgs(f: ShopFilters, page: number, pageSize = SHOP_PAGE_SIZE) {
  const band = PRICE_BANDS.find((b) => b.id === f.price) ?? null;
  return {
    p_q: f.q.trim() || null,
    p_category: f.category,
    p_sport: f.sport,
    p_genders: f.genders.length ? f.genders : null,
    p_colors: f.colors.length ? f.colors : null,
    p_sizes: f.sizes.length ? f.sizes : null,
    p_price_min: band ? band.min * 100 : null,
    // Inclusive bands would double-count $50 in both "$25 – $50" and "$50 – $100".
    p_price_max: band && band.max != null ? band.max * 100 - 1 : null,
    p_on_sale: f.onSale,
    p_in_stock: f.inStock,
    p_sort: f.sort,
    p_limit: pageSize,
    p_offset: Math.max(0, page) * pageSize,
  };
}
