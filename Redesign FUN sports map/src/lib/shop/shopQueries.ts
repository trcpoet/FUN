/**
 * The shop's reads as `{ key, fetch }` pairs for `useQuery` (stale-while-revalidate),
 * the same shape as `feedQueries`. A key encodes everything its fetch depends on.
 *
 * Catalog keys (`shop:…`) carry no identity — the catalog is the same for everyone.
 * Member keys live under `shop:me:<user id>:` and are cleared by `signOut()`.
 */

import { cachedAsync } from "../requestCache";
import { shopFiltersToParams, type ShopFilters } from "./filters";
import {
  fetchMyOrder,
  fetchMyOrders,
  fetchMyWishlist,
  fetchMyWishlistIds,
  fetchShopCards,
  fetchShopFacets,
  fetchShopHome,
  fetchGamesNearShop,
  fetchShopProduct,
  fetchShopVariantLines,
  searchShopProducts,
} from "./shopApi";

/** Catalog shelves and grids change when stock does; a minute is fresh enough to browse. */
export const SHOP_TTL_MS = 60_000;
/** A product page shows sizes left — keep it closer to live. */
export const SHOP_PRODUCT_TTL_MS = 20_000;
export const SHOP_ME_TTL_MS = 15_000;
/** Bag lines carry stock; checkout re-checks it, so this only keeps the bag honest. */
export const SHOP_LINES_TTL_MS = 10_000;

/** The prefix `signOut()` clears. */
export const SHOP_ME_PREFIX = "shop:me:";

async function orThrow<T>(p: Promise<{ data: T; error: Error | null }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data;
}

export const shopQueries = {
  home: (sports: string[]) => {
    const key = `shop:home:${[...sports].sort().join(",")}`;
    return { key, fetch: () => orThrow(fetchShopHome(sports)) };
  },
  search: (filters: ShopFilters, page: number) => ({
    key: `shop:search:${shopFiltersToParams(filters).toString()}:${page}`,
    fetch: () => orThrow(searchShopProducts(filters, page)),
  }),
  facets: (category: string | null) => ({
    key: `shop:facets:${category ?? "all"}`,
    fetch: () => orThrow(fetchShopFacets(category)),
  }),
  product: (slug: string) => ({
    key: `shop:product:${slug}`,
    fetch: () => orThrow(fetchShopProduct(slug)),
  }),
  /** Fresh name, price and stock for the bag's lines. Catalog data: no identity in the key. */
  cartLines: (variantIds: string[]) => {
    const ids = [...variantIds].sort();
    return { key: `shop:lines:${ids.join(",")}`, fetch: () => orThrow(fetchShopVariantLines(ids)) };
  },
  /**
   * Games near the shopper (rounded to ~1 km in the key, so a small move reuses it).
   * Guest and member rows differ only in host columns the shop never reads.
   */
  nearbyGames: (coords: { lat: number; lng: number }) => {
    const lat = Math.round(coords.lat * 100) / 100;
    const lng = Math.round(coords.lng * 100) / 100;
    return { key: `shop:near:${lat},${lng}`, fetch: () => orThrow(fetchGamesNearShop(lat, lng)) };
  },
  /** Cards for a guest's device saves. Catalog data; the ids are the guest's own, never sent anywhere else. */
  savedCards: (productIds: string[]) => ({
    key: `shop:cards:${productIds.join(",")}`,
    fetch: () => orThrow(fetchShopCards(productIds)),
  }),
  wishlist: (userId: string) => ({
    key: `${SHOP_ME_PREFIX}${userId}:wishlist`,
    fetch: () => orThrow(fetchMyWishlist()),
  }),
  wishlistIds: (userId: string) => ({
    key: `${SHOP_ME_PREFIX}${userId}:wishlist-ids`,
    fetch: () => orThrow(fetchMyWishlistIds()),
  }),
  orders: (userId: string) => ({
    key: `${SHOP_ME_PREFIX}${userId}:orders`,
    fetch: () => orThrow(fetchMyOrders()),
  }),
  order: (userId: string, orderId: string) => ({
    key: `${SHOP_ME_PREFIX}${userId}:order:${orderId}`,
    fetch: () => orThrow(fetchMyOrder(orderId)),
  }),
};

/** Warm the storefront before the Shop button finishes being pressed. */
export function prefetchShop(sports: string[] = []): void {
  const q = shopQueries.home(sports);
  void cachedAsync(q.key, SHOP_TTL_MS, q.fetch).catch(() => {});
}

/** Warm a product page from a card the pointer is resting on. */
export function prefetchShopProduct(slug: string): void {
  const q = shopQueries.product(slug);
  void cachedAsync(q.key, SHOP_PRODUCT_TTL_MS, q.fetch).catch(() => {});
}
