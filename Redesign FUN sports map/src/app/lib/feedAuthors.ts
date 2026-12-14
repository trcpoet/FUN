import type { GlobalNetworkItem } from "../../lib/api";

/**
 * The profiles a stream of posts needs names for.
 *
 * Photos and reels arrive with their author already attached (`fetchFeedMediaPosts`); games,
 * notes and statuses carry only `created_by`. Sorted, so the same people make the same cache key.
 */
export function authorIdsFor(rows: readonly GlobalNetworkItem[]): string[] {
  const ids = new Set<string>();
  for (const row of rows) {
    if (row.type === "unified" && row.item.created_by) ids.add(row.item.created_by);
  }
  return [...ids].sort();
}

/** What the author did, after their name: "Maya Chen is hosting". */
export function feedPostVerb(row: GlobalNetworkItem): string {
  if (row.type === "media") return row.variant === "reel" ? "shared a reel" : "shared a photo";
  switch (row.item.kind) {
    case "game":
      return "is hosting";
    case "note":
      return "left a note";
    default:
      return "posted";
  }
}

/** Who wrote it, as `{ id, name, avatarUrl }`, whichever path the post came by. */
export function feedPostAuthor(
  row: GlobalNetworkItem,
  authors: Readonly<Record<string, { name: string | null; avatarUrl: string | null }>> | null,
): { id: string | null; name: string | null; avatarUrl: string | null } {
  if (row.type === "media") {
    return { id: row.item.user_id, name: row.item.authorName ?? null, avatarUrl: row.item.authorAvatarUrl ?? null };
  }
  const id = row.item.created_by;
  const known = id && authors ? authors[id] : undefined;
  return { id, name: known?.name ?? null, avatarUrl: known?.avatarUrl ?? null };
}
