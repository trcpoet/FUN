import { useCallback, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { LayoutGrid, MapPin } from "lucide-react";
import { useShopCartCount } from "../../../hooks/useShopCart";
import { useMyProfile } from "../../../hooks/useMyProfile";
import { prefetchChunk } from "../../../lib/staleChunk";
import { useAuth } from "../../contexts/AuthContext";
import { useUnread } from "../../contexts/UnreadContext";
import { SignInGate, type SignInGateAction } from "../SignInGate";
import { cn } from "../ui/utils";
import { LazyGameMenu, preloadGameMenu } from "./LazyGameMenu";
import { useHudNavigation } from "./useHudNavigation";

const ROUND =
  "relative grid size-11 shrink-0 place-items-center rounded-full transition-[background-color,color,border-color] duration-[var(--dur-hover)] " +
  "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95";

/**
 * A page's way back to the world: the Orb's map pin, small, top-left. One tap, always the map —
 * it replaces the globe and "Map View" buttons each page drew for itself.
 */
export function PageMapButton({
  onClick,
  label = "Back to the map",
  className,
}: {
  /** Defaults to opening the map. */
  onClick?: () => void;
  label?: string;
  className?: string;
}) {
  const navigate = useNavigate();
  return (
    <button
      type="button"
      onClick={onClick ?? (() => navigate("/"))}
      aria-label={label}
      title="Map"
      className={cn(ROUND, "border border-primary/40 bg-primary/10 text-primary hover:bg-primary hover:text-primary-foreground", className)}
    >
      <MapPin className="size-5" strokeWidth={2.25} aria-hidden />
    </button>
  );
}

/**
 * The game menu from any page: the same Shop, Feed, Nearby, Train, Messages and Settings the
 * Orb opens on the map, so moving between pillars never means going back to the map first.
 */
export function PageMenuButton({
  className,
  player,
}: {
  className?: string;
  /**
   * The page's own copy of you, when it has one (Profile). This button's profile read is its own
   * and does not hear a save made on the same page, so the page passes what it shows.
   */
  player?: { name: string | null; avatarUrl: string | null; favoriteSport: string | null };
}) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const isGuest = !user;
  const me = useMyProfile();
  const bag = useShopCartCount();
  const { total: unread } = useUnread();
  // Counts are an account's: a guest — or a sign-out racing a refresh — never shows one.
  const messages = isGuest ? 0 : unread;
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const [gate, setGate] = useState<{ action: SignInGateAction; returnTo: string } | null>(null);

  const onGate = useCallback((action: SignInGateAction, returnTo: string) => setGate({ action, returnTo }), []);
  const onSelect = useHudNavigation({ surface: "page", isGuest, onGate });
  const dot = bag > 0 || messages > 0;
  const extras = [bag > 0 ? `${bag} in your bag` : null, messages > 0 ? `${messages} unread` : null].filter(Boolean);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(true)}
        onPointerEnter={() => prefetchChunk(preloadGameMenu)}
        onFocus={() => prefetchChunk(preloadGameMenu)}
        aria-label={["Menu", ...extras].join(", ")}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="Menu"
        className={cn(ROUND, "border border-white/10 bg-white/[0.04] text-foreground hover:border-primary/40 hover:text-primary", className)}
      >
        <LayoutGrid className="size-5" aria-hidden />
        {dot ? (
          <span aria-hidden className="absolute right-0 top-0 size-3 rounded-full border-2 border-background bg-primary" />
        ) : null}
      </button>
      <LazyGameMenu
        open={open}
        onOpenChange={setOpen}
        isGuest={isGuest}
        player={player ?? { name: me.displayName, avatarUrl: me.avatarUrl, favoriteSport: me.athleteProfile.favoriteSport ?? null }}
        counts={{ bag, messages, alerts: 0 }}
        onSelect={onSelect}
        onOpenProfile={() => navigate("/profile")}
        returnFocusRef={buttonRef}
      />
      <SignInGate action={gate?.action ?? null} returnTo={gate?.returnTo} onClose={() => setGate(null)} />
    </>
  );
}
