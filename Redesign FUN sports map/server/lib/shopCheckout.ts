/**
 * What the shop's /api routes share: request validation, the trusted return origin,
 * a thin PostgREST client for the service-role RPCs, and turning the database's
 * SHOP_* errors into answers the bag page can act on. Pure where it can be, so
 * shopCheckout.test.ts covers it without a network.
 */

import { sessionFacts, type PaidSessionFacts, type StripeCheckoutSession } from "./stripe";

export type CheckoutItem = { variant_id: string; quantity: number };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `{ items: [{ variantId, quantity }] }` from the bag → the RPC's shape, or why not. */
export function parseCheckoutBody(body: unknown): { ok: true; items: CheckoutItem[] } | { ok: false; message: string } {
  const raw = (body as { items?: unknown } | null)?.items;
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, message: "Your bag is empty." };
  if (raw.length > 30) return { ok: false, message: "That's more lines than one order can hold." };
  const merged = new Map<string, number>();
  for (const entry of raw) {
    const { variantId, quantity } = (entry ?? {}) as { variantId?: unknown; quantity?: unknown };
    if (typeof variantId !== "string" || !UUID.test(variantId)) return { ok: false, message: "Something in your bag isn't valid." };
    if (typeof quantity !== "number" || !Number.isInteger(quantity) || quantity < 1 || quantity > 10) {
      return { ok: false, message: "Quantities must be between 1 and 10." };
    }
    merged.set(variantId, Math.min(10, (merged.get(variantId) ?? 0) + quantity));
  }
  return { ok: true, items: [...merged].map(([variant_id, quantity]) => ({ variant_id, quantity })) };
}

/** `{ orderId, sessionId }` for the confirm route. */
export function parseConfirmBody(body: unknown): { ok: true; orderId: string; sessionId: string } | { ok: false } {
  const { orderId, sessionId } = (body ?? {}) as { orderId?: unknown; sessionId?: unknown };
  if (typeof orderId !== "string" || !UUID.test(orderId)) return { ok: false };
  if (typeof sessionId !== "string" || !/^cs_(test|live)_[A-Za-z0-9]{10,200}$/.test(sessionId)) return { ok: false };
  return { ok: true, orderId, sessionId };
}

/**
 * Where Stripe sends the shopper back. Never the raw request header alone: the
 * page that started checkout must be this app — production, one of this project's
 * Vercel previews, or local dev — or Stripe would redirect a paid shopper wherever a
 * forged Origin pointed.
 */
export function resolveReturnOrigin(
  requestOrigin: string | null,
  env: { publicOrigin?: string; vercelUrl?: string; vercelBranchUrl?: string; productionUrl?: string },
): string | null {
  const allowed = new Set<string>();
  const add = (v?: string) => {
    const s = v?.trim();
    if (!s) return;
    allowed.add((s.startsWith("http") ? s : `https://${s}`).replace(/\/+$/, ""));
  };
  add(env.publicOrigin);
  add(env.productionUrl);
  add(env.vercelUrl);
  add(env.vercelBranchUrl);

  if (requestOrigin) {
    const origin = requestOrigin.trim().replace(/\/+$/, "");
    if (allowed.has(origin)) return origin;
    try {
      const u = new URL(origin);
      const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
      if (local && (u.protocol === "http:" || u.protocol === "https:")) return origin;
      // This project's previews: fun-<hash>-<team>.vercel.app / fun-git-<branch>-<team>.vercel.app
      if (u.protocol === "https:" && /^fun-[a-z0-9-]+\.vercel\.app$/.test(u.hostname)) return origin;
    } catch {
      // Not a URL: fall through to the configured origin.
    }
  }
  const first = [...allowed][0];
  return first ?? null;
}

export type PostgrestError = { code?: string; message?: string; details?: string | null; hint?: string | null };
export type RpcResult<T> = { data: T | null; error: PostgrestError | null; status: number };

