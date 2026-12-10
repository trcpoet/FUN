import type { ReactNode } from "react";
import { Check } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { cn } from "../ui/utils";
import { sportEmoji } from "../../../lib/sportVisuals";
import {
  PRICE_BANDS,
  SHOP_GENDERS,
  activeFilterCount,
  clearFilters,
  toggleFilterValue,
  withCategory,
  type ShopFilters,
} from "../../../lib/shop/filters";
import type { ColorFamily, ShopFacets, ShopGender } from "../../../lib/shop/types";
import { COLOR_FAMILY_HEX } from "./ProductVisuals";
import { SHOP_FOCUS, SHOP_PRIMARY_BUTTON } from "./ShopChrome";

const GENDER_LABEL: Record<ShopGender, string> = { men: "Men", women: "Women", unisex: "Unisex", kids: "Kids" };

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="border-t border-white/[0.06] py-4 first:border-t-0">
      <legend className="mb-3 text-[11px] font-black uppercase tracking-widest text-slate-300">{title}</legend>
      {children}
    </fieldset>
  );
}

function Chip({
  pressed,
  onClick,
  children,
  label,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  label?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-sm transition",
        pressed
          ? "border-primary/60 bg-primary/15 text-white"
          : "border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:text-white",
        SHOP_FOCUS,
      )}
    >
      {children}
    </button>
  );
}

/**
 * Every filter section, applied as it is tapped (the grid updates live). Options come
 * from `get_shop_facets` for the current category, with how many products each
 * would show; sizes are only those the category actually sells. Rendered in the
 * filter sheet on narrower screens and as the browse page's sidebar on wide ones.
 */
