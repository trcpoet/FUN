/**
 * The slice of Stripe the shop needs, over REST + WebCrypto instead of the SDK.
 *
 * FUN's /api routes all run on the Edge runtime; the Stripe SDK is large for an Edge
 * bundle and needs adapters there. What the shop uses is small and stable — create and
 * read a Checkout Session, expire one, verify a webhook signature — so it is written
 * here against Stripe's documented wire format and tested in stripe.test.ts.
 */

export const STRIPE_API = "https://api.stripe.com/v1";
/** Pinned so a dashboard upgrade can't change the shapes parsed below. */
export const STRIPE_API_VERSION = "2024-06-20";

type FormValue = string | number | boolean | null | undefined | FormValue[] | { [key: string]: FormValue };

/**
 * Stripe's form encoding: nested objects and arrays become bracketed keys —
 * `line_items[0][price_data][unit_amount]=12900`. Null and undefined are left out.
 */
export function formEncode(params: Record<string, FormValue>): string {
  const out: string[] = [];
  const walk = (prefix: string, value: FormValue) => {
    if (value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((v, i) => walk(`${prefix}[${i}]`, v));
      return;
    }
    if (typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(`${prefix}[${k}]`, v);
      return;
    }
    out.push(`${encodeURIComponent(prefix)}=${encodeURIComponent(String(value))}`);
  };
  for (const [k, v] of Object.entries(params)) walk(k, v);
  return out.join("&");
}

export type StripeResult<T> = { ok: true; data: T } | { ok: false; status: number; message: string; code?: string };

export async function stripeRequest<T>(
  secretKey: string,
  method: "GET" | "POST",
  path: string,
  params?: Record<string, FormValue>,
  opts: { idempotencyKey?: string; fetchImpl?: typeof fetch } = {},
): Promise<StripeResult<T>> {
  const body = params ? formEncode(params) : "";
  const url = method === "GET" && body ? `${STRIPE_API}/${path}?${body}` : `${STRIPE_API}/${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${secretKey}`,
    "Stripe-Version": STRIPE_API_VERSION,
  };
  if (method === "POST") headers["Content-Type"] = "application/x-www-form-urlencoded";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  try {
    const res = await (opts.fetchImpl ?? fetch)(url, { method, headers, body: method === "POST" ? body : undefined });
    const json = (await res.json().catch(() => null)) as (T & { error?: { message?: string; code?: string } }) | null;
    if (!res.ok || !json) {
      return { ok: false, status: res.status, message: json?.error?.message ?? `Stripe ${res.status}`, code: json?.error?.code };
    }
    return { ok: true, data: json };
  } catch (e) {
    return { ok: false, status: 0, message: e instanceof Error ? e.message : "Stripe unreachable" };
  }
}

// ---------------------------------------------------------------- webhook signatures

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
}

/**
 * Stripe-Signature: `t=<unix seconds>,v1=<hex hmac>[,v1=…]`. The signed message is
 * `${t}.${raw body}` with the endpoint's signing secret. A signature older than
 * `toleranceSec` is refused even if it matches, so a captured request can't be replayed.
 */
export async function verifyStripeSignature(
  rawBody: string,
  header: string | null,
  secret: string,
  opts: { toleranceSec?: number; nowSec?: number } = {},
): Promise<boolean> {
  if (!header || !secret) return false;
  const parts = header.split(",").map((p) => p.trim().split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const signatures = parts.filter(([k]) => k === "v1").map(([, v]) => v ?? "");
  if (!t || !/^\d+$/.test(t) || signatures.length === 0) return false;
  const now = opts.nowSec ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - Number(t)) > (opts.toleranceSec ?? 300)) return false;
  const expected = await hmacSha256Hex(secret, `${t}.${rawBody}`);
  return signatures.some((s) => timingSafeEqual(s, expected));
}

// ---------------------------------------------------------------- checkout sessions

export type CheckoutLine = {
  product_name: string;
  colorway_name: string;
  size: string;
  unit_price_cents: number;
  quantity: number;
  image_url: string | null;
};

export type ShippingRate = { label: string; cents: number; minDays: number; maxDays: number };