/** POST /rest/v1/rpc/<fn> with the given key (service role for the order functions). */
export async function callRpc<T>(
  supabaseUrl: string,
  key: string,
  fn: string,
  args: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<RpcResult<T>> {
  try {
    const res = await fetchImpl(`${supabaseUrl.replace(/\/+$/, "")}/rest/v1/rpc/${fn}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(args),
    });
    const text = await res.text();
    const json = text ? (JSON.parse(text) as unknown) : null;
    if (!res.ok) return { data: null, error: (json as PostgrestError) ?? { message: `HTTP ${res.status}` }, status: res.status };
    return { data: json as T, error: null, status: res.status };
  } catch (e) {
    return { data: null, error: { message: e instanceof Error ? e.message : "Database unreachable" }, status: 0 };
  }
}

/** The member behind a bearer token, checked by Supabase Auth itself. */
export async function userFromJwt(
  supabaseUrl: string,
  anonKey: string,
  jwt: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ id: string; email: string | null } | null> {
  try {
    const res = await fetchImpl(`${supabaseUrl.replace(/\/+$/, "")}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${jwt}` },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string; email?: string | null };
    return user?.id ? { id: user.id, email: user.email ?? null } : null;
  } catch {
    return null;
  }
}

export function bearerToken(request: Request): string | null {
  const h = request.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m ? m[1].trim() : null;
}

export type CheckoutFailure = {
  status: number;
  code: string;
  message: string;
  lines?: { variant_id: string; available: number; reason: string }[];
};

/** The database said no to an order: say why, in words the bag can show. */
export function checkoutFailure(error: PostgrestError | null): CheckoutFailure {
  const code = (error?.message ?? "").trim();
  switch (code) {
    case "SHOP_OUT_OF_STOCK": {
      let lines: CheckoutFailure["lines"];
      try {
        lines = error?.details ? (JSON.parse(error.details) as CheckoutFailure["lines"]) : undefined;
      } catch {
        lines = undefined;
      }
      return { status: 409, code, message: "Something in your bag just sold out.", lines };
    }
    case "SHOP_ADULTS_ONLY":
      return { status: 403, code, message: "Orders are for members 18 and over." };
    case "SHOP_ACCOUNT_SETUP":
      return { status: 403, code, message: "Finish setting up your account to check out." };
    case "SHOP_EMPTY_CART":
    case "SHOP_INVALID_ITEMS":
    case "SHOP_TOO_MANY_ITEMS":
      return { status: 400, code, message: "Your bag couldn't be read. Refresh and try again." };
    default:
      return { status: 500, code: "ORDER_FAILED", message: "Couldn't start checkout. Try again in a moment." };
  }
}

/** Arguments for `shop_mark_order_paid` from a paid Checkout Session. */
export function markPaidArgs(facts: PaidSessionFacts, orderId: string): Record<string, unknown> {
  return {
    p_order_id: orderId,
    p_session_id: facts.sessionId,
    p_payment_intent: facts.paymentIntent,
    p_amount_subtotal: facts.amountSubtotal,
    p_amount_shipping: facts.amountShipping,
    p_amount_tax: facts.amountTax,
    p_amount_total: facts.amountTotal,
    p_email: facts.email,
    p_shipping_name: facts.shippingName,
    p_shipping_address: facts.shippingAddress,
    p_shipping_method: facts.shippingMethod,
  };
}

/** Public URL of a product photo in the `shop` bucket, for Stripe's line items. */
export function publicImageUrl(supabaseUrl: string, path: string | null): string | null {
  if (!path || path.startsWith("art:")) return null; // illustrated art has no URL Stripe could fetch
  if (/^https:\/\//i.test(path)) return path;
  const clean = path.split("/").map(encodeURIComponent).join("/");
  return `${supabaseUrl.replace(/\/+$/, "")}/storage/v1/object/public/shop/${clean}`;
}

/**
 * Confirm a session against an order: the paid facts, or why not. Shared by the
 * webhook and the return-page confirm so both apply exactly the same rules.
 */
export function confirmableFacts(
  session: StripeCheckoutSession,
  orderId: string,
): { ok: true; facts: PaidSessionFacts } | { ok: false; reason: "mismatch" | "unpaid" } {
  const facts = sessionFacts(session);
  if (facts.orderId !== orderId) return { ok: false, reason: "mismatch" };
  if (!facts.paid) return { ok: false, reason: "unpaid" };
  return { ok: true, facts };
}

export function serverEnv() {
  const read = (k: string) => (process.env[k] ?? "").trim();
  return {
    supabaseUrl: read("SUPABASE_URL") || read("VITE_SUPABASE_URL"),
    serviceKey: read("SUPABASE_SERVICE_ROLE_KEY"),
    anonKey: read("SUPABASE_ANON_KEY") || read("VITE_SUPABASE_ANON_KEY"),
    stripeSecret: read("STRIPE_SECRET_KEY"),
    stripeWebhookSecret: read("STRIPE_WEBHOOK_SECRET"),
    publicOrigin: read("PUBLIC_ORIGIN") || read("VITE_PUBLIC_ORIGIN"),
    vercelUrl: read("VERCEL_URL"),
    vercelBranchUrl: read("VERCEL_BRANCH_URL"),
    productionUrl: read("VERCEL_PROJECT_PRODUCTION_URL"),
  };
}
