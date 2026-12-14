/** Rows in the shape of the tracker's list, while its code or its venues are on the way. */
export function NearbySkeleton() {
  return (
    <ul aria-label="Loading venues" className="space-y-2 p-2">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className="flex items-center gap-3">
          <span className="size-14 animate-pulse rounded-xl bg-white/[0.06]" />
          <span className="h-4 flex-1 animate-pulse rounded bg-white/[0.06]" />
        </li>
      ))}
    </ul>
  );
}
