import type { ComponentType, ReactNode } from "react";
import { cn } from "../ui/utils";

type IconType = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

/**
 * One fact on a detail page: an icon, the value, and an optional quieter line —
 * DevEvent's "Event Details" list (calendar, clock, pin, mode, audience), used
 * for a venue's hours and surface and a game's time and place.
 *
 * `label` names the fact for screen readers and as a small caption; `action`
 * holds a control that belongs to the fact (an edit pencil, a copy button).
 */
export function DetailRow({
  icon: Icon,
  label,
  children,
  sub,
  action,
  className,
}: {
  icon: IconType;
  label: string;
  children: ReactNode;
  sub?: ReactNode;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-start gap-3", className)}>
      <span
        className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-2 text-primary/90"
        aria-hidden
      >
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">{label}</p>
        <div className="mt-0.5 text-[15px] leading-snug text-slate-100">{children}</div>
        {sub ? <div className="mt-0.5 font-mono text-xs tracking-tight text-slate-400">{sub}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

/** A titled group of detail rows — DevEvent's `h2` + list sections. */
export function DetailSection({
  title,
  children,
  className,
  id,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <section className={cn("space-y-3", className)} aria-labelledby={id}>
      <h3 id={id} className="font-display text-lg font-bold tracking-tight text-white">
        {title}
      </h3>
      {children}
    </section>
  );
}
