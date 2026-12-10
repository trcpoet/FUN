import { describe, expect, it, vi } from "vitest";
import {
  bearerToken,
  callRpc,
  checkoutFailure,
  confirmableFacts,
  markPaidArgs,
  parseCheckoutBody,
  parseConfirmBody,
  publicImageUrl,
  resolveReturnOrigin,
  userFromJwt,
} from "./shopCheckout";
import { sessionFacts } from "./stripe";

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

describe("parseCheckoutBody", () => {
  it("accepts a bag and folds repeated variants (capped at 10)", () => {
    expect(parseCheckoutBody({ items: [{ variantId: A, quantity: 2 }, { variantId: B, quantity: 1 }, { variantId: A, quantity: 9 }] })).toEqual({
      ok: true,
      items: [
        { variant_id: A, quantity: 10 },
        { variant_id: B, quantity: 1 },
      ],
    });
  });

  it("refuses anything else, without trusting a single field", () => {
    expect(parseCheckoutBody({}).ok).toBe(false);
    expect(parseCheckoutBody({ items: [] }).ok).toBe(false);
    expect(parseCheckoutBody({ items: [{ variantId: "x", quantity: 1 }] }).ok).toBe(false);
    expect(parseCheckoutBody({ items: [{ variantId: A, quantity: 0 }] }).ok).toBe(false);
    expect(parseCheckoutBody({ items: [{ variantId: A, quantity: 1.5 }] }).ok).toBe(false);
    expect(parseCheckoutBody({ items: [{ variantId: A, quantity: 11 }] }).ok).toBe(false);
    expect(parseCheckoutBody({ items: Array.from({ length: 31 }, () => ({ variantId: A, quantity: 1 })) }).ok).toBe(false);
    // A price in the body is simply ignored: the server prices every line.
    expect(parseCheckoutBody({ items: [{ variantId: A, quantity: 1, price: 1 }] })).toEqual({ ok: true, items: [{ variant_id: A, quantity: 1 }] });
  });
});

describe("parseConfirmBody", () => {
  it("wants an order uuid and a Stripe checkout session id", () => {
    expect(parseConfirmBody({ orderId: A, sessionId: "cs_test_a1B2c3D4e5F6g7" })).toEqual({ ok: true, orderId: A, sessionId: "cs_test_a1B2c3D4e5F6g7" });
    expect(parseConfirmBody({ orderId: A, sessionId: "pi_123" }).ok).toBe(false);
    expect(parseConfirmBody({ orderId: "nope", sessionId: "cs_test_a1B2c3D4e5F6g7" }).ok).toBe(false);
  });
});

describe("resolveReturnOrigin", () => {
  const env = { publicOrigin: "https://fun-trcpoet.vercel.app", vercelUrl: "fun-abc123-trcpoet.vercel.app" };

  it("returns the request's origin when it is this app", () => {
    expect(resolveReturnOrigin("https://fun-trcpoet.vercel.app", env)).toBe("https://fun-trcpoet.vercel.app");
    expect(resolveReturnOrigin("https://fun-git-feat-shop-trcpoet.vercel.app", env)).toBe("https://fun-git-feat-shop-trcpoet.vercel.app");
    expect(resolveReturnOrigin("http://localhost:5173", env)).toBe("http://localhost:5173");
  });

  it("never sends a paid shopper to someone else's origin", () => {
    expect(resolveReturnOrigin("https://evil.example", env)).toBe("https://fun-trcpoet.vercel.app");
    expect(resolveReturnOrigin("https://fun-trcpoet.vercel.app.evil.example", env)).toBe("https://fun-trcpoet.vercel.app");
    expect(resolveReturnOrigin("http://fun-abc.vercel.app", env)).toBe("https://fun-trcpoet.vercel.app");
    expect(resolveReturnOrigin("javascript:alert(1)", env)).toBe("https://fun-trcpoet.vercel.app");
    expect(resolveReturnOrigin(null, { vercelUrl: "fun-abc123-trcpoet.vercel.app" })).toBe("https://fun-abc123-trcpoet.vercel.app");
    expect(resolveReturnOrigin("https://evil.example", {})).toBeNull();
  });
});

