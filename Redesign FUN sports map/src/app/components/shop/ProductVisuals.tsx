import { useState } from "react";
import {
  Backpack,
  CupSoda,
  Dumbbell,
  Footprints,
  Shirt,
  ShoppingBag,
  Trophy,
  Volleyball,
  type LucideIcon,
} from "lucide-react";
import { shopImageUrl } from "../../../lib/api";
import { parseArtPath } from "../../../lib/shop/art";
import { ProductIllustration } from "./art/ProductIllustration";
import { formatPrice, percentOff } from "../../../lib/shop/money";
import type { ColorFamily, Swatch } from "../../../lib/shop/types";
import { cn } from "../ui/utils";

/** The swatch a shopper sees for a color family in the filter list. */
export const COLOR_FAMILY_HEX: Record<ColorFamily, string> = {
  black: "#111827",
  white: "#f8fafc",
  grey: "#9ca3af",
  blue: "#3b82f6",
  cyan: "#22d3ee",
  green: "#22c55e",
  red: "#ef4444",
  orange: "#f97316",
  yellow: "#facc15",
  purple: "#a855f7",
  pink: "#ec4899",
  brown: "#a16207",
  multi: "conic-gradient(#ef4444, #facc15, #22c55e, #22d3ee, #a855f7, #ef4444)",
};

const ICON_BY_CATEGORY: Record<string, LucideIcon> = {
  "court-shoes": Footprints,
  "running-shoes": Footprints,
  cleats: Footprints,
  slides: Footprints,
  footwear: Footprints,
  tops: Shirt,
  "hoodies-jackets": Shirt,
  bottoms: Shirt,
  jerseys: Shirt,
  socks: Shirt,
  apparel: Shirt,
  balls: Volleyball,
  "rackets-paddles": Trophy,
  training: Dumbbell,
  mats: Dumbbell,
  equipment: Dumbbell,
  bags: Backpack,
  bottles: CupSoda,
};

function isLight(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 160;
}

/**
 * A product's picture — or, until its photo exists, a designed tile in the
 * product's own color with its kind of gear drawn on it, so a missing photo reads
 * as intentional rather than broken. A photo that fails to load falls back too.
 */
export function ProductArt({
  imagePath,
  alt,
  hex,
  categoryId,
  watermark,
  className,
  priority = false,
  sizes,
}: {
  imagePath: string | null | undefined;
  /** Empty for a decorative picture whose meaning is already in nearby text. */
  alt: string;
  hex: string | null | undefined;
  categoryId: string;
  /** Text printed small on a large placeholder (the product page); omitted on cards and tiles. */
  watermark?: string;
  className?: string;
  priority?: boolean;
  sizes?: string;
}) {
  const art = parseArtPath(imagePath);
  const url = art ? null : shopImageUrl(imagePath);
  const [failed, setFailed] = useState<string | null>(null);

  // Illustrated art: the product drawn in its colorway on a light studio tile — the
  // way product photos are usually shot, so real photos can replace it seamlessly.
  if (art) {
    return (
      <div
        {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}
        className={cn(
          "relative flex size-full items-center justify-center overflow-hidden",
          "bg-[radial-gradient(120%_100%_at_50%_28%,#f8fafc_0%,#e8edf3_58%,#d4dbe4_100%)]",
          className,
        )}
      >
        <ProductIllustration spec={art} className="size-[90%]" />
        {watermark ? (
          <span aria-hidden className="absolute bottom-4 left-4 right-4 truncate text-[11px] font-black uppercase tracking-[0.3em] text-slate-900/45">
            {watermark}
          </span>
        ) : null}
      </div>
    );
  }

  if (url && failed !== url) {
    return (
      <img
        src={url}
        alt={alt}
        sizes={sizes}
        loading={priority ? "eager" : "lazy"}
        decoding="async"
        fetchPriority={priority ? "high" : undefined}
        onError={() => setFailed(url)}
        className={cn("size-full object-cover", className)}
      />
    );
  }

  const base = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : "#1d2841";
  const light = isLight(base);
  const Icon = ICON_BY_CATEGORY[categoryId] ?? ShoppingBag;
  return (
    <div
      {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}
      className={cn("relative flex size-full items-center justify-center overflow-hidden", className)}
      style={{
        background: `radial-gradient(120% 90% at 30% 20%, ${base}ee 0%, ${base}99 45%, #0a0f1c 100%)`,
      }}
    >
      <Icon
        aria-hidden
        strokeWidth={1.25}
        className={cn("size-1/3 drop-shadow-[0_12px_24px_rgba(0,0,0,0.35)]", light ? "text-slate-900/70" : "text-white/80")}
      />
      {watermark ? (
        <span
          aria-hidden
          className={cn(
            "absolute bottom-4 left-4 right-4 truncate text-[11px] font-black uppercase tracking-[0.3em]",
            light ? "text-slate-900/60" : "text-white/55",
          )}
        >
          {watermark}
        </span>
      ) : null}
    </div>
  );
}

/**
 * The price, with the list price struck through when on sale. Screen readers hear
 * one sentence ("Sale price $99, was $129") instead of two bare numbers.
 */
export function PriceTag({
  current,
  compareAt,
  from = false,
  size = "sm",
  className,
}: {
  current: number;
  compareAt?: number | null;
  from?: boolean;
  size?: "sm" | "lg";
  className?: string;
}) {
  const pct = compareAt != null ? percentOff(compareAt, current) : null;
  const spoken =
    pct != null && compareAt != null
      ? `${from ? "From " : ""}sale price ${formatPrice(current)}, was ${formatPrice(compareAt)}`
      : `${from ? "From " : ""}${formatPrice(current)}`;
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2", className)}>
      <span className="sr-only">{spoken}</span>
      <span aria-hidden className={cn("font-bold text-white", size === "lg" ? "text-2xl" : "text-sm")}>
        {from ? <span className={cn("font-medium text-slate-400", size === "lg" ? "text-base" : "text-xs")}>From </span> : null}
        {formatPrice(current)}
      </span>
      {pct != null && compareAt != null ? (
        <>
          <s aria-hidden className={cn("text-slate-400", size === "lg" ? "text-base" : "text-xs")}>
            {formatPrice(compareAt)}
          </s>
          <span aria-hidden className={cn("font-bold text-amber-300", size === "lg" ? "text-sm" : "text-[11px]")}>
            −{pct}%
          </span>
        </>
      ) : null}
    </span>
  );
}

/** Up to five color dots and a "+n" — how many colors a card comes in. */
export function SwatchDots({ swatches, className }: { swatches: Swatch[]; className?: string }) {
  if (swatches.length <= 1) return null;
  const shown = swatches.slice(0, 5);
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      <span className="sr-only">{`${swatches.length} colors`}</span>
      {shown.map((s) => (
        <span
          key={s.name}
          aria-hidden
          title={s.name}
          className="size-3 rounded-full border border-white/25"
          style={{ background: s.hex }}
        />
      ))}
      {swatches.length > shown.length ? (
        <span aria-hidden className="text-[10px] text-slate-400">
          +{swatches.length - shown.length}
        </span>
      ) : null}
    </span>
  );
}
