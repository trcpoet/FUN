/**
 * Stripe → FUN: the record of what was actually paid.
 *
 * Point a Stripe webhook endpoint at /api/stripe-webhook with these events:
 *   checkout.session.completed, checkout.session.async_payment_succeeded,
 *   checkout.session.async_payment_failed, checkout.session.expired
 * and put its signing secret in STRIPE_WEBHOOK_SECRET.
 *
 * The signature is checked over the raw body before anything else is read. The
 * session is then re-read from Stripe's API (with the chosen shipping rate expanded)
 * rather than trusted from the payload, and applied with the same idempotent
 * functions the return-page confirm uses — so a duplicate or out-of-order delivery
 * changes nothing. Any 2xx tells Stripe to stop retrying; a 5xx asks it to retry.
 */
import { callRpc, confirmableFacts, markPaidArgs, serverEnv } from "../server/lib/shopCheckout";
import { stripeRequest, verifyStripeSignature, type StripeCheckoutSession } from "../server/lib/stripe";

export const config = { runtime: "edge" };

type StripeEvent = { id: string; type: string; data?: { object?: { id?: string; object?: string } } };

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== "POST") return json(405, { error: "Method Not Allowed" });

  const env = serverEnv();
  if (!env.stripeWebhookSecret || !env.stripeSecret || !env.supabaseUrl || !env.serviceKey) {
    return json(503, { error: "Webhook not configured" });
  }

  const raw = await request.text();
  const valid = await verifyStripeSignature(raw, request.headers.get("stripe-signature"), env.stripeWebhookSecret);
  if (!valid) return json(400, { error: "Invalid signature" });

  let event: StripeEvent;
  try {
    event = JSON.parse(raw) as StripeEvent;
  } catch {
    return json(400, { error: "Invalid JSON" });
  }

  const sessionId = event.data?.object?.object === "checkout.session" ? event.data.object.id : undefined;
  if (!sessionId) return json(200, { received: true, ignored: event.type });

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = await stripeRequest<StripeCheckoutSession>(env.stripeSecret, "GET", `checkout/sessions/${sessionId}`, {
        expand: ["shipping_cost.shipping_rate"],
      });
      if (!session.ok) return json(502, { error: "Could not read session" }); // Stripe retries
      const orderId = session.data.client_reference_id ?? session.data.metadata?.order_id ?? null;
      if (!orderId) return json(200, { received: true, ignored: "no order" });
      const check = confirmableFacts(session.data, orderId);
      // Completed but not yet paid (a delayed method): async_payment_succeeded follows.
      if (!check.ok) return json(200, { received: true, status: "pending" });
      const paid = await callRpc<{ status: string }>(env.supabaseUrl, env.serviceKey, "shop_mark_order_paid", markPaidArgs(check.facts, orderId));
      if (paid.error) {
        // Unknown order or session mismatch will never succeed on retry; anything else might.
        const permanent = paid.error.message === "SHOP_ORDER_NOT_FOUND" || paid.error.message === "SHOP_SESSION_MISMATCH";
        console.error("[stripe-webhook] mark paid failed:", paid.error);
        return json(permanent ? 200 : 500, { received: true, error: paid.error.message });
      }
      return json(200, { received: true, status: paid.data?.status });
    }
    case "checkout.session.expired":
    case "checkout.session.async_payment_failed": {
      const orderId = await (async () => {
        const s = await stripeRequest<StripeCheckoutSession>(env.stripeSecret, "GET", `checkout/sessions/${sessionId}`);
        return s.ok ? (s.data.client_reference_id ?? s.data.metadata?.order_id ?? null) : null;
      })();
      if (!orderId) return json(200, { received: true, ignored: "no order" });
      const expired = await callRpc<string>(env.supabaseUrl, env.serviceKey, "shop_expire_order", {
        p_order_id: orderId,
        p_session_id: sessionId,
      });
      if (expired.error) return json(500, { error: expired.error.message });
      return json(200, { received: true, status: expired.data });
    }
    default:
      return json(200, { received: true, ignored: event.type });
  }
}