describe("checkoutFailure", () => {
  it("passes the sold-out lines through so the bag can show them", () => {
    const f = checkoutFailure({ code: "P0001", message: "SHOP_OUT_OF_STOCK", details: JSON.stringify([{ variant_id: A, available: 1, reason: "stock" }]) });
    expect(f).toEqual({ status: 409, code: "SHOP_OUT_OF_STOCK", message: "Something in your bag just sold out.", lines: [{ variant_id: A, available: 1, reason: "stock" }] });
  });

  it("maps the age and setup rules, and hides anything unexpected", () => {
    expect(checkoutFailure({ message: "SHOP_ADULTS_ONLY" }).status).toBe(403);
    expect(checkoutFailure({ message: "SHOP_ACCOUNT_SETUP" }).code).toBe("SHOP_ACCOUNT_SETUP");
    expect(checkoutFailure({ message: "SHOP_INVALID_ITEMS" }).status).toBe(400);
    expect(checkoutFailure({ message: "relation \"x\" does not exist" })).toMatchObject({ status: 500, code: "ORDER_FAILED" });
    expect(checkoutFailure(null).code).toBe("ORDER_FAILED");
  });
});

describe("confirmableFacts / markPaidArgs", () => {
  const paid = { id: "cs_test_1", payment_status: "paid" as const, client_reference_id: A, amount_subtotal: 2000, amount_total: 2695, total_details: { amount_shipping: 695, amount_tax: 0 } };

  it("confirms only a paid session that belongs to this order", () => {
    expect(confirmableFacts(paid, A).ok).toBe(true);
    expect(confirmableFacts(paid, B)).toEqual({ ok: false, reason: "mismatch" });
    expect(confirmableFacts({ ...paid, payment_status: "unpaid" }, A)).toEqual({ ok: false, reason: "unpaid" });
  });

  it("builds the RPC arguments from Stripe's numbers", () => {
    expect(markPaidArgs(sessionFacts(paid), A)).toMatchObject({
      p_order_id: A,
      p_session_id: "cs_test_1",
      p_amount_subtotal: 2000,
      p_amount_shipping: 695,
      p_amount_total: 2695,
    });
  });
});

describe("helpers", () => {
  it("builds public image URLs for the shop bucket", () => {
    expect(publicImageUrl("https://p.supabase.co/", "products/courtline-1/mid.webp")).toBe(
      "https://p.supabase.co/storage/v1/object/public/shop/products/courtline-1/mid.webp",
    );
    expect(publicImageUrl("https://p.supabase.co", "https://cdn.test/x.webp")).toBe("https://cdn.test/x.webp");
    expect(publicImageUrl("https://p.supabase.co", null)).toBeNull();
    expect(publicImageUrl("https://p.supabase.co", "art:tee?p=121417&a=00d9e6&t=121417")).toBeNull();
  });

  it("reads a bearer token", () => {
    expect(bearerToken(new Request("https://x.test", { headers: { Authorization: "Bearer abc.def" } }))).toBe("abc.def");
    expect(bearerToken(new Request("https://x.test"))).toBeNull();
  });

  it("calls an RPC with the given key and reports PostgREST errors", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ order_id: A }), { status: 200 }));
    expect(await callRpc("https://p.supabase.co", "service", "shop_create_pending_order", { p_user_id: A }, ok)).toEqual({ data: { order_id: A }, error: null, status: 200 });
    const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://p.supabase.co/rest/v1/rpc/shop_create_pending_order");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer service");

    const voidRpc = vi.fn(async () => new Response("", { status: 204 }));
    expect((await callRpc("https://p.supabase.co", "k", "shop_release_order", {}, voidRpc)).error).toBeNull();

    const bad = vi.fn(async () => new Response(JSON.stringify({ code: "P0001", message: "SHOP_ADULTS_ONLY" }), { status: 400 }));
    expect((await callRpc("https://p.supabase.co", "k", "f", {}, bad)).error?.message).toBe("SHOP_ADULTS_ONLY");
  });

  it("asks Supabase Auth who a token belongs to", async () => {
    const ok = vi.fn(async () => new Response(JSON.stringify({ id: A, email: "a@test.dev" }), { status: 200 }));
    expect(await userFromJwt("https://p.supabase.co", "anon", "jwt", ok)).toEqual({ id: A, email: "a@test.dev" });
    const denied = vi.fn(async () => new Response("{}", { status: 401 }));
    expect(await userFromJwt("https://p.supabase.co", "anon", "jwt", denied)).toBeNull();
  });
});
