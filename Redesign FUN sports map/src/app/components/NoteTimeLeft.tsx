import { useSharedNow } from "../../hooks/useSharedNow";
import { noteTimeLeftShort, type NoteTimes } from "../../lib/noteLifetime";

/**
 * "5h left" for a map note's meta line. Its own minute clock (shared with every other
 * subscriber), so a list of notes keeps counting down without re-rendering the panel
 * around it. Renders nothing when the note's time can't be read.
 */
export function NoteTimeLeft({
  note,
  separator,
  separatorClassName,
}: {
  note: NoteTimes;
  /** "flex": a "·" span for a flex row with a gap; "inline": " · " as running text. */
  separator?: "flex" | "inline";
  separatorClassName?: string;
}) {
  const nowMs = useSharedNow(60_000);
  const label = noteTimeLeftShort(note, nowMs);
  if (!label) return null;
  if (separator === "inline") return <>{` · ${label}`}</>;
  return (
    <>
      {separator === "flex" ? (
        <span aria-hidden className={separatorClassName}>
          ·
        </span>
      ) : null}
      <span>{label}</span>
    </>
  );
}
