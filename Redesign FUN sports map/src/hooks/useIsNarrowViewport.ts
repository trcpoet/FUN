import { useSyncExternalStore } from "react";

/** Same breakpoint as `useIsMobile` (768px) and Tailwind's `md:`. */
const NARROW_QUERY = "(max-width: 767px)";

function subscribe(onChange: () => void) {
  const mql = window.matchMedia(NARROW_QUERY);
  mql.addEventListener("change", onChange);
  return () => mql.removeEventListener("change", onChange);
}

/**
 * Phone-width or not, known on the first render.
 *
 * `useIsMobile` starts as false and corrects itself in an effect. That is fine
 * for most callers, but the place panel picks its entrance animation on its
 * first render — a phone would start on the desktop animation and then jump —
 * and App lays out the bottom strip around the panel from the same answer.
 */
export function useIsNarrowViewport(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false,
  );
}
