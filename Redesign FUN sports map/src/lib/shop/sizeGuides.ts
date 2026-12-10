/**
 * Size guides, one per size system the catalog sells in, and how to tell which
 * system a product uses from its sizes alone (so a new product needs no wiring).
 *
 * Baymard: most apparel and footwear sites fail shoppers on sizing information,
 * and an unsure size is the most common reason to leave a product page. Each guide
 * says how to measure and what each of OUR sizes equals elsewhere.
 */

import type { ShopGender } from "./types";

export type SizeSystemId =
  | "shoes"
  | "slides"
  | "apparel"
  | "apparel-women"
  | "socks"
  | "basketball"
  | "soccer-ball"
  | "grip"
  | "kettlebell"
  | "bottle";

export type GuideRow = {
  /** The size as the product's size buttons spell it, so the guide can mark the chosen one. */
  size: string;
  cells: string[];
};

export type GuideTable = {
  /** Set when the guide offers the same table in inches and centimeters. */
  unit: "in" | "cm" | null;
  columns: string[];
  rows: GuideRow[];
};

export type SizeGuide = {
  system: SizeSystemId;
  title: string;
  /** How to measure, or how to choose. */
  measure: string;
  tables: GuideTable[];
  notes: string[];
  /** Whether a size picked here is worth preselecting on the next product in the same system. */
  remember: boolean;
};

// ---------------------------------------------------------------- detection

const SHOE = /^\d{1,2}(\.5)?$/;
const LETTER = /^(XXS|XS|S|M|L|XL|XXL|XXXL)$/;
const SLIDE = /^(XS|S|M|L|XL|XXL) \(M \d{1,2}–\d{1,2}\)$/;
const SOCK = /^(XS\/S|S\/M|M\/L|L\/XL|XL\/XXL)$/;
const BALL = /^Size \d$/;
const GRIP = /^4 [1-5]\/8$|^4 1\/4$|^4 1\/2$/;
const KG = /^\d{1,2} kg$/;
const OZ = /^\d{1,2} oz$/;

/**
 * Which guide fits a product, read from the sizes it is sold in (plus its sport for
 * balls, and gender for clothing cut). Null for one-size gear.
 */
export function sizeSystemFor(p: { sizes: string[]; sports: string[]; gender: ShopGender }): SizeSystemId | null {
  const sizes = p.sizes.filter((s) => s !== "One Size");
  if (sizes.length === 0) return null;
  const all = (re: RegExp) => sizes.every((s) => re.test(s));
  if (all(SHOE)) return "shoes";
  if (all(SLIDE)) return "slides";
  if (all(LETTER)) return p.gender === "women" ? "apparel-women" : "apparel";
  if (all(SOCK)) return "socks";
  if (all(GRIP)) return "grip";
  if (all(KG)) return "kettlebell";
  if (all(OZ)) return "bottle";
  if (all(BALL)) {
    if (p.sports.includes("Basketball")) return "basketball";
    if (p.sports.includes("Soccer")) return "soccer-ball";
  }
  return null;
}

// ---------------------------------------------------------------- tables

const cm = (inches: number) => Math.round(inches * 2.54);
const range = ([a, b]: [number, number], f: (n: number) => number | string = (n) => n) => `${f(a)}–${f(b)}`;

/** US men's → US women's, UK, EU, foot length (cm). Our shoes are sized in US men's. */
const SHOE_CHART: [string, string, string, string, string][] = [
  ["7", "8.5", "6", "40", "25"],
  ["7.5", "9", "6.5", "40.5", "25.5"],
  ["8", "9.5", "7", "41", "26"],
  ["8.5", "10", "7.5", "42", "26.5"],
  ["9", "10.5", "8", "42.5", "27"],
  ["9.5", "11", "8.5", "43", "27.5"],
  ["10", "11.5", "9", "44", "28"],
  ["10.5", "12", "9.5", "44.5", "28.5"],
  ["11", "12.5", "10", "45", "29"],
  ["11.5", "13", "10.5", "45.5", "29.5"],
  ["12", "13.5", "11", "46", "30"],
  ["12.5", "14", "11.5", "47", "30.5"],
  ["13", "14.5", "12", "47.5", "31"],
  ["14", "15.5", "13", "48.5", "32"],
];

const SLIDE_CHART: [string, string, string, string][] = [
  ["XS (M 4–5)", "4–5", "5.5–6.5", "36–37.5"],
  ["S (M 6–7)", "6–7", "7.5–8.5", "38.5–40"],
  ["M (M 8–9)", "8–9", "9.5–10.5", "41–42.5"],
  ["L (M 10–11)", "10–11", "11.5–12.5", "44–45"],
  ["XL (M 12–13)", "12–13", "13.5–14.5", "46–47.5"],
  ["XXL (M 14–15)", "14–15", "15.5–16.5", "48.5–49.5"],
];

