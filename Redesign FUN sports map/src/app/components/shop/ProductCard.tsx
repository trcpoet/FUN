import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ChevronRight, Plus } from "lucide-react";
import type { ShopProductCard, Swatch } from "../../../lib/shop/types";
import { openQuickAdd } from "../../../lib/shop/overlayStore";
import { prefetchShopProduct } from "../../../lib/shop/shopQueries";
import { cn } from "../ui/utils";
import { PriceTag, ProductArt } from "./ProductVisuals";
import { SHOP_FOCUS, SHOP_SECTION_HEADING } from "./ShopChrome";

/**
 * A color row for a card: point at (or tap) a color to see the product in it; the
 * card then opens on that color. A pointer convenience — the product page has the
 * full color picker — so the dots stay out of the tab order and the reading order.
 */
function CardSwatches({
  swatches,
  active,
  onPreview,
  onPick,
}: {
  swatches: Swatch[];
  active: number | null;
  onPreview: (i: number | null) => void;
  onPick: (i: number) => void;
}) {
  if (swatches.length <= 1) return null;
  const shown = swatches.slice(0, 5);
  return (
    <span className="relative z-10 -ml-1 inline-flex items-center" onPointerLeave={() => onPreview(null)}>
      <span className="sr-only">{`${swatches.length} colors`}</span>
      {shown.map((s, i) => (
        <button
          key={s.name}
          type="button"
          tabIndex={-1}
          aria-hidden
          title={s.name}
          onPointerEnter={() => onPreview(i)}
          onClick={() => onPick(i)}
          className="flex size-6 items-center justify-center rounded-full"
        >
          <span
            className={cn(
              "size-3.5 rounded-full border border-white/25 transition-shadow",
              active === i && "ring-2 ring-primary ring-offset-1 ring-offset-[#0b0f1a]",
            )}
            style={{ background: s.hex }}
          />
        </button>
      ))}
      {swatches.length > shown.length ? (
        <span aria-hidden className="pl-0.5 text-[10px] text-slate-400">
          +{swatches.length - shown.length}
        </span>
      ) : null}
    </span>
  );
}

/**
 * One product in a grid or shelf. The name is the link, stretched over the whole
 * card; the color dots and the quick-add button sit above it, so nothing
 * interactive is nested inside the link.
 */
export function ProductCard({ product, priority = false }: { product: ShopProductCard; priority?: boolean }) {
  const onSale = product.sale_price_cents != null && product.sale_price_cents < product.price_cents;
  const multiPrice = product.effective_min_cents < product.price_cents && !onSale;
  const swatches = product.swatches;
  const [picked, setPicked] = useState<number | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const shownIndex = preview ?? picked;
  const shownSwatch = shownIndex != null ? (swatches[shownIndex] ?? null) : null;
  const pickedSwatch = picked != null ? (swatches[picked] ?? null) : null;
  const href = `/shop/p/${product.slug}${pickedSwatch ? `?color=${encodeURIComponent(pickedSwatch.name)}` : ""}`;
  const warm = () => prefetchShopProduct(product.slug);

  return (
    <article
      onPointerEnter={warm}
      className={cn(
        // `relative` holds the stretched link, and keeps the card's sr-only text inside
        // the card. Without it, those spans escape a shelf's horizontal scroller and
        // widen the whole page — mobile Chrome then zooms the storefront out to ~1600px.
        "group relative rounded-3xl border border-white/[0.08] bg-white/[0.02] p-2 transition-[border-color,background-color,transform] duration-[var(--dur-hover)] ease-[var(--ease-out)]",
        "hover:-translate-y-0.5 hover:border-primary/30 hover:bg-white/[0.04]",
        "has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-primary/60 has-[a:focus-visible]:ring-offset-2 has-[a:focus-visible]:ring-offset-background",
      )}
    >
      <div className="relative aspect-square overflow-hidden rounded-[20px] bg-white/[0.03]">
        <ProductArt
          imagePath={shownSwatch?.image ?? product.image_path}
          alt=""
          hex={shownSwatch?.hex ?? swatches[0]?.hex}
          categoryId={product.category_id}
          priority={priority}
          sizes="(min-width: 1024px) 280px, (min-width: 640px) 33vw, 50vw"
          className="transition-transform duration-[var(--dur-panel)] ease-[var(--ease-out)] group-hover:scale-[1.03]"
        />
        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          {!product.in_stock ? (
            <span className="rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-slate-200">
              Sold out
            </span>
          ) : onSale ? (
            <span className="rounded-full bg-amber-300 px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-slate-950">
              Sale
            </span>
          ) : null}
        </div>
        {product.in_stock ? (
          <button
            type="button"
            onClick={() => openQuickAdd(product.slug, shownSwatch?.name ?? null)}
            aria-label={`Quick add: ${product.name}`}
            className={cn(
              "absolute bottom-2 right-2 z-10 flex size-11 items-center justify-center rounded-full bg-white/95 text-slate-900 shadow-[0_6px_16px_-6px_rgba(15,23,42,0.5)] transition",
              "hover:bg-primary hover:text-primary-foreground active:scale-95",
              SHOP_FOCUS,
            )}
          >
            <Plus className="size-5" aria-hidden />
          </button>
        ) : null}
      </div>
      <div className="px-1.5 pb-1.5 pt-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400">{product.brand_name}</p>
        <h3 className="mt-0.5 truncate text-sm font-semibold text-white">
          <Link
            to={href}
            onFocus={warm}
            className="outline-none after:absolute after:inset-0 after:rounded-3xl after:content-['']"
          >
            {product.name}
          </Link>
        </h3>
        {product.subtitle ? <p className="truncate text-xs text-slate-400">{product.subtitle}</p> : null}
        <div className="mt-1.5 flex min-h-6 items-center">
          <CardSwatches swatches={swatches} active={shownIndex} onPreview={setPreview} onPick={setPicked} />
        </div>
        <div className="mt-1">
          <PriceTag current={product.effective_min_cents} compareAt={onSale ? product.price_cents : null} from={multiPrice} />
        </div>
      </div>
    </article>
  );
}

