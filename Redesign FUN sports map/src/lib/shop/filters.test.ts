import { describe, expect, it } from "vitest";
import {
  EMPTY_FILTERS,
  activeFilterCount,
  clearFilters,
  parseShopFilters,
  shopBrowsePath,
  shopFiltersToParams,
  toSearchArgs,
  toggleFilterValue,
  withCategory,
} from "./filters";

const parse = (qs: string) => parseShopFilters(new URLSearchParams(qs));

describe("parseShopFilters", () => {
  it("reads every filter from the query string", () => {
    const f = parse("q=court&category=footwear&sport=Basketball&gender=men,women&color=red&size=10,9.5&price=100-150&sale=1&instock=1&sort=price_asc");
    expect(f).toEqual({
      q: "court",
      category: "footwear",
      sport: "Basketball",
      genders: ["men", "women"],
      colors: ["red"],
      sizes: ["10", "9.5"],
      price: "100-150",
      onSale: true,
      inStock: true,
      sort: "price_asc",
    });
  });

  it("accepts repeated keys as well as comma lists", () => {
    expect(parse("color=red&color=blue").colors).toEqual(["blue", "red"]);
  });

  it("drops values that are not real options instead of passing them on", () => {
    const f = parse("category=Foot%20Wear&gender=robots&color=plaid&price=1-2&sort=random&sport=%3Cscript%3E");
    expect(f.category).toBeNull();
    expect(f.genders).toEqual([]);
    expect(f.colors).toEqual([]);
    expect(f.price).toBeNull();
    expect(f.sort).toBe("featured");
    expect(f.sport).toBeNull();
  });

  it("keeps multi-word sport ids and real size labels", () => {
    expect(parse("sport=Beach%20Volleyball").sport).toBe("Beach Volleyball");
    expect(parse("size=4%203%2F8,S%20(M%206%E2%80%937),24%20oz").sizes).toEqual(["24 oz", "4 3/8", "S (M 6–7)"]);
  });

  it("defaults the sort to best match while searching", () => {
    expect(parse("q=ball").sort).toBe("relevance");
    expect(parse("").sort).toBe("featured");
  });

  it("caps an overlong search term", () => {
    expect(parse(`q=${"a".repeat(200)}`).q).toHaveLength(80);
  });
});

describe("shopFiltersToParams", () => {
  it("round-trips through the URL without losing or reordering anything", () => {
    const f = parse("size=M&sort=newest&color=cyan,black&sale=1&gender=women&price=50-100&instock=1&category=apparel");
    const canonical = shopFiltersToParams(f).toString();
    expect(parse(canonical)).toEqual(f);
    expect(shopFiltersToParams(parse(canonical)).toString()).toBe(canonical);
    expect(canonical).toBe("category=apparel&gender=women&color=black%2Ccyan&size=M&price=50-100&sale=1&instock=1&sort=newest");
  });

  it("writes the same URL however the filters were chosen", () => {
    const a = shopFiltersToParams({ ...EMPTY_FILTERS, colors: ["red", "black"] }).toString();
    const b = shopFiltersToParams({ ...EMPTY_FILTERS, colors: ["black", "red"] }).toString();
    expect(a).toBe(b);
  });

  it("omits defaults, including the implied sort", () => {
    expect(shopFiltersToParams(EMPTY_FILTERS).toString()).toBe("");
    expect(shopFiltersToParams({ ...EMPTY_FILTERS, q: "ball", sort: "relevance" }).toString()).toBe("q=ball");
    expect(shopFiltersToParams({ ...EMPTY_FILTERS, q: "ball", sort: "featured" }).toString()).toBe("q=ball&sort=featured");
  });

  it("builds browse links", () => {
    expect(shopBrowsePath()).toBe("/shop/browse");
    expect(shopBrowsePath({ sport: "Pickleball" })).toBe("/shop/browse?sport=Pickleball");
  });
});

describe("editing filters", () => {
  it("toggles a value in and out of a list", () => {
    const on = toggleFilterValue(EMPTY_FILTERS, "sizes", "M");
    expect(on.sizes).toEqual(["M"]);
    expect(toggleFilterValue(on, "sizes", "M").sizes).toEqual([]);
  });

  it("counts what narrows the grid, not the search or sort", () => {
    expect(activeFilterCount({ ...EMPTY_FILTERS, q: "x", sort: "newest" })).toBe(0);
    expect(activeFilterCount({ ...EMPTY_FILTERS, colors: ["red", "blue"], onSale: true, category: "apparel" })).toBe(4);
  });

  it("clears filters but keeps the search and sort", () => {
    const f = { ...EMPTY_FILTERS, q: "ball", sort: "newest" as const, colors: ["red" as const], onSale: true };
    expect(clearFilters(f)).toEqual({ ...EMPTY_FILTERS, q: "ball", sort: "newest" });
  });

  it("drops sizes when the category changes", () => {
    const f = { ...EMPTY_FILTERS, category: "apparel", sizes: ["M"] };
    expect(withCategory(f, "footwear").sizes).toEqual([]);
    expect(withCategory(f, "apparel").sizes).toEqual(["M"]);
  });
});

describe("toSearchArgs", () => {
  it("turns a price band into half-open cents", () => {
    const args = toSearchArgs({ ...EMPTY_FILTERS, price: "25-50" }, 0);
    expect(args.p_price_min).toBe(2500);
    expect(args.p_price_max).toBe(4999);
    expect(toSearchArgs({ ...EMPTY_FILTERS, price: "150-" }, 0).p_price_max).toBeNull();
  });

  it("sends nulls for empty filters and pages by offset", () => {
    const args = toSearchArgs(EMPTY_FILTERS, 2, 24);
    expect(args).toMatchObject({ p_q: null, p_colors: null, p_sizes: null, p_genders: null, p_offset: 48, p_limit: 24 });
  });
});