type Body = [number, number];
/** Unisex / men's cut: chest, waist, hip (inches). */
const APPAREL_CHART: [string, Body, Body, Body][] = [
  ["XS", [32, 34], [26, 28], [32, 34]],
  ["S", [35, 37], [29, 31], [35, 37]],
  ["M", [38, 40], [32, 34], [38, 40]],
  ["L", [41, 44], [35, 37], [41, 43]],
  ["XL", [45, 48], [38, 41], [44, 46]],
  ["XXL", [49, 52], [42, 45], [47, 49]],
];
/** Women's cut: bust, waist, hip (inches). */
const WOMEN_CHART: [string, Body, Body, Body][] = [
  ["XS", [31, 32], [24, 25], [34, 35]],
  ["S", [33, 34], [26, 27], [36, 37]],
  ["M", [35, 36], [28, 29], [38, 39]],
  ["L", [37, 39], [30, 32], [40, 42]],
  ["XL", [40, 42], [33, 35], [43, 45]],
  ["XXL", [43, 45], [36, 38], [46, 48]],
];

const SOCK_CHART: [string, string, string, string][] = [
  ["XS/S", "3–5", "4–6", "34–37"],
  ["S/M", "5–9.5", "6–11", "37.5–43"],
  ["M/L", "8–11", "9.5–12.5", "41–45"],
  ["L/XL", "10–13", "11.5–14.5", "44–47.5"],
  ["XL/XXL", "13–15", "14.5–16.5", "47.5–49.5"],
];

const BASKETBALL_CHART: [string, string, string, string][] = [
  ["Size 7", "29.5 in", "75 cm", "Men's play, ages 15+"],
  ["Size 6", "28.5 in", "72 cm", "Women's play, ages 12–14"],
  ["Size 5", "27.5 in", "70 cm", "Ages 9–11"],
  ["Size 4", "25.5 in", "65 cm", "Ages 5–8"],
  ["Size 3", "22 in", "56 cm", "Ages 4–6, mini hoops"],
];

const SOCCER_CHART: [string, string, string, string][] = [
  ["Size 5", "27–28 in", "68–70 cm", "Ages 12+ and adults"],
  ["Size 4", "25–26 in", "63.5–66 cm", "Ages 8–12"],
  ["Size 3", "23–24 in", "58–61 cm", "Under 8"],
];

const GRIP_CHART: [string, string, string, string][] = [
  ["4 1/8", "4 1/8 in", "105 mm", "L1"],
  ["4 1/4", "4 1/4 in", "108 mm", "L2"],
  ["4 3/8", "4 3/8 in", "111 mm", "L3"],
  ["4 1/2", "4 1/2 in", "114 mm", "L4"],
];

/** Keep only the rows the product sells, in the product's own size order. */
function forSizes<T extends { size: string }>(rows: T[], sizes: string[]): T[] {
  const order = new Map(sizes.map((s, i) => [s, i]));
  const kept = rows.filter((r) => order.has(r.size));
  return kept.sort((a, b) => (order.get(a.size) ?? 0) - (order.get(b.size) ?? 0));
}

function bodyTables(chart: [string, Body, Body, Body][], first: string, sizes: string[]): GuideTable[] {
  const columns = ["Size", first, "Waist", "Hip"];
  const rows = (f: (n: number) => number) =>
    forSizes(
      chart.map(([size, a, b, c]) => ({ size, cells: [size, range(a, f), range(b, f), range(c, f)] })),
      sizes,
    );
  return [
    { unit: "in", columns, rows: rows((n) => n) },
    { unit: "cm", columns, rows: rows(cm) },
  ];
}

/**
 * The guide for a product, with only the sizes it is sold in. `sizes` in the order
 * the size buttons show them. Null when the product has no size choice worth a guide.
 */
