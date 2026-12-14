import type { SignInGateAction } from "../SignInGate";

/**
 * The game menu's destinations, in one list.
 *
 * The map is the world; everything else is a place you go from the Orb's menu and come back
 * from with the Map button. The menu on the map and the menu button on every other page both
 * read this list, so the two can never disagree about what exists or what it is called.
 */
export type HudItemId = "shop" | "feed" | "nearby" | "train" | "messages" | "saved" | "alerts" | "settings";

export type HudItem = {
  id: HudItemId;
  label: string;
  /** The line under the label when no live count replaces it. */
  hint: string;
  /**
   * A guest who taps this is asked to sign in at that moment, then brought back to it.
   * It stays visible: hiding it would hide what an account is for.
   */
  gate: SignInGateAction | null;
  /** Hidden from guests outright, because it only describes an account. */
  membersOnly?: boolean;
  /** Not built yet: says so instead of opening an empty screen. */
  soon?: boolean;
};

/** The big tiles, in reading order. Shop leads: it is the one people could not find. */
export const HUD_PRIMARY: readonly HudItem[] = [
  { id: "shop", label: "Shop", hint: "Gear for every sport", gate: null },
  { id: "feed", label: "Feed", hint: "Players and games", gate: "feed" },
  { id: "nearby", label: "Nearby", hint: "Courts and fields", gate: null },
  { id: "train", label: "Train", hint: "Workouts", gate: null, soon: true },
];

/** The row of small round buttons under the tiles. */
export const HUD_SECONDARY: readonly HudItem[] = [
  { id: "messages", label: "Messages", hint: "Game chats and DMs", gate: "chat" },
  { id: "saved", label: "Saved", hint: "Posts, courts, gear", gate: "save" },
  { id: "alerts", label: "Alerts", hint: "Notifications", gate: null, membersOnly: true },
  { id: "settings", label: "Settings", hint: "Account and privacy", gate: null },
];

export function hudItemsFor(isGuest: boolean): { primary: HudItem[]; secondary: HudItem[] } {
  const visible = (i: HudItem) => !(isGuest && i.membersOnly);
  return { primary: HUD_PRIMARY.filter(visible), secondary: HUD_SECONDARY.filter(visible) };
}

/** Where the menu is open: over the map, or from another page's menu button. */
export type HudSurface = "map" | "page";

export type HudAction =
  | { kind: "navigate"; to: string }
  | { kind: "gate"; action: SignInGateAction; returnTo: string }
  | { kind: "soon" }
  /** Only on the map: open the Nearby tracker in place. */
  | { kind: "openNearby" }
  /** Only on the map: open the messenger in place. */
  | { kind: "openMessages" };

/**
 * Messages live over the world, not on a page: from another page they land on the map with the
 * inbox open. Nearby has a page of its own, which the tracker's "See all" also opens.
 */
export const MAP_INBOX_PATH = "/?inbox=1";
export const NEARBY_PAGE_PATH = "/nearby";

const PATHS: Record<Exclude<HudItemId, "train">, string> = {
  shop: "/shop",
  feed: "/feed",
  nearby: NEARBY_PAGE_PATH,
  messages: MAP_INBOX_PATH,
  saved: "/feed/saved",
  alerts: "/feed?tab=notifications",
  settings: "/profile?settings=1",
};

/** What tapping a destination does, for whoever is looking, from wherever the menu is. */
export function resolveHudAction(
  id: HudItemId,
  ctx: { isGuest: boolean; surface: HudSurface },
): HudAction {
  if (id === "train") return { kind: "soon" };
  const item = [...HUD_PRIMARY, ...HUD_SECONDARY].find((i) => i.id === id);
  if (ctx.isGuest && item?.gate) return { kind: "gate", action: item.gate, returnTo: PATHS[id] };
  if (ctx.surface === "map") {
    if (id === "nearby") return { kind: "openNearby" };
    if (id === "messages") return { kind: "openMessages" };
  }
  return { kind: "navigate", to: PATHS[id] };
}

/** "9+" past nine, like every other badge in the app; nothing at zero. */
export function badgeText(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n > 9 ? "9+" : String(Math.floor(n));
}
