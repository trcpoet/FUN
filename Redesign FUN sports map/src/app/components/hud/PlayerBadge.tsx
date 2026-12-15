import { motion } from "motion/react";
import { UserRound } from "lucide-react";
import { useNavLoading } from "../../../hooks/useNavLoading";
import { sportEmojiFor } from "../../../lib/sportDisplay";
import { cn } from "../ui/utils";

export type PlayerBadgeProps = {
  avatarUrl: string | null;
  favoriteSport: string | null;
  isGuest: boolean;
  onOpenProfile: () => void;
  /** Warm the account screen on intent. */
  onPrefetch?: () => void;
  /** Awaited before navigating, so a slow chunk shows on the badge itself. */
  onAccountPrefetch?: () => Promise<unknown>;
};

/**
 * Bottom-left of the HUD: you. Opens Profile, which is also the sign-in screen for a guest —
 * the one place auth lives.
 */
export function PlayerBadge({
  avatarUrl,
  favoriteSport,
  isGuest,
  onOpenProfile,
  onPrefetch,
  onAccountPrefetch,
}: PlayerBadgeProps) {
  const nav = useNavLoading();
  const busy = nav.pending === "profile";
  return (
    <div className="pointer-events-auto relative">
      <motion.button
        type="button"
        whileTap={{ scale: 0.95 }}
        onClick={() => void nav.start("profile", onAccountPrefetch, onOpenProfile)}
        onPointerEnter={onPrefetch}
        onTouchStart={onPrefetch}
        aria-busy={busy}
        aria-label={isGuest ? "Sign in or create an account" : "Open your profile"}
        className={cn(
          "relative grid size-14 place-items-center overflow-hidden rounded-full sm:size-16",
          "border-2 border-primary/45 bg-surface-1 shadow-[0_12px_36px_rgba(0,0,0,0.5)]",
          "transition-[border-color,box-shadow] duration-[var(--dur-hover)] hover:border-primary/80",
          "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        )}
      >
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="size-full object-cover" />
        ) : (
          <UserRound className="size-7 text-slate-400" aria-hidden />
        )}
        {/* Doubles as the progress arc while Profile loads. */}
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 rounded-full border",
            busy ? "border-2 fun-avatar-ring-loading" : "border-primary/10",
          )}
        />
      </motion.button>
      {favoriteSport ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute -right-1 -top-1 text-xl drop-shadow-xl",
            busy && "fun-sport-badge-spinning",
          )}
        >
          {sportEmojiFor(favoriteSport)}
        </span>
      ) : null}
    </div>
  );
}
