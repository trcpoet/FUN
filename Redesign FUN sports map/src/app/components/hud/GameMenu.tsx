import type React from "react";
import { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { motion, useReducedMotion } from "motion/react";
import {
  Bell,
  Bookmark,
  ChevronRight,
  Dumbbell,
  MapPin,
  MessageCircle,
  Rss,
  Settings,
  ShoppingBag,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ArtSpec } from "../../../lib/shop/art";
import { ProductIllustration } from "../shop/art/ProductIllustration";
import { cn } from "../ui/utils";
import { HUD_PRIMARY, HUD_SECONDARY, badgeText, hudItemsFor, type HudItem, type HudItemId } from "./hudNav";

const isSoon = (id: HudItemId) => [...HUD_PRIMARY, ...HUD_SECONDARY].some((i) => i.id === id && i.soon);

export type GameMenuCounts = {
  bag: number;
  messages: number;
  alerts: number;
  /** Known only on the map, where the tracker has them. */
  nearbyLive?: number;
};

export type GameMenuProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isGuest: boolean;
  player: { name: string | null; avatarUrl: string | null; favoriteSport: string | null };
  counts: GameMenuCounts;
  onSelect: (id: HudItemId) => void;
  onOpenProfile: () => void;
  /** Warm a destination's chunk when the pointer reaches its tile. */
  onIntent?: (id: HudItemId) => void;
  /** Where focus goes when the menu closes without navigating: the button that opened it. */
  returnFocusRef?: React.RefObject<HTMLElement | null>;
};

const ICONS: Record<HudItemId, LucideIcon> = {
  shop: ShoppingBag,
  feed: Rss,
  nearby: MapPin,
  train: Dumbbell,
  messages: MessageCircle,
  saved: Bookmark,
  alerts: Bell,
  settings: Settings,
};

/** The Shop tile's art: gear for the sport you play, drawn by the shop's own illustrator. */
const SHOP_ART: Record<string, [ArtSpec, ArtSpec]> = {
  basketball: [
    { kind: "sneaker-high", p: "#e6ecf7", a: "#00c8d4", t: "#101728" },
    { kind: "basketball", p: "#e8833a", a: "#3a1d0c", t: "#3a1d0c" },
  ],
  soccer: [
    { kind: "cleat", p: "#e6ecf7", a: "#00c8d4", t: "#101728" },
    { kind: "soccer-ball", p: "#f4f6fb", a: "#101728", t: "#101728" },
  ],
  tennis: [
    { kind: "racket", p: "#00c8d4", a: "#e6ecf7", t: "#101728" },
    { kind: "ball-can", p: "#d8f25a", a: "#101728", t: "#e6ecf7" },
  ],
  pickleball: [
    { kind: "paddles", p: "#00c8d4", a: "#e6ecf7", t: "#101728" },
    { kind: "ball-can", p: "#d8f25a", a: "#101728", t: "#e6ecf7" },
  ],
  volleyball: [
    { kind: "sneaker-low", p: "#e6ecf7", a: "#00c8d4", t: "#101728" },
    { kind: "volleyball", p: "#f4f6fb", a: "#00c8d4", t: "#101728" },
  ],
  running: [
    { kind: "runner", p: "#e6ecf7", a: "#00c8d4", t: "#101728" },
    { kind: "bottle", p: "#00c8d4", a: "#e6ecf7", t: "#101728" },
  ],
};
const DEFAULT_ART: [ArtSpec, ArtSpec] = [
  { kind: "sneaker-low", p: "#e6ecf7", a: "#00c8d4", t: "#101728" },
  { kind: "duffel", p: "#00c8d4", a: "#e6ecf7", t: "#101728" },
];

function artFor(sport: string | null): [ArtSpec, ArtSpec] {
  const key = (sport ?? "").trim().toLowerCase();
  // Own keys only: a stored sport like "constructor" must not reach Object.prototype.
  return Object.prototype.hasOwnProperty.call(SHOP_ART, key) ? SHOP_ART[key]! : DEFAULT_ART;
}

function sportWord(sport: string | null): string | null {
  const s = sport?.trim();
  return s ? s.charAt(0).toUpperCase() + s.slice(1).toLowerCase() : null;
}

/**
 * The game menu: what the Orb opens. Over the map it is the way to every other place in the
 * app; from a page's menu button it is the same list, so the two never disagree.
 *
 * Shop leads as the largest tile — it is the one nobody could find behind the old fan. The
 * menu opening is the HUD's one animated moment; with reduced motion it only fades.
 */
