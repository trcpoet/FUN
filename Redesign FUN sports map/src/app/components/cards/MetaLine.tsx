import { Fragment, type ComponentType, type ReactNode } from "react";
import { cn } from "../ui/utils";

type IconType = ComponentType<{ className?: string; "aria-hidden"?: boolean | "true" | "false" }>;

/**
 * One line of card metadata: an icon and a few words in monospace.
 *
 * DevEvent sets its location, date and time lines in a monospace face under a
 * small icon — the most recognisable thing about those cards. This uses
 * Tailwind's default `font-mono` (the system's own monospace), so the look comes
 * without another font download.
 */
export function MetaLine({
  icon: Icon,
  children,
  className,
  title,
}: {
  icon: IconType;
  children: ReactNode;
  className?: string;
  /** Full text for a hover tooltip when the line truncates. */
  title?: string;
}) {
  return (
    <p className={cn("flex min-w-0 items-center gap-2 text-slate-400", className)} title={title}>
      <Icon className="size-3.5 shrink-0 text-slate-500" aria-hidden />
      <span className="min-w-0 truncate font-mono text-xs tracking-tight">{children}</span>
    </p>
  );
}

export type MetaItem = { key: string; icon: IconType; label: ReactNode };

/**
 * Several meta items on one row, split by a hairline — DevEvent's
 * "calendar date | clock time" row.
 */
export function MetaRow({ items, className }: { items: MetaItem[]; className?: string }) {
  const shown = items.filter((i) => i.label != null && i.label !== "");
  if (shown.length === 0) return null;
  return (
    <div className={cn("flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-slate-400", className)}>
      {shown.map(({ key, icon: Icon, label }, i) => (
        <Fragment key={key}>
          {i > 0 ? <span className="h-3.5 w-px shrink-0 bg-white/15" aria-hidden /> : null}
          <span className="inline-flex min-w-0 items-center gap-2">
            <Icon className="size-3.5 shrink-0 text-slate-500" aria-hidden />
            <span className="truncate font-mono text-xs tracking-tight tabular-nums">{label}</span>
          </span>
        </Fragment>
      ))}
    </div>
  );
}
