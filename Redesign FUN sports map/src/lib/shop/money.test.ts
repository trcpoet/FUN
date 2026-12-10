import { describe, expect, it } from "vitest";
import { dollarsToCents, effectivePrice, formatPrice, percentOff } from "./money";
import { amountToFreeShipping, shippingOptions } from "./shipping";

describe("formatPrice", () => {
  it("drops the cents on whole dollars, keeps them otherwise", () => {
    expect(formatPrice(12900)).toBe("$129");
    expect(formatPrice(600)).toBe("$6");
    expect(formatPrice(2850)).toBe("$28.50");
    expect(formatPrice(695)).toBe("$6.95");
  });

  it("formats thousands and zero", () => {
    expect(formatPrice(123456)).toBe("$1,234.56");
    expect(formatPrice(0)).toBe("$0");
  });

  it("returns nothing for a value that is not a number", () => {
    expect(formatPrice(Number.NaN)).toBe("");
  });
});

describe("effectivePrice / percentOff", () => {
  it("uses a sale price only when it is a real discount", () => {
    expect(effectivePrice(12900, 9900)).toBe(9900);
    expect(effectivePrice(12900, null)).toBe(12900);
    expect(effectivePrice(12900, 12900)).toBe(12900);
    expect(effectivePrice(12900, 0)).toBe(12900);
  });

  it("rounds the discount to a whole percent", () => {
    expect(percentOff(12900, 9900)).toBe(23);
    expect(percentOff(4000, 2800)).toBe(30);
    expect(percentOff(4000, null)).toBeNull();
    expect(percentOff(4000, 4000)).toBeNull();
  });
});

describe("dollarsToCents", () => {
  it("accepts numbers and numeric strings", () => {
    expect(dollarsToCents("25")).toBe(2500);
    expect(dollarsToCents(19.99)).toBe(1999);
  });

  it("rejects anything unusable", () => {
    expect(dollarsToCents("")).toBeNull();
    expect(dollarsToCents("abc")).toBeNull();
    expect(dollarsToCents(-5)).toBeNull();
    expect(dollarsToCents(null)).toBeNull();
  });
});

describe("shipping", () => {
  it("makes standard free from $75 and keeps express paid", () => {
    expect(shippingOptions(7499).map((o) => o.cents)).toEqual([695, 1495]);
    expect(shippingOptions(7500).map((o) => o.cents)).toEqual([0, 1495]);
  });

  it("says how far a cart is from free shipping", () => {
    expect(amountToFreeShipping(5000)).toBe(2500);
    expect(amountToFreeShipping(9000)).toBe(0);
  });
});
