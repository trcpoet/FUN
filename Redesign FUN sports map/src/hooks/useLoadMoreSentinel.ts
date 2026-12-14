import { useEffect, useRef } from "react";

/**
 * Infinite scroll without a library: put the returned ref on an element after the list, and
 * `onMore` runs when it comes within `rootMargin` of the viewport — before the reader reaches
 * the end, so the next page is usually there when they do.
 *
 * Fires once per entry; `enabled = false` (nothing more to load, or a load in flight) stops it.
 * Pass the list's length as `resetKey`: observing again after each page reports the sentinel
 * at once if a short page left it still in view, which an observer alone never would.
 */
export function useLoadMoreSentinel<T extends Element = HTMLDivElement>(
  onMore: () => void,
  enabled: boolean,
  resetKey: unknown = null,
  rootMargin = "600px 0px",
) {
  const ref = useRef<T | null>(null);
  const onMoreRef = useRef(onMore);
  onMoreRef.current = onMore;

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onMoreRef.current();
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [enabled, rootMargin, resetKey]);

  return ref;
}
