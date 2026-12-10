import { describe, expect, it } from "vitest";
import { SPORTS_CATALOG } from "../../src/lib/sportsCatalog";
import { parseArtPath } from "../../src/lib/shop/art";
import {
  SHOP_BRANDS,
  SHOP_CATEGORIES,
  SHOP_PRODUCTS,
  artPathFor,
  imagePathFor,
  photoPromptFor,
  seedStock,
  skuFor,
  variantsFor,
} from "./shopCatalog";

// The same checks the shop_* tables enforce, so a bad catalog fails in CI instead of
// halfway through a seed against production.
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HEX = /^#[0-9a-fA-F]{6}$/;

describe("shop catalog", () => {
  it("has unique product slugs and SKU prefixes", () => {
    const slugs = SHOP_PRODUCTS.map((p) => p.slug);
    const prefixes = SHOP_PRODUCTS.map((p) => p.sku);
    expect(new Set(slugs).size).toBe(slugs.length);
    expect(new Set(prefixes).size).toBe(prefixes.length);
    for (const slug of slugs) expect(slug).toMatch(SLUG);
  });

  it("gives every variant a unique SKU", () => {
    const skus = SHOP_PRODUCTS.flatMap((p) => p.colorways.flatMap((c) => variantsFor(p, c).map((v) => v.sku)));
    expect(new Set(skus).size).toBe(skus.length);
  });

  it("points every product at a real category, brand and sport", () => {
    const categories = new Set(SHOP_CATEGORIES.map((c) => c.id));
    const brands = new Set(SHOP_BRANDS.map((b) => b.id));
    const sports = new Set(SPORTS_CATALOG.map((s) => s.id));
    for (const p of SHOP_PRODUCTS) {
      expect(categories.has(p.category), `${p.slug}: category ${p.category}`).toBe(true);
      expect(brands.has(p.brand), `${p.slug}: brand ${p.brand}`).toBe(true);
      expect(p.sports.length, `${p.slug}: needs a sport`).toBeGreaterThan(0);
      for (const s of p.sports) expect(sports.has(s), `${p.slug}: sport ${s}`).toBe(true);
    }
  });

  it("files products under leaf categories whose parents exist", () => {
    const byId = new Map(SHOP_CATEGORIES.map((c) => [c.id, c]));
    for (const c of SHOP_CATEGORIES) {
      expect(c.id).toMatch(SLUG);
      if (c.parent) expect(byId.has(c.parent), `${c.id}: parent ${c.parent}`).toBe(true);
    }
    for (const p of SHOP_PRODUCTS) expect(byId.get(p.category)?.parent, `${p.slug}`).toBeTruthy();
  });

  it("keeps colorways distinct and swatches valid", () => {
    for (const p of SHOP_PRODUCTS) {
      expect(p.colorways.length, p.slug).toBeGreaterThan(0);
      expect(new Set(p.colorways.map((c) => c.key)).size).toBe(p.colorways.length);
      expect(new Set(p.colorways.map((c) => c.name)).size).toBe(p.colorways.length);
      for (const c of p.colorways) {
        expect(c.hex, `${p.slug}/${c.key}`).toMatch(HEX);
        expect(c.key).toMatch(/^[A-Z0-9]{2,4}$/);
      }
    }
  });

  it("prices every variant above zero with any sale strictly below list", () => {
    for (const p of SHOP_PRODUCTS) {
      if (p.sizePriceCents) {
        expect(Object.keys(p.sizePriceCents).sort()).toEqual(p.sizes.map((s) => s.size).sort());
      }
      for (const c of p.colorways) {
        for (const v of variantsFor(p, c)) {
          expect(v.priceCents, v.sku).toBeGreaterThan(0);
          expect(Number.isInteger(v.priceCents)).toBe(true);
          if (v.salePriceCents != null) {
            expect(v.salePriceCents, v.sku).toBeGreaterThan(0);
            expect(v.salePriceCents, v.sku).toBeLessThan(v.priceCents);
          }
        }
      }
    }
  });

  it("scales a colorway's sale across size-priced variants", () => {
    const kettlebell = SHOP_PRODUCTS.find((p) => p.slug === "cast-iron-kettlebell")!;
    const variants = variantsFor(kettlebell, kettlebell.colorways[0]);
    expect(variants.map((v) => v.priceCents)).toEqual([3500, 4500, 5500, 6500, 7500]);

    const sale = { ...kettlebell.colorways[0], saleCents: 2800 }; // 20% off the base price
    expect(variantsFor(kettlebell, sale).map((v) => v.salePriceCents)).toEqual([2800, 3600, 4400, 5200, 6000]);
  });

  it("orders sizes the way a shopper reads them", () => {
    for (const p of SHOP_PRODUCTS) {
      const sorts = p.sizes.map((s) => s.sort);
      expect(new Set(sorts).size, p.slug).toBe(sorts.length);
      expect([...sorts].sort((a, b) => a - b), p.slug).toEqual(sorts);
      for (const s of sorts) expect(s).toBeLessThanOrEqual(32767); // smallint
    }
  });

  it("generates the same stock every run, with some sizes sold out", () => {
    const all = SHOP_PRODUCTS.flatMap((p) => p.colorways.flatMap((c) => variantsFor(p, c)));
    for (const v of all) {
      expect(v.stock).toBe(seedStock(v.sku));
      expect(v.stock).toBeGreaterThanOrEqual(0);
      expect(v.stock).toBeLessThan(30);
    }
    const soldOut = all.filter((v) => v.stock === 0).length;
    expect(soldOut).toBeGreaterThan(0);
    expect(soldOut).toBeLessThan(all.length * 0.25);
  });

  it("builds stable SKUs, image paths and photo prompts", () => {
    const shoe = SHOP_PRODUCTS.find((p) => p.slug === "courtline-1")!;
    expect(skuFor(shoe, shoe.colorways[0], { size: "9.5", sort: 1095 })).toBe("CL1-MID-95");
    expect(imagePathFor(shoe, shoe.colorways[0])).toBe("products/courtline-1/mid.webp");
    const prompt = photoPromptFor(shoe, shoe.colorways[0]);
    expect(prompt).toContain("basketball sneaker");
    expect(prompt).toContain("no real-world brand logos");
  });

  it("gives every colorway a drawable illustration in its own colors", () => {
    for (const p of SHOP_PRODUCTS) {
      for (const c of p.colorways) {
        const spec = parseArtPath(artPathFor(p, c));
        expect(spec, `${p.slug}/${c.key}`).not.toBeNull();
        expect(spec?.kind).toBe(p.art);
        expect(spec?.p).toBe(c.colors[0].toLowerCase());
      }
    }
  });

  it("has a featured product in at least three departments", () => {
    const parentOf = new Map(SHOP_CATEGORIES.map((c) => [c.id, c.parent ?? c.id]));
    const departments = new Set(SHOP_PRODUCTS.filter((p) => p.featured).map((p) => parentOf.get(p.category)));
    expect(departments.size).toBeGreaterThanOrEqual(3);
  });
});
