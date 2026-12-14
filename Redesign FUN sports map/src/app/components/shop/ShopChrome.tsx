import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, Heart, Minus, Plus, ShoppingBag } from "lucide-react";
import { useGoBack } from "../../../hooks/useGoBack";
import { useShopCartCount } from "../../../hooks/useShopCart";
import { cn } from "../ui/utils";
import { PageMapButton, PageMenuButton } from "../hud/PageHud";
import { glassMessengerPage } from "../../styles/glass";

export const SHOP_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 focus-visible:ring-offset-2 focus-visible:ring-offset-background";

export const SHOP_PRIMARY_BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground",
  "shadow-[var(--glow-md)] transition hover:bg-primary-container disabled:cursor-not-allowed disabled:opacity-50",
  SHOP_FOCUS,
);

/**
 * Section headings: bold and uppercase, no italics. The italic display face is kept
 * for page titles and heroes, so it still means "this is the headline".
 */
export const SHOP_SECTION_HEADING = "text-base font-extrabold uppercase tracking-[0.08em] text-white sm:text-lg";

export const SHOP_SECONDARY_BUTTON = cn(
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] px-5 text-sm font-medium text-slate-200",
  "transition hover:border-primary/40 hover:text-primary disabled:cursor-not-allowed disabled:opacity-50",
  SHOP_FOCUS,
);

const ICON_BUTTON = cn(
  "relative flex size-11 items-center justify-center rounded-2xl border border-white/5 bg-white/[0.03] text-slate-200",
  "transition hover:border-primary/30 hover:text-primary",
  SHOP_FOCUS,
);

/** The bag, with how many units are in it — said aloud as well as shown. */
export function CartButton({ className }: { className?: string }) {
  const count = useShopCartCount();
  return (
    <Link
      to="/shop/cart"
      className={cn(ICON_BUTTON, className)}
      aria-label={count > 0 ? `Bag, ${count} ${count === 1 ? "item" : "items"}` : "Bag, empty"}
    >
      <ShoppingBag className="size-5" aria-hidden />
      {count > 0 ? (
        <span
          aria-hidden
          className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-background bg-primary px-1 text-[10px] font-bold text-primary-foreground"
        >
          {count > 9 ? "9+" : count}
        </span>
      ) : null}
    </Link>
  );
}

export function SavedButton() {
  return (
    <Link to="/shop/saved" className={ICON_BUTTON} aria-label="Saved items">
      <Heart className="size-5" aria-hidden />
    </Link>
  );
}

/**
 * Every shop page: the app's glass wash, a sticky header with Back, a title and the
 * bag, and a centered content column. Mirrors the Feed / Recommended Games shell so
 * the shop reads as part of FUN rather than a different site.
 */
export function ShopPage({
  title,
  eyebrow,
  backTo = "/shop",
  backLabel = "Back",
  actions,
  showSaved = true,
  children,
  wide = true,
  titleAs: Title = "h1",
}: {
  title: ReactNode;
  eyebrow?: ReactNode;
  /** Where Back goes when this is the first page of the visit. */
  backTo?: string;
  backLabel?: string;
  actions?: ReactNode;
  showSaved?: boolean;
  children: ReactNode;
  /** true: the usual column; "xl": wider, for a page with a sidebar; false: a reading column. */
  wide?: boolean | "xl";
  /** "p" when the page has its own h1 below (the product page names the product there). */
  titleAs?: "h1" | "p";
}) {
  const goBack = useGoBack(backTo);
  const widthClass = wide === "xl" ? "max-w-7xl" : wide ? "max-w-6xl" : "max-w-3xl";
  return (
    <div className="min-h-screen min-h-dvh bg-[#050505] text-foreground">
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden>
        <div className={cn("absolute inset-0 opacity-90", glassMessengerPage())} />
        <div className="absolute -left-[10%] -top-[10%] size-[40%] rounded-full bg-primary/10 blur-[120px]" />
      </div>

      <header className="sticky top-0 z-50 border-b border-white/[0.05] bg-black/50 backdrop-blur-2xl">
        <div className={cn("mx-auto flex items-center gap-3 px-4 py-3", widthClass)}>
          {backTo === "/" ? (
            // The storefront's way back is the world: the same Map button every page has.
            <PageMapButton onClick={goBack} label={backLabel} />
          ) : (
            <button
              type="button"
              onClick={goBack}
              className={cn(
                "flex size-11 shrink-0 items-center justify-center rounded-2xl border border-white/5 bg-white/[0.03] text-primary transition hover:bg-primary hover:text-primary-foreground active:scale-95",
                SHOP_FOCUS,
              )}
              aria-label={backLabel}
            >
              <ArrowLeft className="size-5" aria-hidden />
            </button>
          )}
          <div className="min-w-0 flex-1">
            {eyebrow ? (
              <p className="truncate text-[10px] font-bold uppercase tracking-widest text-slate-400">{eyebrow}</p>
            ) : null}
            <Title className="truncate text-xl font-black uppercase italic leading-tight tracking-tighter text-white sm:text-2xl">
              {title}
            </Title>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {actions}
            {showSaved ? <SavedButton /> : null}
            <CartButton />
            <PageMenuButton />
          </div>
        </div>
      </header>

      <main className={cn("relative mx-auto w-full px-4 pb-32 pt-6", widthClass)}>{children}</main>
    </div>
  );
}

/** − 2 + with a live, named value; the bounds disable the buttons rather than wrap. */
export function QuantityStepper({
  value,
  max,
  onChange,
  label,
  disabled = false,
}: {
  value: number;
  max: number;
  onChange: (next: number) => void;
  label: string;
  disabled?: boolean;
}) {
  const btn = cn(
    "flex size-11 items-center justify-center text-slate-200 transition hover:text-primary disabled:cursor-not-allowed disabled:opacity-40",
    SHOP_FOCUS,
  );
  return (
    <div role="group" aria-label={label} className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.03]">
      <button
        type="button"
        className={cn(btn, "rounded-l-full")}
        onClick={() => onChange(value - 1)}
        disabled={disabled || value <= 1}
        aria-label={`Decrease ${label.toLowerCase()}`}
      >
        <Minus className="size-4" aria-hidden />
      </button>
      <output className="min-w-8 text-center text-sm font-semibold tabular-nums text-white" aria-live="polite">
        {value}
      </output>
      <button
        type="button"
        className={cn(btn, "rounded-r-full")}
        onClick={() => onChange(value + 1)}
        disabled={disabled || value >= max}
        aria-label={`Increase ${label.toLowerCase()}`}
      >
        <Plus className="size-4" aria-hidden />
      </button>
    </div>
  );
}

/** The shop's empty / error box: a bold line, a quiet line, one way forward. */
export function ShopNotice({
  title,
  body,
  action,
  tone = "neutral",
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  tone?: "neutral" | "warning";
}) {
  return (
    <div
      className={cn(
        "rounded-[28px] border px-5 py-10 text-center",
        tone === "warning" ? "border-amber-400/25 bg-amber-400/[0.06]" : "border-white/[0.08] bg-white/[0.02]",
      )}
    >
      <p className="text-sm font-bold text-slate-200">{title}</p>
      {body ? <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-slate-400">{body}</p> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

/** A short "test mode" line wherever money is involved, while Stripe runs on test keys. */
export function TestModeNote({ className }: { className?: string }) {
  return (
    <p className={cn("text-xs leading-relaxed text-slate-400", className)}>
      FUN Shop is in test mode: checkout uses Stripe test cards (4242 4242 4242 4242, any future date, any CVC).
      No real charges, nothing ships.
    </p>
  );
}
