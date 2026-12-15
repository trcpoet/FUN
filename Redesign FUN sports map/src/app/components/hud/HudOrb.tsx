import { forwardRef } from "react";
import { motion } from "motion/react";
import { MapPin } from "lucide-react";
import { cn } from "../ui/utils";

export type HudOrbProps = {
  /** Items in the bag: a dot on the Orb's rim, so Shop shows without opening anything. */
  bagCount: number;
  /** Unread chats, counted into the Orb's label so it isn't only a colour. */
  messagesUnread?: number;
  onOpen: () => void;
  /** Warm the menu's chunk on intent (pointer enter / press). */
  onIntent?: () => void;
  open?: boolean;
  className?: string;
};

/**
 * The centre button of the map's HUD: the way into the game menu (Shop, Feed, Nearby, Train,
 * Messages, Settings). It keeps the round, glowing map-pin look of the button it replaces, so
 * the gesture people already know still works; what opens is now legible.
 */
export const HudOrb = forwardRef<HTMLButtonElement, HudOrbProps>(function HudOrb(
  { bagCount, messagesUnread = 0, onOpen, onIntent, open = false, className },
  ref,
) {
  const extras = [
    bagCount > 0 ? `${bagCount} in your bag` : null,
    messagesUnread > 0 ? `${messagesUnread} unread ${messagesUnread === 1 ? "message" : "messages"}` : null,
  ].filter(Boolean);
  const label = ["Menu", ...extras].join(", ");
  return (
    <motion.button
      ref={ref}
      type="button"
      onClick={onOpen}
      onPointerEnter={onIntent}
      onPointerDown={onIntent}
      onFocus={onIntent}
      whileTap={{ scale: 0.94 }}
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={cn(
        "pointer-events-auto relative grid size-16 place-items-center rounded-full",
        "bg-primary text-primary-foreground shadow-glow-md",
        "ring-4 ring-primary/20 transition-[box-shadow,filter] duration-[var(--dur-hover)] ease-[var(--ease-out)]",
        "hover:brightness-110 hover:shadow-glow-lg",
        "focus-visible:outline-none focus-visible:ring-[6px] focus-visible:ring-primary/50",
        className,
      )}
    >
      <MapPin className="size-7" strokeWidth={2.25} aria-hidden />
      {bagCount > 0 || messagesUnread > 0 ? (
        <span
          aria-hidden
          className="absolute right-0.5 top-0.5 size-3.5 rounded-full border-[3px] border-background bg-primary-tint"
        />
      ) : null}
    </motion.button>
  );
});