export function ProductGrid({
  products,
  priorityCount = 4,
  heading,
  beside = false,
}: {
  products: ShopProductCard[];
  priorityCount?: number;
  /** A screen-reader heading for a grid with no visible one above it (cards are h3). */
  heading?: string;
  /** Next to a sidebar: four columns only once there is room for them. */
  beside?: boolean;
}) {
  return (
    <>
    {heading ? <h2 className="sr-only">{heading}</h2> : null}
    <ul className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3", beside ? "xl:grid-cols-4" : "lg:grid-cols-4")}>
      {products.map((p, i) => (
        <li key={p.id}>
          <ProductCard product={p} priority={i < priorityCount} />
        </li>
      ))}
    </ul>
    </>
  );
}

export function ProductGridSkeleton({ count = 8, beside = false }: { count?: number; beside?: boolean }) {
  return (
    <ul className={cn("grid grid-cols-2 gap-3 sm:grid-cols-3", beside ? "xl:grid-cols-4" : "lg:grid-cols-4")} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <li key={i} className="animate-pulse rounded-3xl border border-white/[0.06] bg-white/[0.02] p-2">
          <div className="aspect-square rounded-[20px] bg-white/[0.06]" />
          <div className="space-y-2 px-1.5 pb-1.5 pt-3">
            <div className="h-2 w-1/4 rounded bg-white/10" />
            <div className="h-3 w-3/4 rounded bg-white/10" />
            <div className="h-4 w-1/3 rounded-full bg-white/[0.05]" />
            <div className="h-3 w-1/3 rounded bg-white/[0.06]" />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** A titled, horizontally scrolling row of cards — the storefront's shelves. */
export function ProductShelf({
  title,
  products,
  seeAllTo,
  seeAllLabel,
  note,
}: {
  title: string;
  products: ShopProductCard[];
  seeAllTo?: string;
  seeAllLabel?: string;
  note?: ReactNode;
}) {
  if (products.length === 0) return null;
  const headingId = `shelf-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
  return (
    <section aria-labelledby={headingId} className="mt-10">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <h2 id={headingId} className={SHOP_SECTION_HEADING}>
            {title}
          </h2>
          {note ? <p className="text-xs text-slate-400">{note}</p> : null}
        </div>
        {seeAllTo ? (
          <Link
            to={seeAllTo}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-bold uppercase tracking-widest text-primary transition hover:bg-primary/10",
              SHOP_FOCUS,
            )}
            aria-label={seeAllLabel ?? `See all: ${title}`}
          >
            See all <ChevronRight className="size-4" aria-hidden />
          </Link>
        ) : null}
      </div>
      {/* `relative` makes this scroller the containing block for anything positioned inside it. */}
      <ul className="relative -mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
        {products.map((p) => (
          <li key={p.id} className="w-[46%] shrink-0 snap-start sm:w-[30%] lg:w-[23%]">
            <ProductCard product={p} />
          </li>
        ))}
      </ul>
    </section>
  );
}
