import { useEffect, useState } from "react";
import { nextNoteExpiryMs } from "../lib/noteLifetime";

/**
 * A clock that ticks only when one of these notes reaches its 72 hours — the moment a
 * list of them needs filtering again (`withoutExpiredNotes`). The map shell holds the
 * notes, and a minute-by-minute clock there would re-render all of it for nothing.
 *
 * Between ticks it returns the time of the last one. That can only lag behind, so a
 * note the server just sent (live when it was sent) is never hidden early.
 */
export function useNoteExpiryClock(createdAts: Iterable<string | null | undefined>): number {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const next = nextNoteExpiryMs(createdAts, nowMs);
  useEffect(() => {
    if (next == null) return;
    const t = window.setTimeout(() => setNowMs(Date.now()), Math.max(0, next - Date.now()) + 250);
    return () => window.clearTimeout(t);
  }, [next]);
  return nowMs;
}