/** Everything `POST /v1/checkout/sessions` needs for one pending order. */
export function checkoutSessionParams(input: {
  orderId: string;
  email: string | null;
  lines: CheckoutLine[];
  shipping: ShippingRate[];
  origin: string;
  expiresAtSec: number;
  allowedCountries?: string[];
}): Record<string, FormValue> {
  return {
    mode: "payment",
    client_reference_id: input.orderId,
    customer_email: input.email ?? undefined,
    metadata: { order_id: input.orderId },
    payment_intent_data: { metadata: { order_id: input.orderId } },
    line_items: input.lines.map((l) => ({
      quantity: l.quantity,
      price_data: {
        currency: "usd",
        unit_amount: l.unit_price_cents,
        product_data: {
          name: l.product_name,
          description: `${l.colorway_name} · ${l.size}`,
          // Stripe fetches these itself, so only a public https URL is worth sending.
          images: l.image_url && l.image_url.startsWith("https://") ? [l.image_url] : undefined,
        },
      },
    })),
    shipping_address_collection: { allowed_countries: input.allowedCountries ?? ["US", "CA"] },
    shipping_options: input.shipping.map((s) => ({
      shipping_rate_data: {
        type: "fixed_amount",
        display_name: s.label,
        fixed_amount: { amount: s.cents, currency: "usd" },
        delivery_estimate: {
          minimum: { unit: "business_day", value: s.minDays },
          maximum: { unit: "business_day", value: s.maxDays },
        },
      },
    })),
    // Stripe swaps in the real id; the braces must reach it unencoded in meaning.
    success_url: `${input.origin}/shop/orders/${input.orderId}?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.origin}/shop/cart?checkout=cancelled`,
    expires_at: input.expiresAtSec,
  };
}

export type StripeAddress = {
  line1?: string | null;
  line2?: string | null;
  city?: string | null;
  state?: string | null;
  postal_code?: string | null;
  country?: string | null;
};

/** The fields of a Checkout Session the shop reads (both old and new API shapes). */
export type StripeCheckoutSession = {
  id: string;
  url?: string | null;
  status?: "open" | "complete" | "expired" | null;
  payment_status?: "paid" | "unpaid" | "no_payment_required" | null;
  client_reference_id?: string | null;
  metadata?: Record<string, string> | null;
  expires_at?: number | null;
  amount_subtotal?: number | null;
  amount_total?: number | null;
  total_details?: { amount_shipping?: number | null; amount_tax?: number | null } | null;
  customer_details?: { email?: string | null } | null;
  customer_email?: string | null;
  payment_intent?: string | { id: string } | null;
  shipping_details?: { name?: string | null; address?: StripeAddress | null } | null;
  collected_information?: { shipping_details?: { name?: string | null; address?: StripeAddress | null } | null } | null;
  shipping_cost?: { shipping_rate?: string | { display_name?: string | null } | null } | null;
};

export type PaidSessionFacts = {
  orderId: string | null;
  sessionId: string;
  paid: boolean;
  paymentIntent: string | null;
  amountSubtotal: number | null;
  amountShipping: number | null;
  amountTax: number | null;
  amountTotal: number | null;
  email: string | null;
  shippingName: string | null;
  shippingAddress: StripeAddress | null;
  shippingMethod: string | null;
};

export function sessionFacts(s: StripeCheckoutSession): PaidSessionFacts {
  const shipping = s.collected_information?.shipping_details ?? s.shipping_details ?? null;
  const rate = s.shipping_cost?.shipping_rate;
  return {
    orderId: s.client_reference_id ?? s.metadata?.order_id ?? null,
    sessionId: s.id,
    paid: s.payment_status === "paid" || s.payment_status === "no_payment_required",
    paymentIntent: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
    amountSubtotal: s.amount_subtotal ?? null,
    amountShipping: s.total_details?.amount_shipping ?? null,
    amountTax: s.total_details?.amount_tax ?? null,
    amountTotal: s.amount_total ?? null,
    email: s.customer_details?.email ?? s.customer_email ?? null,
    shippingName: shipping?.name ?? null,
    shippingAddress: shipping?.address ?? null,
    shippingMethod: rate && typeof rate === "object" ? (rate.display_name ?? null) : null,
  };
}
