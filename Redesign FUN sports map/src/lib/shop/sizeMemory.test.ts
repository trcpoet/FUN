import { beforeEach, describe, expect, it } from "vitest";
import { preselectSize, recallSize, rememberSize } from "./sizeMemory";

const v = (size: string, available: number) => ({ size, available });

describe("preselectSize", () => {
  it("picks the only size when there is one in stock", () => {
    expect(preselectSize([v("One Size", 3)], null)).toBe("One Size");
    expect(preselectSize([v("One Size", 0)], null)).toBeNull();
  });

  it("picks the remembered size only when this color has it in stock", () => {
    const sizes = [v("9", 2), v("10", 0), v("11", 5)];
    expect(preselectSize(sizes, "11")).toBe("11");
    expect(preselectSize(sizes, "10")).toBeNull();
    expect(preselectSize(sizes, "13")).toBeNull();
    expect(preselectSize(sizes, null)).toBeNull();
  });
});

describe("remembered sizes", () => {
  beforeEach(() => localStorage.clear());

  it("keeps one size per system", () => {
    rememberSize("shoes", "10");
    rememberSize("apparel", "M");
    rememberSize("shoes", "10.5");
    expect(recallSize("shoes")).toBe("10.5");
    expect(recallSize("apparel")).toBe("M");
    expect(recallSize("socks")).toBeNull();
    expect(recallSize(null)).toBeNull();
  });

  it("ignores storage that isn't what it wrote", () => {
    localStorage.setItem("fun_shop_sizes", "[1,2]");
    expect(recallSize("shoes")).toBeNull();
    localStorage.setItem("fun_shop_sizes", '{"shoes": 10, "apparel": "M"}');
    expect(recallSize("shoes")).toBeNull();
    expect(recallSize("apparel")).toBe("M");
    localStorage.setItem("fun_shop_sizes", "not json");
    expect(recallSize("apparel")).toBeNull();
  });
});
