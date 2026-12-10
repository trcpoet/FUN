/**
 * Illustrated product art, addressed like an image.
 *
 * A product image path is normally an object in the `shop` bucket. Until real photos
 * exist, the seed writes `art:<kind>?p=<hex>&a=<hex>&t=<hex>` instead: which drawing to
 * use and the colorway's three colors (primary body, accent, trim). `ProductArt` sees the
 * `art:` scheme and draws the vector illustration — crisp at any size, a few hundred
 * bytes, recolored per colorway. When a photo arrives it simply replaces the row.
 */

export const ART_KINDS = [
  "sneaker-high",
  "sneaker-low",
  "runner",
  "trail",
  "cleat",
  "slide",
  "tee",
  "hoodie",
  "shell",
  "shorts",
  "leggings",
  "bra",
  "jersey-tank",
  "jersey-soccer",
  "socks",
  "basketball",
  "soccer-ball",
  "volleyball",
  "racket",
  "paddles",
  "ball-can",
  "kettlebell",
  "yoga-mat",
  "jump-rope",
  "bands",
  "cones",
  "duffel",
  "bottle",
  "cap",
] as const;

export type ArtKind = (typeof ART_KINDS)[number];

export type ArtSpec = {
  kind: ArtKind;
  /** Body color. */
  p: string;
  /** Accent: marks, trims, contrast panels. */
  a: string;
  /** Trim: soles, collars, strings, cords. */
  t: string;
};

const HEX = /^[0-9a-f]{6}$/i;

const clean = (hex: string) => hex.replace(/^#/, "").toLowerCase();

export function artPath(spec: ArtSpec): string {
  return `art:${spec.kind}?p=${clean(spec.p)}&a=${clean(spec.a)}&t=${clean(spec.t)}`;
}

/** An `art:` path → its drawing and colors; null for anything else (photos, junk). */
export function parseArtPath(path: string | null | undefined): ArtSpec | null {
  if (!path || !path.startsWith("art:")) return null;
  const [kind, query = ""] = path.slice(4).split("?");
  if (!(ART_KINDS as readonly string[]).includes(kind)) return null;
  const params = new URLSearchParams(query);
  const p = params.get("p") ?? "";
  const a = params.get("a") ?? p;
  const t = params.get("t") ?? a;
  if (!HEX.test(p) || !HEX.test(a) || !HEX.test(t)) return null;
  return { kind: kind as ArtKind, p: `#${p.toLowerCase()}`, a: `#${a.toLowerCase()}`, t: `#${t.toLowerCase()}` };
}

export function isArtPath(path: string | null | undefined): boolean {
  return parseArtPath(path) != null;
}

// ---------------------------------------------------------------- color

function rgb(hex: string): [number, number, number] {
  const n = parseInt(clean(hex), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function hexOf([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

/** Blend `a` toward `b` by `amount` (0 = a, 1 = b). */
export function mix(a: string, b: string, amount: number): string {
  const x = rgb(a);
  const y = rgb(b);
  const t = Math.min(1, Math.max(0, amount));
  return hexOf([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
}

/** Relative luminance, 0 (black) … 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The tones a drawing needs from one color. Dark colors are lifted for their light
 * side (or a black shoe reads as a hole), light ones are pushed down for their shadow.
 */
export function tones(hex: string) {
  const dark = luminance(hex) < 0.08;
  const light = luminance(hex) > 0.75;
  return {
    base: hex,
    shadow: mix(hex, "#0b0f1a", dark ? 0.35 : light ? 0.16 : 0.28),
    deep: mix(hex, "#0b0f1a", dark ? 0.6 : light ? 0.3 : 0.5),
    light: mix(hex, "#ffffff", dark ? 0.16 : light ? 0.5 : 0.24),
    shine: mix(hex, "#ffffff", dark ? 0.28 : 0.55),
    /** Ink that stays readable on this color. */
    ink: luminance(hex) > 0.45 ? "#0b0f1a" : "#ffffff",
  };
}