export function ShopFilterPanel({
  filters,
  onChange,
  facets,
  dense = false,
}: {
  filters: ShopFilters;
  onChange: (next: ShopFilters) => void;
  facets: ShopFacets | undefined;
  /** The sidebar: a narrower column. */
  dense?: boolean;
}) {
  const topCategories = facets?.categories.filter((c) => c.parent_id == null && c.count > 0) ?? [];
  const parentOfSelected = facets?.categories.find((c) => c.id === filters.category)?.parent_id ?? filters.category;
  const subCategories =
    facets?.categories.filter((c) => c.parent_id != null && c.parent_id === parentOfSelected && c.count > 0) ?? [];

  return (
    <>
      <Section title="Department">
        <div className="flex flex-wrap gap-2">
          <Chip pressed={!filters.category} onClick={() => onChange(withCategory(filters, null))}>
            All
          </Chip>
          {topCategories.map((c) => (
            <Chip
              key={c.id}
              pressed={filters.category === c.id || parentOfSelected === c.id}
              onClick={() => onChange(withCategory(filters, c.id))}
              label={`${c.name}, ${c.count} products`}
            >
              {c.name} <span className="text-xs text-slate-400">{c.count}</span>
            </Chip>
          ))}
        </div>
        {subCategories.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {subCategories.map((c) => (
              <Chip
                key={c.id}
                pressed={filters.category === c.id}
                onClick={() => onChange(withCategory(filters, filters.category === c.id ? (c.parent_id ?? null) : c.id))}
                label={`${c.name}, ${c.count} products`}
              >
                {c.name} <span className="text-xs text-slate-400">{c.count}</span>
              </Chip>
            ))}
          </div>
        ) : null}
      </Section>

      {facets && facets.sports.length > 0 ? (
        <Section title="Sport">
          <div className="flex flex-wrap gap-2">
            {facets.sports.map((s) => (
              <Chip
                key={s.id}
                pressed={filters.sport === s.id}
                onClick={() => onChange({ ...filters, sport: filters.sport === s.id ? null : s.id })}
                label={`${s.id}, ${s.count} products`}
              >
                <span aria-hidden>{sportEmoji(s.id)}</span> {s.id}
              </Chip>
            ))}
          </div>
        </Section>
      ) : null}

      <Section title="Gender">
        <div className="flex flex-wrap gap-2">
          {SHOP_GENDERS.filter((g) => !facets || facets.genders.some((x) => x.id === g) || filters.genders.includes(g)).map((g) => (
            <Chip key={g} pressed={filters.genders.includes(g)} onClick={() => onChange(toggleFilterValue(filters, "genders", g))}>
              {GENDER_LABEL[g]}
            </Chip>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-400">Unisex gear shows under Men and Women too.</p>
      </Section>

      {facets && facets.colors.length > 0 ? (
        <Section title="Color">
          <div className={cn("grid grid-cols-4 gap-2", !dense && "sm:grid-cols-5")}>
            {facets.colors.map((c) => {
              const pressed = filters.colors.includes(c.id as ColorFamily);
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={pressed}
                  aria-label={`${c.id}, ${c.count} products`}
                  onClick={() => onChange(toggleFilterValue(filters, "colors", c.id as ColorFamily))}
                  className={cn(
                    "flex min-h-11 flex-col items-center gap-1 rounded-2xl border p-2 text-[11px] capitalize transition",
                    pressed ? "border-primary/60 bg-primary/10 text-white" : "border-transparent text-slate-300 hover:border-white/15",
                    SHOP_FOCUS,
                  )}
                >
                  <span
                    aria-hidden
                    className="relative flex size-7 items-center justify-center rounded-full border border-white/25"
                    style={{ background: COLOR_FAMILY_HEX[c.id as ColorFamily] }}
                  >
                    {pressed ? <Check className="size-4 text-white mix-blend-difference" aria-hidden /> : null}
                  </span>
                  {c.id}
                </button>
              );
            })}
          </div>
        </Section>
      ) : null}

      {facets && facets.sizes.length > 0 && filters.category ? (
        <Section title="Size">
          <div className="flex flex-wrap gap-2">
            {facets.sizes.map((s) => (
              <Chip key={s.id} pressed={filters.sizes.includes(s.id)} onClick={() => onChange(toggleFilterValue(filters, "sizes", s.id))}>
                {s.id}
              </Chip>
            ))}
          </div>
        </Section>
      ) : (
        <Section title="Size">
          <p className="text-xs text-slate-400">Pick a department to filter by size.</p>
        </Section>
      )}

      <Section title="Price">
        <div className="flex flex-wrap gap-2">
          {PRICE_BANDS.map((b) => (
            <Chip key={b.id} pressed={filters.price === b.id} onClick={() => onChange({ ...filters, price: filters.price === b.id ? null : b.id })}>
              {b.label}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title="Availability">
        <div className="flex flex-wrap gap-2">
          <Chip pressed={filters.onSale} onClick={() => onChange({ ...filters, onSale: !filters.onSale })}>
            On sale
          </Chip>
          <Chip pressed={filters.inStock} onClick={() => onChange({ ...filters, inStock: !filters.inStock })}>
            In stock
          </Chip>
        </div>
      </Section>
    </>
  );
}

/** The filter panel in a sheet, with Clear all and a results button (below the wide layout). */
export function ShopFiltersSheet({
  open,
  onOpenChange,
  filters,
  onChange,
  facets,
  total,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  filters: ShopFilters;
  onChange: (next: ShopFilters) => void;
  facets: ShopFacets | undefined;
  total: number | null;
}) {
  const activeCount = activeFilterCount(filters);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full gap-0 border-white/10 p-0 sm:max-w-md"
        aria-describedby="shop-filters-description"
      >
        <SheetHeader className="border-b border-white/[0.06] px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <SheetTitle className="text-lg font-black uppercase italic tracking-tighter text-white">Filters</SheetTitle>
          <SheetDescription id="shop-filters-description" className="text-xs text-slate-400">
            Changes apply as you tap.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-5">
          <ShopFilterPanel filters={filters} onChange={onChange} facets={facets} />
        </div>

        <div className="flex items-center gap-3 border-t border-white/[0.06] px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={activeCount === 0}
            onClick={() => onChange(clearFilters(filters))}
            className={cn("min-h-11 rounded-full px-4 text-sm font-medium text-slate-300 transition hover:text-white disabled:opacity-40", SHOP_FOCUS)}
          >
            Clear all
          </button>
          <button type="button" onClick={() => onOpenChange(false)} className={cn(SHOP_PRIMARY_BUTTON, "flex-1")}>
            {total == null ? "Show results" : total === 1 ? "Show 1 result" : `Show ${total} results`}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
