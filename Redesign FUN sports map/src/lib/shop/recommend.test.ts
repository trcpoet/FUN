import { describe, expect, it } from "vitest";
import { completeTheLook } from "./recommend";
import type { ShopProductCard } from "./types";

function card(id: string, category_id: string, in_stock = true): ShopProductCard {
  return {
    id,
    slug: id,
    name: id,
    subtitle: null,
    brand_name: "FUN",
    category_id,
    gender: "unisex",
    sports: ["Basketball"],
    price_cents: 1000,
    sale_price_cents: null,
    effective_min_cents: 1000,
    in_stock,
    colorway_count: 1,
    image_path: null,
    image_alt: null,
    swatches: [],
    is_featured: false,
    created_at: "2026-12-01T00:00:00Z",
  };
}

const shoe = { id: "courtline-1", category: { id: "court-shoes" } };

describe("completeTheLook", () => {
  const results = [
    card("courtline-1", "court-shoes"),
    card("courtline-low", "court-shoes"),
    card("gameday-ball", "balls"),
    card("other-ball", "balls"),
    card("jersey", "jerseys"),
    card("socks", "socks", false),
    card("bottle", "bottles"),
  ];

  it("leaves out the product and its own kind of gear, one card per other kind", () => {
    expect(completeTheLook(results, shoe).map((c) => c.id)).toEqual(["gameday-ball", "jersey", "bottle"]);
  });

  it("skips sold-out gear and anything already shown elsewhere on the page", () => {
    expect(completeTheLook(results, shoe, ["jersey"]).map((c) => c.id)).toEqual(["gameday-ball", "bottle"]);
  });

  it("stops at the limit", () => {
    expect(completeTheLook(results, shoe, [], 1).map((c) => c.id)).toEqual(["gameday-ball"]);
  });
});
