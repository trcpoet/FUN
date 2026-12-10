/**
 * Every shop call to Supabase and to the /api checkout routes.
 *
 * Re-exported from `src/lib/api.ts`, so the rule holds: components never touch
 * `supabase` — they import from the API layer. Reads return `{ data, error }` and
 * never throw (the `shopQueries` objects turn them into throwing fetchers for
 * `useCachedQuery`); reads retry transient failures, writes never do.
 *
 * Catalog reads are the same for guests and members — the functions carry no
 * identity — so there is no member/guest pick here, unlike the map reads.
 */

import { supabase } from "../supabase";
import { getAuthSessionDeduped } from "../authDedup";
import { pickReadRpc } from "../guestRpc";
import type { NearbyGame } from "./nearby";
import { isMissingRpc } from "../rpcErrors";
import { retryTransient } from "../retryTransient";
import type { CartItem } from "./cart";
import { toSearchArgs, type ShopFilters } from "./filters";
import type {
  ShopFacets,
  ShopHome,
  ShopOrder,
  ShopOrderSummary,
  ShopProduct,
  ShopProductCard,
  ShopSearchRow,
  ShopVariantLine,
} from "./types";

export const SHOP_MIGRATION = "supabase/migrations/20261209120000_shop_schema.sql";

type Result<T> = { data: T; error: Error | null };

function toError(error: { message?: string; code?: string } | null, feature: string): Error | null {
  if (!error) return null;
  if (isMissingRpc(error)) return new Error(`The shop isn't deployed yet (${feature}). Run ${SHOP_MIGRATION} and the files after it.`);
  return new Error(error.message || `Couldn't load ${feature}.`);
}

const notConfigured = () => new Error("Supabase not configured");

// ---------------------------------------------------------------- catalog

export async function searchShopProducts(
  filters: ShopFilters,
  page: number,
): Promise<Result<{ items: ShopProductCard[]; total: number }>> {
  if (!supabase) return { data: { items: [], total: 0 }, error: notConfigured() };
  const { data, error } = await retryTransient(() => supabase!.rpc("shop_search_products", toSearchArgs(filters, page)));
  const rows = (data as ShopSearchRow[] | null) ?? [];
  return {
    data: { items: rows, total: rows.length > 0 ? Number(rows[0].total_count) : 0 },
    error: toError(error, "products"),
  };
}

export async function fetchShopProduct(slug: string): Promise<Result<ShopProduct | null>> {
  if (!supabase) return { data: null, error: notConfigured() };
  const { data, error } = await retryTransient(() => supabase!.rpc("get_shop_product", { p_slug: slug }));
  return { data: (data as ShopProduct | null) ?? null, error: toError(error, "this product") };
}

export async function fetchShopHome(sports: string[]): Promise<Result<ShopHome | null>> {
  if (!supabase) return { data: null, error: notConfigured() };
  const { data, error } = await retryTransient(() =>
    supabase!.rpc("get_shop_home", { p_sports: sports.length > 0 ? sports : null }),
  );
  return { data: (data as ShopHome | null) ?? null, error: toError(error, "the shop") };
}

export async function fetchShopFacets(category: string | null): Promise<Result<ShopFacets | null>> {
  if (!supabase) return { data: null, error: notConfigured() };
  const { data, error } = await retryTransient(() => supabase!.rpc("get_shop_facets", { p_category: category }));
  return { data: (data as ShopFacets | null) ?? null, error: toError(error, "filters") };
}

/** How far the storefront looks for games to gear up for. */
export const SHOP_NEARBY_RADIUS_KM = 15;

/**
 * Games around a point, for the storefront — through the same member/guest pair as the
 * map (`pickReadRpc`), and only the columns a guest may see: what, where, when, how many.
 */
export async function fetchGamesNearShop(lat: number, lng: number, radiusKm = SHOP_NEARBY_RADIUS_KM): Promise<Result<NearbyGame[]>> {
  if (!supabase) return { data: [], error: notConfigured() };
  const fn = await pickReadRpc("get_games_nearby", "get_guest_games_nearby");
  const { data, error } = await retryTransient(() =>
    supabase!
      .rpc(fn, { lat, lng, radius_km: radiusKm })
      .select("id,title,sport,starts_at,status,spots_remaining,location_label,lat,lng,distance_km")
      .limit(200),
  );
  return { data: (data as NearbyGame[] | null) ?? [], error: error ? new Error(error.message || "Couldn't load games nearby.") : null };
}

/** Fresh name, price, picture and stock for cart lines — works signed out. */
export async function fetchShopVariantLines(variantIds: string[]): Promise<Result<ShopVariantLine[]>> {
  if (!supabase || variantIds.length === 0) return { data: [], error: supabase ? null : notConfigured() };
  const { data, error } = await retryTransient(() =>
    supabase!.rpc("get_shop_variants", { p_variant_ids: variantIds.slice(0, 50) }),
  );
  return { data: (data as ShopVariantLine[] | null) ?? [], error: toError(error, "your bag") };
}

/** Grid cards for products by id, in that order — a guest's saves on this device. */
export async function fetchShopCards(productIds: string[]): Promise<Result<ShopProductCard[]>> {
  if (!supabase || productIds.length === 0) return { data: [], error: supabase ? null : notConfigured() };
  const { data, error } = await retryTransient(() =>
    supabase!.rpc("get_shop_cards", { p_ids: productIds.slice(0, 100) }),
  );
  return { data: (data as ShopProductCard[] | null) ?? [], error: toError(error, "saved items") };
}

