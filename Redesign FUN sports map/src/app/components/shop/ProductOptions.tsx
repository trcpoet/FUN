import { Check, Ruler } from "lucide-react";
import type { ProductSelection } from "../../../hooks/useProductSelection";
import type { ShopProduct } from "../../../lib/shop/types";
import { imagesFor, lowStockLabel } from "../../../lib/shop/variants";
import { cn } from "../ui/utils";
import { ProductArt } from "./ProductVisuals";
import { SHOP_FOCUS } from "./ShopChrome";

/**
 * Color, size and stock — the same controls on the product page and in quick add.
 * Colors are pictures of the product in that color, not bare dots; sold-out colors
 * and sizes stay visible (crossed out) so a shopper knows they exist.
 */
export function ProductOptions({
  product,
  selection,
  onPickColor,
  onOpenGuide,
  idPrefix,
  compact = false,
}: {
  product: ShopProduct;
  selection: ProductSelection;
  onPickColor: (colorwayId: string) => void;
  onOpenGuide: () => void;
  /** Keeps ids unique when the product page and a quick-add sheet are both mounted. */
  idPrefix: string;
  compact?: boolean;
}) {
  const { colorway, colorIndex, variants, size, setSize, sizeError, chosen, soldOutEverywhere, hasSizeChoice, guide } = selection;
  if (!colorway) return null;
  const errorId = `${idPrefix}-size-error`;
  const longLabels = variants.some((v) => v.size.length > 6);
  const low = chosen ? lowStockLabel(chosen.available) : null;

  return (
    <div>
      {product.colorways.length > 1 ? (
        <fieldset>
          <legend className="text-sm font-semibold text-white">
            Color <span className="font-normal text-slate-400">· {colorway.name}</span>
          </legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {product.colorways.map((c, i) => {
              const out = c.variants.every((v) => v.available <= 0);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onPickColor(c.id)}
                  aria-pressed={i === colorIndex}
                  aria-label={`${c.name}${out ? ", sold out" : ""}`}
                  title={c.name}
                  className={cn(
                    "relative shrink-0 overflow-hidden rounded-xl border-2 transition",
                    compact ? "size-14" : "size-16",
                    i === colorIndex ? "border-primary" : "border-white/10 hover:border-white/40",
                    SHOP_FOCUS,
                  )}
                >
                  <ProductArt
                    imagePath={imagesFor(product, c)[0]?.path}
                    alt=""
                    hex={c.hex}
                    categoryId={product.category.id}
                    className={out ? "opacity-40" : undefined}
                  />
                  {out ? (
                    <span aria-hidden className="absolute left-1/2 top-1/2 h-0.5 w-[140%] -translate-x-1/2 -translate-y-1/2 -rotate-45 bg-slate-500" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : (
        <p className="text-sm font-semibold text-white">
          Color <span className="font-normal text-slate-400">· {colorway.name}</span>
        </p>
      )}

      {hasSizeChoice ? (
        <div
          id={`${idPrefix}-sizes`}
          role="group"
          aria-labelledby={`${idPrefix}-size-label`}
          aria-describedby={sizeError ? errorId : undefined}
          className="mt-5"
        >
          <div className="flex min-h-11 items-center justify-between gap-3">
            <p id={`${idPrefix}-size-label`} className="text-sm font-semibold text-white">
              Size{size ? <span className="font-normal text-slate-400"> · {size}</span> : null}
            </p>
            {guide ? (
              <button
                type="button"
                onClick={onOpenGuide}
                className={cn(
                  "-mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm text-slate-300 underline decoration-white/30 underline-offset-4 transition hover:text-white hover:decoration-white",
                  SHOP_FOCUS,
                )}
              >
                <Ruler className="size-4" aria-hidden />
                Size guide
              </button>
            ) : null}
          </div>
          <div
            className={cn(
              "mt-2 grid gap-2",
              longLabels ? "grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(4.25rem,1fr))]",
            )}
          >
            {variants.map((v) => {
              const out = v.available <= 0;
              const pressed = size === v.size;
              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={out}
                  onClick={() => setSize(v.size)}
                  aria-pressed={pressed}
                  aria-label={`Size ${v.size}${out ? ", sold out" : ""}`}
                  className={cn(
                    "min-h-11 rounded-xl border px-2 text-sm tabular-nums transition",
                    pressed
                      ? "border-primary bg-primary/15 font-semibold text-white"
                      : "border-white/10 bg-white/[0.03] text-slate-200 hover:border-white/30",
                    out && "cursor-not-allowed border-white/5 bg-transparent text-slate-500 line-through",
                    SHOP_FOCUS,
                  )}
                >
                  {v.size}
                </button>
              );
            })}
          </div>
          {sizeError ? (
            <p id={errorId} role="alert" className="mt-2 text-sm text-rose-300">
              Choose a size first.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 min-h-5 text-sm" aria-live="polite">
        {soldOutEverywhere ? (
          <span className="text-slate-300">Sold out in {colorway.name}.</span>
        ) : chosen ? (
          low ? (
            <span className="font-semibold text-amber-300">{low}</span>
          ) : (
            <span className="inline-flex items-center gap-1 text-emerald-300">
              <Check className="size-4" aria-hidden /> In stock
            </span>
          )
        ) : null}
      </div>
    </div>
  );
}
