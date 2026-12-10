import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  checkoutSessionParams,
  formEncode,
  hmacSha256Hex,
  sessionFacts,
  stripeRequest,
  verifyStripeSignature,
} from "./stripe";

describe("formEncode", () => {
  it("writes nested objects and arrays the way Stripe reads them", () => {
    const body = formEncode({
      mode: "payment",
      line_items: [{ quantity: 2, price_data: { unit_amount: 12900, product_data: { name: "Courtline 1" } } }],
      skip: undefined,
      none: null,
    });
    expect(decodeURIComponent(body)).toBe(
      "mode=payment&line_items[0][quantity]=2&line_items[0][price_data][unit_amount]=12900&line_items[0][price_data][product_data][name]=Courtline 1",
    );
  });

  it("escapes values, including the session id placeholder's braces", () => {
    const body = formEncode({ success_url: "https://x.test/o?session_id={CHECKOUT_SESSION_ID}&a=b" });
    expect(body).toBe("success_url=https%3A%2F%2Fx.test%2Fo%3Fsession_id%3D%7BCHECKOUT_SESSION_ID%7D%26a%3Db");
    expect(new URLSearchParams(body).get("success_url")).toBe("https://x.test/o?session_id={CHECKOUT_SESSION_ID}&a=b");
  });
});

describe("verifyStripeSignature", () => {
  const secret = "whsec_test_secret";
  const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  const now = 1_800_000_000;
  const sign = (t: number, payload = body, key = secret) => createHmac("sha256", key).update(`${t}.${payload}`).digest("hex");

  it("matches Node's HMAC for the same input", async () => {
    expect(await hmacSha256Hex(secret, `${now}.${body}`)).toBe(sign(now));
  });

  it("accepts a fresh, correctly signed payload (any v1 may match)", async () => {
    const header = `t=${now},v1=${"0".repeat(64)},v1=${sign(now)}`;
    expect(await verifyStripeSignature(body, header, secret, { nowSec: now + 10 })).toBe(true);
  });

  it("refuses a tampered body, a wrong secret, a stale timestamp and junk headers", async () => {
    const header = `t=${now},v1=${sign(now)}`;
    expect(await verifyStripeSignature(body + " ", header, secret, { nowSec: now })).toBe(false);
    expect(await verifyStripeSignature(body, header, "whsec_other", { nowSec: now })).toBe(false);
    expect(await verifyStripeSignature(body, header, secret, { nowSec: now + 301 })).toBe(false);
    expect(await verifyStripeSignature(body, "garbage", secret, { nowSec: now })).toBe(false);
    expect(await verifyStripeSignature(body, null, secret, { nowSec: now })).toBe(false);
    expect(await verifyStripeSignature(body, `t=${now}`, secret, { nowSec: now })).toBe(false);
  });
});

describe("checkoutSessionParams", () => {
  const params = checkoutSessionParams({
    orderId: "11111111-1111-4111-8111-111111111111",
    email: "a@test.dev",
    lines: [
      { product_name: "Courtline 1", colorway_name: "Midnight / Cyan", size: "10", unit_price_cents: 12900, quantity: 1, image_url: "https://cdn.test/a.webp" },
      { product_name: "Crew Sock 3-Pack", colorway_name: "White", size: "L/XL", unit_price_cents: 1800, quantity: 2, image_url: "http://insecure.test/b.png" },
    ],
    shipping: [
      { label: "Standard", cents: 0, minDays: 3, maxDays: 5 },
      { label: "Express", cents: 1495, minDays: 1, maxDays: 2 },
    ],
    origin: "https://fun-trcpoet.vercel.app",
    expiresAtSec: 1_800_001_860,
  });

  it("ties the session to the order every way Stripe allows", () => {
    expect(params.client_reference_id).toBe("11111111-1111-4111-8111-111111111111");
    expect(params.metadata).toEqual({ order_id: "11111111-1111-4111-8111-111111111111" });
    expect(params.success_url).toBe(
      "https://fun-trcpoet.vercel.app/shop/orders/11111111-1111-4111-8111-111111111111?session_id={CHECKOUT_SESSION_ID}",
    );
    expect(params.cancel_url).toBe("https://fun-trcpoet.vercel.app/shop/cart?checkout=cancelled");
  });

  it("prices lines from the order and only sends https images", () => {
    const body = new URLSearchParams(formEncode(params));
    expect(body.get("line_items[0][price_data][unit_amount]")).toBe("12900");
    expect(body.get("line_items[0][price_data][product_data][description]")).toBe("Midnight / Cyan · 10");
    expect(body.get("line_items[0][price_data][product_data][images][0]")).toBe("https://cdn.test/a.webp");
    expect(body.get("line_items[1][quantity]")).toBe("2");
    expect(body.get("line_items[1][price_data][product_data][images][0]")).toBeNull();
    expect(body.get("shipping_options[1][shipping_rate_data][fixed_amount][amount]")).toBe("1495");
    expect(body.get("shipping_address_collection[allowed_countries][0]")).toBe("US");
  });
});

describe("sessionFacts", () => {
  it("reads both the old and the new shipping shapes", () => {
    const base = {
      id: "cs_test_123",
      payment_status: "paid" as const,
      client_reference_id: "order-1",
      amount_subtotal: 14700,
      amount_total: 14700,
      total_details: { amount_shipping: 0, amount_tax: 0 },
      customer_details: { email: "a@test.dev" },
      payment_intent: "pi_1",
      shipping_cost: { shipping_rate: { display_name: "Standard" } },
    };
    const old = sessionFacts({ ...base, shipping_details: { name: "A", address: { city: "Austin" } } });
    const basil = sessionFacts({ ...base, collected_information: { shipping_details: { name: "B", address: { city: "Dallas" } } } });
    expect(old).toMatchObject({ orderId: "order-1", paid: true, paymentIntent: "pi_1", shippingName: "A", shippingMethod: "Standard" });
    expect(basil.shippingAddress?.city).toBe("Dallas");
  });

  it("treats an unpaid session as not paid and falls back to metadata for the order", () => {
    const f = sessionFacts({ id: "cs_test_x", payment_status: "unpaid", metadata: { order_id: "order-2" }, payment_intent: { id: "pi_2" } });
    expect(f).toMatchObject({ orderId: "order-2", paid: false, paymentIntent: "pi_2", shippingMethod: null });
  });
});

describe("stripeRequest", () => {
  it("authenticates, pins the API version and sends an idempotency key", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ id: "cs_test_1", url: "https://checkout.stripe.test/x" }), { status: 200 }));
    const r = await stripeRequest<{ id: string }>("sk_test_abc", "POST", "checkout/sessions", { mode: "payment" }, { idempotencyKey: "k1", fetchImpl });
    expect(r).toEqual({ ok: true, data: { id: "cs_test_1", url: "https://checkout.stripe.test/x" } });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer sk_test_abc");
    expect(headers["Stripe-Version"]).toBe("2024-06-20");
    expect(headers["Idempotency-Key"]).toBe("k1");
    expect(init.body).toBe("mode=payment");
  });

  it("puts GET params in the query string and surfaces Stripe's error message", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: { message: "No such checkout.session", code: "resource_missing" } }), { status: 404 }));
    const r = await stripeRequest("sk_test_abc", "GET", "checkout/sessions/cs_x", { expand: ["shipping_cost.shipping_rate"] }, { fetchImpl });
    expect(r).toEqual({ ok: false, status: 404, message: "No such checkout.session", code: "resource_missing" });
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe(
      "https://api.stripe.com/v1/checkout/sessions/cs_x?expand%5B0%5D=shipping_cost.shipping_rate",
    );
  });
});