export function sizeGuideFor(p: { sizes: string[]; sports: string[]; gender: ShopGender }): SizeGuide | null {
  const system = sizeSystemFor(p);
  if (!system) return null;
  const sizes = p.sizes;

  switch (system) {
    case "shoes":
      return {
        system,
        title: "Shoe sizes",
        measure:
          "Stand on a sheet of paper with your heel against a wall and mark the tip of your longest toe. Measure heel to mark in centimeters, then pick the size whose foot length matches or is just over.",
        tables: [
          {
            unit: null,
            columns: ["US M", "US W", "UK", "EU", "Foot (cm)"],
            rows: forSizes(
              SHOE_CHART.map(([m, w, uk, eu, len]) => ({ size: m, cells: [m, w, uk, eu, len] })),
              sizes,
            ),
          },
        ],
        notes: ["Our shoes are sized in US men's. Women's sizes are 1.5 larger: a US W 9.5 is a US M 8.", "Between sizes? Go up half a size."],
        remember: true,
      };
    case "slides":
      return {
        system,
        title: "Slide sizes",
        measure: "Slides come in whole-size ranges. Find your usual shoe size below.",
        tables: [
          {
            unit: null,
            columns: ["Size", "US M", "US W", "EU"],
            rows: forSizes(
              SLIDE_CHART.map(([size, m, w, eu]) => ({ size, cells: [size.split(" ")[0], m, w, eu] })),
              sizes,
            ),
          },
        ],
        notes: ["Between two ranges? Take the larger one."],
        remember: true,
      };
    case "apparel":
    case "apparel-women": {
      const women = system === "apparel-women";
      return {
        system,
        title: women ? "Women's clothing sizes" : "Clothing sizes",
        measure: women
          ? "Bust: around the fullest part, tape level. Waist: around your natural waistline. Hip: around the fullest part, feet together."
          : "Chest: around the fullest part, under your arms, tape level. Waist: around your natural waistline. Hip: around the fullest part, feet together.",
        tables: bodyTables(women ? WOMEN_CHART : APPAREL_CHART, women ? "Bust" : "Chest", sizes),
        notes: ["Between sizes? Size up for a relaxed fit, down for a closer one."],
        remember: true,
      };
    }
    case "socks":
      return {
        system,
        title: "Sock sizes",
        measure: "Socks are sized by your shoe size.",
        tables: [
          {
            unit: null,
            columns: ["Size", "US M shoe", "US W shoe", "EU"],
            rows: forSizes(
              SOCK_CHART.map(([size, m, w, eu]) => ({ size, cells: [size, m, w, eu] })),
              sizes,
            ),
          },
        ],
        notes: [],
        remember: true,
      };
    case "basketball":
      return {
        system,
        title: "Basketball sizes",
        measure: "Ball size goes by who's playing, not by hand size.",
        tables: [
          {
            unit: null,
            columns: ["Size", "Around", "For"],
            rows: forSizes(
              BASKETBALL_CHART.map(([size, inches, cms, who]) => ({ size, cells: [size, `${inches} · ${cms}`, who] })),
              sizes,
            ),
          },
        ],
        notes: ["Leagues set their own ball: check yours if you play in one."],
        remember: false,
      };
    case "soccer-ball":
      return {
        system,
        title: "Soccer ball sizes",
        measure: "Ball size goes by the player's age.",
        tables: [
          {
            unit: null,
            columns: ["Size", "Around", "For"],
            rows: forSizes(
              SOCCER_CHART.map(([size, inches, cms, who]) => ({ size, cells: [size, `${inches} · ${cms}`, who] })),
              sizes,
            ),
          },
        ],
        notes: ["Leagues set their own ball: check yours if you play in one."],
        remember: false,
      };
    case "grip":
      return {
        system,
        title: "Grip sizes",
        measure:
          "Measure from the middle crease of your palm to the tip of your ring finger. That length is your grip size.",
        tables: [
          {
            unit: null,
            columns: ["Grip (in)", "Palm to ring finger", "Euro"],
            rows: forSizes(
              GRIP_CHART.map(([size, , mm, euro]) => ({ size, cells: [size, mm, euro] })),
              sizes,
            ),
          },
        ],
        notes: ["Between two? Take the smaller: an overgrip adds about 1/16 in, and you can't take size away."],
        remember: true,
      };
    case "kettlebell":
      return {
        system,
        title: "Kettlebell weights",
        measure: "New to kettlebells? Many people start around 8–12 kg for presses and 12–16 kg for swings.",
        tables: [
          {
            unit: null,
            columns: ["Weight", "Pounds"],
            rows: sizes
              .filter((s) => KG.test(s))
              .map((size) => ({ size, cells: [size, `${Math.round(parseInt(size, 10) * 2.20462)} lb`] })),
          },
        ],
        notes: ["Choose a weight you can control for every rep with good form."],
        remember: false,
      };
    case "bottle":
      return {
        system,
        title: "Bottle sizes",
        measure: "How much each size holds.",
        tables: [
          {
            unit: null,
            columns: ["Size", "Holds"],
            rows: sizes
              .filter((s) => OZ.test(s))
              .map((size) => ({ size, cells: [size, `${Math.round(parseInt(size, 10) * 29.5735)} ml`] })),
          },
        ],
        notes: [],
        remember: false,
      };
  }
}
