import { useEffect, useRef } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

/**
 * Accessibility wiring for a hand-rolled modal/dialog (the Radix primitives do
 * this for free; these are the custom `role="dialog"` divs).
 *
 * While `active`:
 *  - Escape calls `onClose`.
 *  - Tab / Shift+Tab are trapped within `containerRef` (wrapping around).
 *  - Focus moves into the dialog on open (first focusable, else the container).
 *  - Focus is restored to the previously-focused element on close/unmount.
 *
 * The container must be focusable as a fallback — give it `tabIndex={-1}`.
 *
 * `trapFocus: false` is for a non-modal panel — the place panel on a wide
 * screen, where the map beside it stays live. Focus still moves in on open and
 * back out on close, and Escape still closes it from the panel or the map, but
 * Tab may leave it.
 *
 * Keys pressed inside another dialog stacked on top (the sign-in sheet, a note
 * thread) belong to that dialog and are left alone, so Escape there closes it
 * rather than the panel underneath.
 */
export function useModalA11y(
  containerRef: React.RefObject<HTMLElement | null>,
  active: boolean,
  onClose: () => void,
  options: { trapFocus?: boolean } = {},
): void {
  const trapFocus = options.trapFocus ?? true;
  // Keep the latest onClose without re-running the effect (callers often pass
  // an inline fn).
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    const focusables = () =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );

    // Move focus into the dialog.
    const first = focusables()[0];
    (first ?? container).focus();

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const otherDialog = target?.closest('[role="dialog"],[role="alertdialog"]');
      if (otherDialog && otherDialog !== container && !container.contains(otherDialog)) return;

      if (e.key === "Escape") {
        if (!trapFocus) {
          // Non-modal: close from the panel or from the map, but not from some
          // other field (the map search clears itself on Escape).
          const inside = target ? container.contains(target) : false;
          const neutral = !target || target === document.body || target.tagName === "CANVAS";
          if (!inside && !neutral) return;
        }
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab" || !trapFocus) return;

      const items = focusables();
      if (items.length === 0) {
        // Nothing focusable inside — keep focus on the container.
        e.preventDefault();
        container.focus();
        return;
      }
      const firstEl = items[0];
      const lastEl = items[items.length - 1];
      const activeEl = document.activeElement as HTMLElement | null;

      if (e.shiftKey) {
        if (activeEl === firstEl || activeEl === container || !container.contains(activeEl)) {
          e.preventDefault();
          lastEl.focus();
        }
      } else if (activeEl === lastEl) {
        e.preventDefault();
        firstEl.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      // Restore focus to the trigger, if it's still in the document — unless focus
      // has already moved on. A panel that animates out is unmounted after the
      // panel replacing it has taken focus, and handing focus back to the map then
      // would pull it out of the panel the person is now using.
      const current = document.activeElement;
      const focusMovedOn =
        current != null && current !== document.body && !container.contains(current);
      if (previouslyFocused && document.contains(previouslyFocused) && !focusMovedOn) {
        previouslyFocused.focus();
      }
    };
  }, [active, containerRef, trapFocus]);
}
