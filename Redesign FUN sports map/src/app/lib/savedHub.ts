/**
 * Saved, in one place: the posts and games from the feed, the courts from Nearby and the venue
 * pages, and the gear from the shop. They were three pages that didn't know about each other —
 * a court saved on Nearby only showed up under Profile → About.
 */
export type SavedTab = "posts" | "courts" | "gear";

export const SAVED_TABS: readonly { id: SavedTab; label: string }[] = [
  { id: "posts", label: "Posts & games" },
  { id: "courts", label: "Courts" },
  { id: "gear", label: "Gear" },
];

/** `?tab=` → a tab; anything else is the first. */
export function parseSavedTab(value: string | null): SavedTab {
  return SAVED_TABS.find((t) => t.id === value)?.id ?? "posts";
}

type SavedRow = { item_kind: string; item_id: string; saved_at: string };

const sameRow = (a: SavedRow, b: SavedRow) => a.item_kind === b.item_kind && a.item_id === b.item_id;

/** Newest save first, then by id — the order `get_my_saved_feed` pages in. */
function before(a: SavedRow, b: SavedRow): boolean {
  if (a.saved_at !== b.saved_at) return a.saved_at > b.saved_at;
  return a.item_id > b.item_id;
}

/**
 * Put back one tile whose removal failed, where it belongs in the list as it is *now*.
 *
 * Restoring the snapshot taken before the removal would also undo every other removal that
 * succeeded meanwhile, and drop pages that arrived — so a tile that is no longer saved would
 * come back, and its bookmark would save it again.
 */
export function restoreSavedRow<T extends SavedRow>(list: readonly T[], row: T): T[] {
  if (list.some((x) => sameRow(x, row))) return [...list];
  const at = list.findIndex((x) => before(row, x));
  return at === -1 ? [...list, row] : [...list.slice(0, at), row, ...list.slice(at)];
}
