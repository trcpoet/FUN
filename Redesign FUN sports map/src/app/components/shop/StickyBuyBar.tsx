import { useEffect, useState, type RefObject } from "react";
import { ShoppingBag } from "lucide-react";
import { cn } from "../ui/utils";
import { PriceTag, ProductArt } from "./ProductVisuals";
import { SHOP_PRIMARY_BUTTON } from "./ShopChrome";

/**
 * On a phone, the buy button follows the shopper once the page's own has scrolled
 * out of view. Hidden (and inert) while that button is on screen, and on wide
 * screens, where the buy column stays beside the pictures.
 */
export function StickyBuyBar({
  watch,
  name,
  detail,
  imagePath,
  hex,
  categoryId,
  price,
  label,
  disabled,
  onAction,
}: {
  /** The page's own buy button row; the bar shows while it is off screen. */
  watch: RefObject<HTMLElement | null>;
  name: string;
  detail: string;
  imagePath: string | null | undefined;
  hex: string;
  categoryId: string;
  price: { current: number; compareAt: number | null; from: boolean };
  label: string;
  disabled: boolean;
  onAction: () => void;
}) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = watch.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setVisible(!entry.isIntersecting), { threshold: 0 });
    io.observe(el);
    return () => io.disconnect();
  }, [watch]);

  return (
    <div
      inert={!visible}
      className={cn(
        "fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-[#0a0f1c]/90 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl lg:hidden",
        "transition-transform duration-[var(--dur-panel)] ease-[var(--ease-out)] motion-reduce:transition-none",
        visible ? "translate-y-0" : "translate-y-[110%]",
      )}
    >
      <div className="mx-auto flex max-w-6xl items-center gap-3">
        <div className="size-11 shrink-0 overflow-hidden rounded-lg" aria-hidden>
          <ProductArt imagePath={imagePath} alt="" hex={hex} categoryId={categoryId} />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-white">{name}</p>
          <p className="flex min-w-0 items-baseline gap-2 text-xs text-slate-400">
            <PriceTag current={price.current} compareAt={price.compareAt} from={price.from} />
            <span className="truncate">{detail}</span>
          </p>
        </div>
        <button type="button" onClick={onAction} disabled={disabled} className={cn(SHOP_PRIMARY_BUTTON, "shrink-0 px-5")}>
          <ShoppingBag className="size-4" aria-hidden />
          {label}
        </button>
      </div>
    </div>
  );
}
