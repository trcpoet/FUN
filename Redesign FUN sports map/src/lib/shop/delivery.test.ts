import { describe, expect, it } from "vitest";
import { addBusinessDays, deliveryWindow, formatDeliveryWindow, isBusinessDay, shipDate } from "./delivery";

// Local-time dates: December 2026. The 10th is a Thursday.
const at = (day: number, hour = 9) => new Date(2026, 11, day, hour, 0, 0);
const ymd = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}`;

describe("business days", () => {
  it("knows the weekend", () => {
    expect(isBusinessDay(at(10))).toBe(true); // Thu
    expect(isBusinessDay(at(12))).toBe(false); // Sat
    expect(isBusinessDay(at(13))).toBe(false); // Sun
  });

  it("skips weekends when counting", () => {
    expect(ymd(addBusinessDays(at(10), 1))).toBe("12/11"); // Thu → Fri
    expect(ymd(addBusinessDays(at(11), 1))).toBe("12/14"); // Fri → Mon
    expect(ymd(addBusinessDays(at(10), 5))).toBe("12/17"); // Thu → next Thu
  });

  it("moves a weekend start to Monday before counting", () => {
    expect(ymd(addBusinessDays(at(12), 0))).toBe("12/14");
    expect(ymd(addBusinessDays(at(13), 1))).toBe("12/15");
  });
});

describe("shipDate", () => {
  it("ships today before the cutoff, the next business day after it", () => {
    expect(ymd(shipDate(at(10, 9)))).toBe("12/10");
    expect(ymd(shipDate(at(10, 14)))).toBe("12/11");
    expect(ymd(shipDate(at(11, 16)))).toBe("12/14"); // Friday evening → Monday
  });

  it("ships Monday for a weekend order", () => {
    expect(ymd(shipDate(at(12, 9)))).toBe("12/14");
    expect(ymd(shipDate(at(13, 23)))).toBe("12/14");
  });
});

describe("deliveryWindow", () => {
  it("counts the shipping option's business days from the ship date", () => {
    const standard = deliveryWindow(at(10, 9), 3, 5);
    expect([ymd(standard.first), ymd(standard.last)]).toEqual(["12/15", "12/17"]);
    const express = deliveryWindow(at(10, 9), 1, 2);
    expect([ymd(express.first), ymd(express.last)]).toEqual(["12/11", "12/14"]);
  });

  it("crosses the month and year", () => {
    const w = deliveryWindow(at(30, 15), 3, 5); // Wed Dec 30 after cutoff → ships Thu 31
    expect(w.first.getFullYear()).toBe(2027);
    expect([ymd(w.first), ymd(w.last)]).toEqual(["1/5", "1/7"]);
  });

  it("formats a range, or one date when the window is a day", () => {
    const w = deliveryWindow(at(10, 9), 3, 5);
    expect(formatDeliveryWindow(w, "en-US")).toBe("Tue, Dec 15 – Thu, Dec 17");
    expect(formatDeliveryWindow({ first: w.first, last: w.first }, "en-US")).toBe("Tue, Dec 15");
  });
});
