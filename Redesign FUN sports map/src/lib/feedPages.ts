import type { GlobalNetworkItem } from "./api";

/** The identity of a post across pages: kind and id (a game and a note may share neither). */
export function feedItemKey(row: GlobalNetworkItem): string {
  return row.type === "media" ? `media:${row.item.id}` : `${row.item.kind}:${row.item.id}`;
}

/**
 * The first page followed by the pages the scroll fetched, each post once.
 *
 * A post can show up twice when something new arrives between two reads and pushes the rest
 * down a slot; the first copy wins, since it is the one already on screen.
 */
export function mergeFeedPages(first: readonly GlobalNetworkItem[], more: readonly GlobalNetworkItem[]): GlobalNetworkItem[] {
  const seen = new Set<string>();
  const out: GlobalNetworkItem[] = [];
  for (const row of [...first, ...more]) {
    const key = feedItemKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(row);
  }
  return out;
}