/** Public URL of a product photo in the `shop` bucket (or an absolute URL as stored). */
export function shopImageUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (/^https?:\/\//i.test(path)) return path;
  if (!supabase) return null;
  return supabase.storage.from("shop").getPublicUrl(path).data.publicUrl;
}

// ---------------------------------------------------------------- member lists

/** Returns the state AFTER the toggle (the LikeButton shape). */
export async function toggleShopWishlist(productId: string): Promise<{ saved: boolean; error: Error | null }> {
  if (!supabase) return { saved: false, error: notConfigured() };
  const { data, error } = await supabase.rpc("shop_toggle_wishlist", { p_product_id: productId });
  return { saved: data === true, error: toError(error, "saving") };
}

export async function fetchMyWishlist(): Promise<Result<(ShopProductCard & { saved_at: string })[]>> {
  if (!supabase) return { data: [], error: notConfigured() };
  const { data, error } = await retryTransient(() => supabase!.rpc("get_my_wishlist"));
  return { data: (data as (ShopProductCard & { saved_at: string })[] | null) ?? [], error: toError(error, "saved items") };
}

export async function fetchMyWishlistIds(): Promise<Result<string[]>> {
  if (!supabase) return { data: [], error: notConfigured() };
  const { data, error } = await retryTransient(() => supabase!.rpc("get_my_wishlist_ids"));
  return { data: (data as string[] | null) ?? [], error: toError(error, "saved items") };
}

/** Fold a guest's device saves (newest first) into the member's list. Never retried: it writes. */
export async function mergeShopWishlist(productIds: string[]): Promise<{ added: number; error: Error | null }> {
  if (!supabase || productIds.length === 0) return { added: 0, error: supabase ? null : notConfigured() };
  const { data, error } = await supabase.rpc("shop_merge_wishlist", { p_ids: productIds.slice(0, 100) });
  return { added: typeof data === "number" ? data : 0, error: toError(error, "saved items") };
}

export async function setShopCartItem(variantId: string, quantity: number): Promise<{ error: Error | null }> {
  if (!supabase) return { error: notConfigured() };
  const { error } = await supabase.rpc("shop_set_cart_item", { p_variant_id: variantId, p_quantity: quantity });
  return { error: toError(error, "your bag") };
}

export async function mergeShopCart(items: CartItem[]): Promise<{ error: Error | null }> {
  if (!supabase || items.length === 0) return { error: supabase ? null : notConfigured() };
  const { error } = await supabase.rpc("shop_merge_cart", {
    p_items: items.map((i) => ({ variant_id: i.variantId, quantity: i.quantity })),
  });
  return { error: toError(error, "your bag") };
}

export async function fetchMyCart(): Promise<Result<(ShopVariantLine & { quantity: number })[]>> {
  if (!supabase) return { data: [], error: notConfigured() };
  const { data, error } = await retryTransient(() => supabase!.rpc("get_my_cart"));
  return { data: (data as (ShopVariantLine & { quantity: number })[] | null) ?? [], error: toError(error, "your bag") };
}

export async function fetchMyOrders(): Promise<Result<ShopOrderSummary[]>> {
  if (!supabase) return { data: [], error: notConfigured() };
  const { data, error } = await retryTransient(() => supabase!.rpc("get_my_orders", { p_limit: 50, p_offset: 0 }));
  return { data: (data as ShopOrderSummary[] | null) ?? [], error: toError(error, "your orders") };
}

export async function fetchMyOrder(orderId: string): Promise<Result<ShopOrder | null>> {
  if (!supabase) return { data: null, error: notConfigured() };
  const { data, error } = await retryTransient(() => supabase!.rpc("get_my_order", { p_order_id: orderId }));
  return { data: (data as ShopOrder | null) ?? null, error: toError(error, "this order") };
}

// ---------------------------------------------------------------- checkout (/api)

export type CheckoutProblemLine = { variant_id: string; available: number; reason: "stock" | "unavailable" };

export type CheckoutError = {
  code: string;
  message: string;
  /** For SHOP_OUT_OF_STOCK: which lines changed and what is left. */
  lines?: CheckoutProblemLine[];
};

async function bearer(): Promise<string | null> {
  const session = await getAuthSessionDeduped();
  return session?.access_token ?? null;
}

async function postJson<T>(path: string, body: unknown): Promise<{ data: T | null; error: CheckoutError | null }> {
  const token = await bearer();
  if (!token) return { data: null, error: { code: "NOT_SIGNED_IN", message: "Sign in to check out." } };
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
    });
  } catch {
    return { data: null, error: { code: "NETWORK", message: "Can't reach the server. Check your connection." } };
  }
  const json = (await res.json().catch(() => null)) as
    | { success: true; data: T }
    | { success: false; error: CheckoutError }
    | null;
  if (json && json.success) return { data: json.data, error: null };
  return {
    data: null,
    error:
      json && !json.success && json.error
        ? json.error
        : { code: `HTTP_${res.status}`, message: "Checkout is unavailable right now. Try again in a moment." },
  };
}

/** Reserve the bag and open Stripe Checkout. The server prices every line. */
export function startCheckout(items: CartItem[]) {
  return postJson<{ url: string; orderId: string }>("/api/shop-checkout", {
    items: items.map((i) => ({ variantId: i.variantId, quantity: i.quantity })),
  });
}

/**
 * Back from Stripe: ask the server to confirm the payment now rather than wait for
 * the webhook (which may be late, or blocked on a preview deployment).
 */
export function confirmCheckout(orderId: string, sessionId: string) {
  return postJson<{ status: string }>("/api/shop-checkout-confirm", { orderId, sessionId });
}
