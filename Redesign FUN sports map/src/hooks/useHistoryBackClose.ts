import { useEffect, useRef } from "react";

/**
 * Let the browser's Back button close a full-screen panel.
 *
 * On a phone the place panel covers the whole screen, so it reads as a page —
 * and Back on a page is expected to go back to where you were, here the map.
 * Without this, Back would leave the map route altogether.
 *
 * One history entry stands for "a panel is open", however many panels replace
 * each other while it is (venue → create game → back to the venue): a panel that
 * opens in the same tick another closes inherits the entry instead of popping and
 * pushing, which would race — `history.back()` is asynchronous, `pushState` is not,
 * and the queued Back would land on the new panel's entry and close it.
 *
 * The entry is only popped when it is still on top. If the panel unmounted
 * because the app navigated somewhere (a profile link), the router's own entry is
 * on top, and popping would yank the person back to the map.
 */

const STATE_KEY = "funPanelEntry";

let entryId: string | null = null;
let closeCurrent: (() => void) | null = null;
let releaseTimer: number | null = null;
let ignoreNextPop = false;
let listening = false;

function onPopState() {
  if (ignoreNextPop) {
    ignoreNextPop = false;
    return;
  }
  if (!entryId) return;
  // Back took our entry off the stack: the panel goes with it.
  entryId = null;
  const close = closeCurrent;
  closeCurrent = null;
  close?.();
}

function ensureListener() {
  if (listening || typeof window === "undefined") return;
  window.addEventListener("popstate", onPopState);
  listening = true;
}

export function useHistoryBackClose(active: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!active || typeof window === "undefined") return;
    ensureListener();

    const close = () => onCloseRef.current();
    closeCurrent = close;

    if (releaseTimer != null) {
      // Another panel closed a moment ago: keep its entry rather than pop and push.
      window.clearTimeout(releaseTimer);
      releaseTimer = null;
    }
    if (!entryId) {
      entryId = Math.random().toString(36).slice(2);
      // Keep whatever the router stored on the current entry; add our marker.
      const prev = (window.history.state ?? {}) as Record<string, unknown>;
      window.history.pushState({ ...prev, [STATE_KEY]: entryId }, "");
    }

    return () => {
      if (closeCurrent === close) closeCurrent = null;
      if (releaseTimer != null) window.clearTimeout(releaseTimer);
      releaseTimer = window.setTimeout(() => {
        releaseTimer = null;
        if (!entryId || closeCurrent) return;
        const onTop = (window.history.state as Record<string, unknown> | null)?.[STATE_KEY] === entryId;
        entryId = null;
        if (onTop) {
          ignoreNextPop = true;
          window.history.back();
        }
      }, 0);
    };
  }, [active]);
}
