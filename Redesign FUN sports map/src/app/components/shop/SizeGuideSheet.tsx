import { useState } from "react";
import type { SizeGuide } from "../../../lib/shop/sizeGuides";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { useIsMobile } from "../ui/use-mobile";
import { cn } from "../ui/utils";
import { SHOP_FOCUS } from "./ShopChrome";

function defaultUnit(): "in" | "cm" {
  if (typeof navigator === "undefined") return "in";
  return /-(US|LR|MM)$/i.test(navigator.language) ? "in" : "cm";
}

/**
 * How to measure and what each size equals — from the bottom on a phone, the side
 * on a wider screen. The size already chosen is marked in the table.
 */
export function SizeGuideSheet({
  guide,
  open,
  onOpenChange,
  productName,
  selectedSize,
}: {
  guide: SizeGuide;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  productName: string;
  selectedSize: string | null;
}) {
  const isMobile = useIsMobile();
  const [unit, setUnit] = useState<"in" | "cm">(defaultUnit);
  const table = guide.tables.length > 1 ? (guide.tables.find((t) => t.unit === unit) ?? guide.tables[0]) : guide.tables[0];
  const descriptionId = "size-guide-description";

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side={isMobile ? "bottom" : "right"}
        aria-describedby={descriptionId}
        className={cn("gap-0 border-white/10 p-0", isMobile ? "max-h-[88dvh] rounded-t-[28px]" : "w-full sm:max-w-md")}
      >
        <SheetHeader className="border-b border-white/[0.06] px-5 pb-4 pt-[max(1.25rem,env(safe-area-inset-top))]">
          <SheetTitle className="pr-8 text-lg font-black uppercase italic tracking-tighter text-white">{guide.title}</SheetTitle>
          <SheetDescription id={descriptionId} className="text-xs text-slate-400">
            For the {productName}.
          </SheetDescription>
        </SheetHeader>

        <div
          tabIndex={0}
          aria-label={`${guide.title}: how to measure and the size chart`}
          className={cn("flex-1 overflow-y-auto px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/60")}
        >
          <p className="text-sm leading-relaxed text-slate-300">{guide.measure}</p>

          {guide.tables.length > 1 ? (
            <div role="group" aria-label="Units" className="mt-4 inline-flex rounded-full border border-white/10 bg-white/[0.03] p-1">
              {guide.tables.map((t) =>
                t.unit ? (
                  <button
                    key={t.unit}
                    type="button"
                    aria-pressed={t.unit === table.unit}
                    onClick={() => setUnit(t.unit!)}
                    className={cn(
                      "min-h-9 rounded-full px-4 text-xs font-semibold transition",
                      t.unit === table.unit ? "bg-primary text-primary-foreground" : "text-slate-300 hover:text-white",
                      SHOP_FOCUS,
                    )}
                  >
                    {t.unit === "in" ? "Inches" : "Centimeters"}
                  </button>
                ) : null,
              )}
            </div>
          ) : null}

          <div tabIndex={0} aria-label="Size chart" className={cn("mt-4 overflow-x-auto rounded-2xl border border-white/[0.08]", SHOP_FOCUS)}>
            <table className="w-full text-left text-sm tabular-nums">
              <caption className="sr-only">
                {guide.title}
                {table.unit ? `, in ${table.unit === "in" ? "inches" : "centimeters"}` : ""}
              </caption>
              <thead className="bg-white/[0.04] text-[11px] uppercase tracking-wider text-slate-300">
                <tr>
                  {table.columns.map((c) => (
                    <th key={c} scope="col" className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      {c}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r) => {
                  const current = r.size === selectedSize;
                  return (
                    <tr
                      key={r.size}
                      aria-current={current ? "true" : undefined}
                      className={cn("border-t border-white/[0.06]", current && "bg-primary/15")}
                    >
                      {r.cells.map((cell, i) =>
                        i === 0 ? (
                          <th key={i} scope="row" className="whitespace-nowrap px-3 py-2.5 font-semibold text-white">
                            {cell}
                          </th>
                        ) : (
                          <td key={i} className="px-3 py-2.5 text-slate-300">
                            {cell}
                          </td>
                        ),
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {guide.notes.length > 0 ? (
            <ul className="mt-4 space-y-1.5 text-xs leading-relaxed text-slate-400">
              {guide.notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}
