import type { ReactNode } from "react";
import { cn } from "../ui/utils";

/**
 * A tag — DevEvent's `.pill` (a quiet dark chip, small text, square-ish corners),
 * on FUN's surface tier. For facts like "Lit" or "Hard court", not for actions.
 */
export function Pill({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-3 py-1.5 text-xs text-slate-200",
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * A pill you can press — the filter row on the venues page, the sport picker in
 * the create panel. Pressed state is announced, not just coloured.
 */
export function TogglePill({
  pressed,
  onClick,
  children,
  className,
}: {
  pressed: boolean;
  onClick: () => void;
  children: ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        pressed
          ? "bg-primary text-primary-foreground"
          : "bg-surface-2 text-slate-200 hover:bg-surface-3",
        className,
      )}
    >
      {children}
    </button>
  );
}
