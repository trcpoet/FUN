/**
 * Confirm a payment the moment the shopper is back from Stripe.
 *
 * POST JSON { orderId, sessionId }, Authorization: Bearer <member JWT>.
 * → { success: true, data: { status } }
 *
 * The webhook is the system of record, but it can be late, and on a protected
 * Vercel preview it may never arrive. This asks Stripe directly for the session and,
 * if it is paid, applies the same idempotent `shop_mark_order_paid` the webhook would.
 * Only the order's owner can ask, and only Stripe's answer can mark anything paid.
 */
import { apiResponse, rateLimit } from "../server/lib/apiGuards";
import {
  bearerToken,
  callRpc,
  confirmableFacts,
  markPaidArgs,
  parseConfirmBody,
  serverEnv,
  userFromJwt,
} from "../server/lib/shopCheckout";
import { stripeRequest, type StripeCheckoutSession } from "../server/lib/stripe";

export const config = { runtime: "edge" };

type OrderRow = { id: string; user_id: string | null; status: string; stripe_session_id: string | null };

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== "POST") return apiResponse.error("METHOD_NOT_ALLOWED", "Method Not Allowed", 405);

  const limited = rateLimit(request, { key: "shop-confirm", limit: 30, windowMs: 60_000 });
  if (!limited.ok) {
    return apiResponse.error("RATE_LIMITED", "Too many requests", 429, { headers: { "Retry-After": String(limited.retryAfter) } });
  }

  const env = serverEnv();
  if (!env.supabaseUrl || !env.serviceKey || !env.anonKey || !env.stripeSecret) {
    return apiResponse.error("PAYMENTS_NOT_CONFIGURED", "Payments aren't set up.", 503);
  }

  const token = bearerToken(request);
  const user = token ? await userFromJwt(env.supabaseUrl, env.anonKey, token) : null;
  if (!user) return apiResponse.error("NOT_SIGNED_IN", "Sign in to see this order.", 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiResponse.error("INVALID_JSON", "Invalid JSON", 400);
  }
  const parsed = parseConfirmBody(body);
  if (!parsed.ok) return apiResponse.error("INVALID_REQUEST", "Invalid order or session", 400);

  // Whose order is it, and is this its session? Read with the service key, filtered
  // to the one row — the member's own RLS read would work too, but this also sees
  // the session id they cannot be trusted to send correctly.
  const res = await fetch(
    `${env.supabaseUrl.replace(/\/+$/, "")}/rest/v1/shop_orders?id=eq.${parsed.orderId}&select=id,user_id,status,stripe_session_id`,
    { headers: { apikey: env.serviceKey, Authorization: `Bearer ${env.serviceKey}` } },
  ).catch(() => null);
  const rows = res && res.ok ? ((await res.json()) as OrderRow[]) : null;
  const order = rows?.[0];
  if (!order || order.user_id !== user.id) return apiResponse.error("NOT_FOUND", "Order not found", 404);
  if (order.stripe_session_id !== parsed.sessionId) return apiResponse.error("SESSION_MISMATCH", "That checkout isn't for this order", 409);
  if (order.status !== "pending" && order.status !== "expired" && order.status !== "cancelled") {
    return apiResponse.success({ status: order.status });
  }

  const session = await stripeRequest<StripeCheckoutSession>(env.stripeSecret, "GET", `checkout/sessions/${parsed.sessionId}`, {
    expand: ["shipping_cost.shipping_rate"],
  });
  if (!session.ok) {
    console.error("[shop-checkout-confirm] stripe read failed:", session.message);
    return apiResponse.error("STRIPE_ERROR", "Couldn't reach the payment provider. Your order will update shortly.", 502);
  }

  const check = confirmableFacts(session.data, parsed.orderId);
  if (!check.ok) return apiResponse.success({ status: check.reason === "unpaid" ? "pending" : order.status });

  const paid = await callRpc<{ status: string }>(env.supabaseUrl, env.serviceKey, "shop_mark_order_paid", markPaidArgs(check.facts, parsed.orderId));
  if (paid.error || !paid.data) {
    console.error("[shop-checkout-confirm] mark paid failed:", paid.error);
    return apiResponse.error("ORDER_FAILED", "Payment received — your order will update shortly.", 500);
  }
  return apiResponse.success({ status: paid.data.status });
}
