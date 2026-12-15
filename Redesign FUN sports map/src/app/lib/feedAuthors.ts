import type { GlobalNetworkItem } from "../../lib/api";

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

/**
 * Who wrote it, whichever path the post came by: photos carry `authorName`, and every row of
 * `get_feed_page` (or the older reads' fallback) carries `author_name`.
 */
export function feedPostAuthor(row: GlobalNetworkItem): { id: string | null; name: string | null; avatarUrl: string | null } {
  if (row.type === "media") {
    return { id: row.item.user_id || null, name: row.item.authorName ?? null, avatarUrl: row.item.authorAvatarUrl ?? null };
  }
  return { id: row.item.created_by, name: row.item.author_name ?? null, avatarUrl: row.item.author_avatar_url ?? null };
}

/**
 * Only photos/reels and games can be saved — notes and statuses end on their own. And only rows
 * that say whether they are saved (`get_feed_page`): rows from the older reads mean saving is not
 * live yet, so there is no bookmark to offer.
 */
export function feedSaveTarget(row: GlobalNetworkItem): { kind: "media" | "game"; id: string; saved: boolean } | null {
  if (row.type === "media") {
    return row.item.savedByMe === undefined ? null : { kind: "media", id: row.item.id, saved: row.item.savedByMe };
  }
  if (row.item.kind === "game") {
    return row.item.saved_by_me === undefined ? null : { kind: "game", id: row.item.id, saved: row.item.saved_by_me };
  }
  return null;
}
