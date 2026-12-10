import { describe, expect, it } from "vitest";
import { sizeGuideFor, sizeSystemFor } from "./sizeGuides";

const SHOES = ["7", "7.5", "8", "8.5", "9", "9.5", "10", "10.5", "11", "11.5", "12", "13"];
const APPAREL = ["XS", "S", "M", "L", "XL", "XXL"];

describe("sizeSystemFor", () => {
  const p = (sizes: string[], sports: string[] = [], gender: "men" | "women" | "unisex" = "unisex") => ({ sizes, sports, gender });

  it("reads the system from the sizes alone", () => {
    expect(sizeSystemFor(p(SHOES))).toBe("shoes");
    expect(sizeSystemFor(p(["S (M 6–7)", "M (M 8–9)", "L (M 10–11)", "XL (M 12–13)"]))).toBe("slides");
    expect(sizeSystemFor(p(APPAREL))).toBe("apparel");
    expect(sizeSystemFor(p(["S/M", "L/XL"]))).toBe("socks");
    expect(sizeSystemFor(p(["4 1/8", "4 1/4", "4 3/8"]))).toBe("grip");
    expect(sizeSystemFor(p(["8 kg", "12 kg", "24 kg"]))).toBe("kettlebell");
    expect(sizeSystemFor(p(["24 oz", "32 oz"]))).toBe("bottle");
  });

  it("cuts clothing by gender: a women's product gets the women's chart", () => {
    expect(sizeSystemFor(p(APPAREL, [], "women"))).toBe("apparel-women");
    expect(sizeSystemFor(p(APPAREL, [], "men"))).toBe("apparel");
  });

  it("sizes balls by sport, and gives up on a ball it can't place", () => {
    expect(sizeSystemFor(p(["Size 5", "Size 6", "Size 7"], ["Basketball"]))).toBe("basketball");
    expect(sizeSystemFor(p(["Size 3", "Size 4", "Size 5"], ["Soccer", "Futsal"]))).toBe("soccer-ball");
    expect(sizeSystemFor(p(["Size 4"], ["Handball"]))).toBeNull();
  });

  it("has no guide for one-size gear or for a mix of systems", () => {
    expect(sizeSystemFor(p(["One Size"]))).toBeNull();
    expect(sizeSystemFor(p([]))).toBeNull();
    expect(sizeSystemFor(p(["M", "10"]))).toBeNull();
  });
});

describe("sizeGuideFor", () => {
  it("lists exactly the sizes sold, in the size buttons' order", () => {
    const guide = sizeGuideFor({ sizes: ["Size 5", "Size 6", "Size 7"], sports: ["Basketball"], gender: "unisex" });
    expect(guide?.tables).toHaveLength(1);
    expect(guide?.tables[0].rows.map((r) => r.size)).toEqual(["Size 5", "Size 6", "Size 7"]);
    expect(guide?.remember).toBe(false);
  });

  it("converts shoe sizes on one row per size", () => {
    const guide = sizeGuideFor({ sizes: SHOES, sports: [], gender: "unisex" })!;
    expect(guide.tables[0].columns).toEqual(["US M", "US W", "UK", "EU", "Foot (cm)"]);
    expect(guide.tables[0].rows).toHaveLength(SHOES.length);
    expect(guide.tables[0].rows.find((r) => r.size === "10")?.cells).toEqual(["10", "11.5", "9", "44", "28"]);
    expect(guide.remember).toBe(true);
  });

  it("offers clothing in inches and centimeters, the same rows in both", () => {
    const guide = sizeGuideFor({ sizes: ["S", "M", "L"], sports: [], gender: "unisex" })!;
    expect(guide.tables.map((t) => t.unit)).toEqual(["in", "cm"]);
    const [inches, cms] = guide.tables;
    expect(inches.rows.map((r) => r.size)).toEqual(["S", "M", "L"]);
    expect(cms.rows.map((r) => r.size)).toEqual(["S", "M", "L"]);
    expect(inches.rows[1].cells).toEqual(["M", "38–40", "32–34", "38–40"]);
    expect(cms.rows[1].cells).toEqual(["M", "97–102", "81–86", "97–102"]);
  });

  it("uses bust for the women's chart", () => {
    const guide = sizeGuideFor({ sizes: APPAREL, sports: [], gender: "women" })!;
    expect(guide.tables[0].columns[1]).toBe("Bust");
    expect(guide.title).toMatch(/women/i);
  });

  it("converts weights and volumes from the sizes themselves", () => {
    const bell = sizeGuideFor({ sizes: ["8 kg", "16 kg"], sports: [], gender: "unisex" })!;
    expect(bell.tables[0].rows.map((r) => r.cells[1])).toEqual(["18 lb", "35 lb"]);
    const bottle = sizeGuideFor({ sizes: ["24 oz", "32 oz"], sports: [], gender: "unisex" })!;
    expect(bottle.tables[0].rows.map((r) => r.cells[1])).toEqual(["710 ml", "946 ml"]);
  });

  it("names every column of every table", () => {
    const products = [
      { sizes: SHOES, sports: [] },
      { sizes: ["S (M 6–7)", "M (M 8–9)"], sports: [] },
      { sizes: APPAREL, sports: [] },
      { sizes: ["S/M", "L/XL"], sports: [] },
      { sizes: ["Size 5", "Size 7"], sports: ["Basketball"] },
      { sizes: ["Size 3", "Size 5"], sports: ["Soccer"] },
      { sizes: ["4 1/8", "4 3/8"], sports: [] },
      { sizes: ["8 kg"], sports: [] },
      { sizes: ["24 oz"], sports: [] },
    ];
    for (const p of products) {
      const guide = sizeGuideFor({ ...p, gender: "unisex" });
      expect(guide, p.sizes.join(",")).not.toBeNull();
      for (const t of guide!.tables) {
        expect(t.columns.every((c) => c.trim().length > 0)).toBe(true);
        expect(t.rows.length).toBeGreaterThan(0);
        for (const r of t.rows) expect(r.cells).toHaveLength(t.columns.length);
      }
    }
  });
});
