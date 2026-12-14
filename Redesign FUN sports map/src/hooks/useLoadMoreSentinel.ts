import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Infinite scroll without a library: put the returned ref on an element after the list, and
 * `onMore` runs when it comes within `rootMargin` of the viewport — before the reader reaches
 * the end, so the next page is usually there when they do.
 *
 * Fires once per entry; `enabled = false` (nothing more to load, or a load in flight) stops it.
 * Pass the list's length as `resetKey`: observing again after each page reports the sentinel
 * at once if a short page left it still in view, which an observer alone never would.
 *
 * The ref is a callback that keeps the element itself, so a sentinel that is replaced (a tab
 * switch remounts the list under it) is observed afresh rather than the detached old one.
 */
export function useLoadMoreSentinel<T extends Element = HTMLDivElement>(
  onMore: () => void,
  enabled: boolean,
  resetKey: unknown = null,
  rootMargin = "600px 0px",
): (el: T | null) => void {
  const [el, setEl] = useState<T | null>(null);
  const onMoreRef = useRef(onMore);
  onMoreRef.current = onMore;

  useEffect(() => {
    if (!el || !enabled || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onMoreRef.current();
      },
      { rootMargin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [el, enabled, rootMargin, resetKey]);

  return useCallback((node: T | null) => setEl(node), []);
}