export default function GameMenu({
  open,
  onOpenChange,
  isGuest,
  player,
  counts,
  onSelect,
  onOpenProfile,
  onIntent,
  returnFocusRef,
}: GameMenuProps) {
  const reduce = useReducedMotion();
  const { primary, secondary } = hudItemsFor(isGuest);
  const [shop, ...tiles] = primary;
  const sport = sportWord(player.favoriteSport);
  const [artA, artB] = artFor(player.favoriteSport);

  // A pick hands focus to wherever it leads (a page, the tracker, the messenger); only a plain
  // dismiss returns it to the button that opened the menu.
  const pickedRef = useRef(false);
  const pick = (id: HudItemId) => {
    // "Soon" only shows a toast — nothing else takes focus, so it goes back to the launcher.
    pickedRef.current = !isSoon(id);
    onOpenChange(false);
    onSelect(id);
  };

  const enter = (i: number) =>
    reduce
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.12 } }
      : {
          initial: { opacity: 0, y: 18, scale: 0.97 },
          animate: { opacity: 1, y: 0, scale: 1 },
          transition: { type: "spring" as const, stiffness: 420, damping: 32, delay: 0.025 * i },
        };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[75] bg-background/85 backdrop-blur-2xl data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={(e) => {
            const picked = pickedRef.current;
            pickedRef.current = false;
            e.preventDefault();
            if (!picked) returnFocusRef?.current?.focus();
          }}
          className="fixed inset-0 z-[76] flex flex-col overflow-y-auto px-4 pb-[calc(max(1.5rem,env(safe-area-inset-bottom))+6rem)] pt-[max(1.5rem,env(safe-area-inset-top))] focus:outline-none"
          // The empty space around the card is the map: tapping it closes the menu.
          onClick={(e) => {
            if (e.target === e.currentTarget) onOpenChange(false);
          }}
        >
          <Dialog.Title className="sr-only">Menu</Dialog.Title>
          <div className="mx-auto my-auto flex w-full max-w-[720px] flex-col gap-3 md:rounded-[28px] md:bg-surface-1/80 md:p-5 md:shadow-[var(--shadow-panel)]">
            <motion.button
              type="button"
              {...enter(0)}
              onClick={() => {
                pickedRef.current = true;
                onOpenChange(false);
                onOpenProfile();
              }}
              className="flex items-center gap-3 rounded-[22px] bg-surface-2/80 p-3 text-left transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50"
            >
              <span className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-full border-2 border-primary/40 bg-surface-1">
                {player.avatarUrl ? (
                  <img src={player.avatarUrl} alt="" className="size-full object-cover" />
                ) : (
                  <UserRound className="size-6 text-slate-400" aria-hidden />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-display text-lg font-bold text-foreground">
                  {isGuest ? "Play as a guest" : player.name?.trim() || "Your profile"}
                </span>
                <span className="block truncate text-sm text-muted-foreground">
                  {isGuest ? "Sign in to join games and save gear" : sport ? `${sport} · your profile` : "Your profile"}
                </span>
              </span>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
            </motion.button>

            {shop ? (
              <motion.button
                type="button"
                {...enter(1)}
                onClick={() => pick(shop.id)}
                onPointerEnter={() => onIntent?.(shop.id)}
                onFocus={() => onIntent?.(shop.id)}
                className="group relative flex min-h-36 items-stretch overflow-hidden rounded-[22px] bg-surface-2/80 p-4 text-left transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50 sm:min-h-40"
              >
                <span className="relative z-10 flex flex-col justify-between gap-3">
                  <span>
                    <span className="block font-display text-2xl font-bold text-foreground">Shop</span>
                    <span className="block text-sm text-muted-foreground">
                      {sport ? `Gear for ${sport.toLowerCase()}` : shop.hint}
                    </span>
                  </span>
                  {counts.bag > 0 ? (
                    <span className="w-fit rounded-full bg-primary px-3 py-1 font-display text-xs font-bold text-primary-foreground">
                      {counts.bag} in your bag
                    </span>
                  ) : (
                    <span className="font-display text-xs font-bold text-primary">Browse gear</span>
                  )}
                </span>
                {/* Inside the tile's edges: the drawings are 400×400 with their own margins. */}
                <span aria-hidden className="pointer-events-none absolute bottom-0 right-3 top-0 flex w-[54%] max-w-[300px] items-center justify-end">
                  <ProductIllustration spec={artB} className="absolute bottom-2 right-[44%] w-[44%] opacity-90" />
                  <ProductIllustration
                    spec={artA}
                    className="relative w-[66%] transition-transform duration-[var(--dur-panel)] ease-[var(--ease-out)] group-hover:-translate-y-1"
                  />
                </span>
              </motion.button>
            ) : null}

            <div className="grid grid-cols-3 gap-3">
              {tiles.map((item, i) => (
                <Tile
                  key={item.id}
                  item={item}
                  motionProps={enter(2 + i)}
                  counts={counts}
                  onPick={pick}
                  onIntent={onIntent}
                />
              ))}
            </div>

            <motion.div {...enter(5)} className="mx-auto grid w-full max-w-sm grid-cols-4 gap-1 pt-2">
              {secondary.map((item) => {
                const Icon = ICONS[item.id];
                const badge = item.id === "messages" ? badgeText(counts.messages) : item.id === "alerts" ? badgeText(counts.alerts) : null;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => pick(item.id)}
                    aria-label={badge ? `${item.label}, ${badge} unread` : item.label}
                    className="group flex flex-col items-center gap-1.5 rounded-2xl py-1 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50"
                  >
                    <span className="relative grid size-13 place-items-center rounded-full bg-surface-2/90 text-foreground transition-colors group-hover:bg-surface-3 group-hover:text-primary">
                      <Icon className="size-5" aria-hidden />
                      {badge ? (
                        <span className="absolute -right-1 -top-1 grid h-5 min-w-5 place-items-center rounded-full border-2 border-background bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                          {badge}
                        </span>
                      ) : null}
                    </span>
                    <span className="text-xs text-muted-foreground group-hover:text-foreground">{item.label}</span>
                  </button>
                );
              })}
            </motion.div>
          </div>

          {/* The Orb, now a close button, in the same spot the menu opened from. */}
          <Dialog.Close
            aria-label="Close menu"
            className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-1/2 grid size-16 -translate-x-1/2 place-items-center rounded-full bg-primary text-primary-foreground shadow-glow-md ring-4 ring-primary/20 transition-[filter] hover:brightness-110 focus-visible:outline-none focus-visible:ring-[6px] focus-visible:ring-primary/50"
          >
            <X className="size-7" strokeWidth={2.5} aria-hidden />
          </Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Tile({
  item,
  motionProps,
  counts,
  onPick,
  onIntent,
}: {
  item: HudItem;
  motionProps: object;
  counts: GameMenuCounts;
  onPick: (id: HudItemId) => void;
  onIntent?: (id: HudItemId) => void;
}) {
  const Icon = ICONS[item.id];
  const live = item.id === "nearby" ? counts.nearbyLive ?? 0 : 0;
  return (
    <motion.button
      type="button"
      {...motionProps}
      onClick={() => onPick(item.id)}
      onPointerEnter={() => onIntent?.(item.id)}
      onFocus={() => onIntent?.(item.id)}
      aria-label={item.soon ? `${item.label}, coming soon` : live > 0 ? `${item.label}, ${live} live` : item.label}
      className={cn(
        "flex min-h-32 flex-col justify-between rounded-[22px] bg-surface-2/80 p-3 text-left transition-colors hover:bg-surface-3",
        "focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-primary/50 sm:p-4",
        item.soon && "opacity-70",
      )}
    >
      <span className="flex items-start justify-between gap-1">
        <span className={cn("grid size-10 place-items-center rounded-xl", item.soon ? "bg-white/[0.05] text-muted-foreground" : "bg-primary/12 text-primary")}>
          <Icon className="size-5" aria-hidden />
        </span>
        {item.soon ? (
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[11px] font-bold text-muted-foreground">Soon</span>
        ) : live > 0 ? (
          <span className="rounded-full bg-alert px-2 py-0.5 text-[11px] font-bold text-alert-foreground">{live} live</span>
        ) : null}
      </span>
      <span>
        <span className="block font-display text-base font-bold text-foreground sm:text-lg">{item.label}</span>
        <span className="block text-xs leading-snug text-muted-foreground sm:text-sm">{item.hint}</span>
      </span>
    </motion.button>
  );
}
