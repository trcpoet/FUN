/**
 * Start a checkout: reserve the bag, price it on the server, open Stripe Checkout.
 *
 * POST JSON { items: [{ variantId, quantity }] }, Authorization: Bearer <member JWT>.
 * → { success: true, data: { url, orderId } } — the client redirects to `url`.
 *
 * The client sends ids and quantities only. Prices, stock and who may buy are
 * decided by `shop_create_pending_order` (service role), which also holds the units
 * for the session's 30 minutes. If Stripe can't be reached the hold is released at
 * once rather than left to lapse.
 *
 * Env: SUPABASE_URL (or VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY,
 * SUPABASE_ANON_KEY (or VITE_SUPABASE_ANON_KEY), STRIPE_SECRET_KEY.
 */
import { apiResponse, rateLimit } from "../server/lib/apiGuards";
import {
  bearerToken,
  callRpc,
  checkoutFailure,
  parseCheckoutBody,
  publicImageUrl,
  resolveReturnOrigin,
  serverEnv,
  userFromJwt,
} from "../server/lib/shopCheckout";
import { checkoutSessionParams, stripeRequest, type StripeCheckoutSession } from "../server/lib/stripe";
import { shippingOptions } from "../src/lib/shop/shipping";

export const config = { runtime: "edge" };

type PendingOrder = {
  order_id: string;
  expires_at: string;
  subtotal_cents: number;
  item_count: number;
  superseded_sessions: string[];
  items: {
    product_name: string;
    colorway_name: string;
    size: string;
    image_path: string | null;
    unit_price_cents: number;
    quantity: number;
  }[];
};

/** Stripe requires a session to stay open at least 30 minutes. */
const SESSION_MINUTES = 31;

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== "POST") return apiResponse.error("METHOD_NOT_ALLOWED", "Method Not Allowed", 405);

  const limited = rateLimit(request, { key: "shop-checkout", limit: 12, windowMs: 60_000 });
  if (!limited.ok) {
    return apiResponse.error("RATE_LIMITED", "Too many checkout attempts — wait a moment.", 429, {
      headers: { "Retry-After": String(limited.retryAfter) },
    });
  }

  const env = serverEnv();
  if (!env.supabaseUrl || !env.serviceKey || !env.anonKey) {
    return apiResponse.error("SERVER_NOT_CONFIGURED", "Checkout is unavailable right now.", 503);
  }
  if (!env.stripeSecret) {
    return apiResponse.error("PAYMENTS_NOT_CONFIGURED", "Checkout isn't switched on yet — payments aren't set up.", 503);
  }

  const token = bearerToken(request);
  const user = token ? await userFromJwt(env.supabaseUrl, env.anonKey, token) : null;
  if (!user) return apiResponse.error("NOT_SIGNED_IN", "Sign in to check out.", 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiResponse.error("INVALID_JSON", "Invalid JSON", 400);
  }
  const parsed = parseCheckoutBody(body);
  if (!parsed.ok) return apiResponse.error("INVALID_ITEMS", parsed.message, 400);

  const origin = resolveReturnOrigin(request.headers.get("origin"), env);
  if (!origin) return apiResponse.error("SERVER_NOT_CONFIGURED", "Checkout is unavailable right now.", 503);

  const created = await callRpc<PendingOrder>(env.supabaseUrl, env.serviceKey, "shop_create_pending_order", {
    p_user_id: user.id,
    p_items: parsed.items,
    p_email: user.email,
  });
  if (created.error || !created.data) {
    const failure = checkoutFailure(created.error);
    if (failure.code === "ORDER_FAILED") console.error("[shop-checkout] create order failed:", created.error);
    return new Response(
      JSON.stringify({ success: false, error: { code: failure.code, message: failure.message, lines: failure.lines } }),
      { status: failure.status, headers: { "Content-Type": "application/json" } },
    );
  }
  const order = created.data;

  const session = await stripeRequest<StripeCheckoutSession>(
    env.stripeSecret,
    "POST",
    "checkout/sessions",
    checkoutSessionParams({
      orderId: order.order_id,
      email: user.email,
      lines: order.items.map((i) => ({
        product_name: i.product_name,
        colorway_name: i.colorway_name,
        size: i.size,
        unit_price_cents: i.unit_price_cents,
        quantity: i.quantity,
        image_url: publicImageUrl(env.supabaseUrl, i.image_path),
      })),
      shipping: shippingOptions(order.subtotal_cents).map((s) => ({
        label: s.id === "express" ? "Express" : "Standard",
        cents: s.cents,
        minDays: s.minDays,
        maxDays: s.maxDays,
      })),
      origin,
      expiresAtSec: Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60,
    }),
    { idempotencyKey: `checkout-${order.order_id}` },
  );

  if (!session.ok || !session.data.url) {
    console.error("[shop-checkout] stripe session failed:", session.ok ? "no url" : session.message);
    await callRpc(env.supabaseUrl, env.serviceKey, "shop_release_order", { p_order_id: order.order_id });
    return apiResponse.error("STRIPE_ERROR", "Couldn't open secure checkout. Your bag is unchanged — try again.", 502);
  }

  const expiresAt = new Date((session.data.expires_at ?? Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60) * 1000).toISOString();
  const attached = await callRpc(env.supabaseUrl, env.serviceKey, "shop_attach_checkout_session", {
    p_order_id: order.order_id,
    p_session_id: session.data.id,
    p_session_expires_at: expiresAt,
  });
  if (attached.error) {
    // Without the session id the webhook can't find this order: close the session
    // and give the units back rather than take a payment we can't match.
    console.error("[shop-checkout] attach failed:", attached.error);
    await stripeRequest(env.stripeSecret, "POST", `checkout/sessions/${session.data.id}/expire`);
    await callRpc(env.supabaseUrl, env.serviceKey, "shop_release_order", { p_order_id: order.order_id });
    return apiResponse.error("ORDER_FAILED", "Couldn't start checkout. Try again in a moment.", 500);
  }

  // An earlier checkout of this member's was superseded in the database; close its
  // Stripe page too so it can't be paid. Best-effort — a late payment there is still
  // handled (shop_mark_order_paid takes what stock is left or flags it for review).
  await Promise.allSettled(
    (order.superseded_sessions ?? []).map((id) => stripeRequest(env.stripeSecret, "POST", `checkout/sessions/${id}/expire`)),
  );

  return apiResponse.success({ url: session.data.url, orderId: order.order_id });
}
