/**
 * A guest's saved products, as pure list operations (the store is savedStore.ts).
 * Newest first, each product once, at most MAX_SAVED — the same limit the server's
 * get_shop_cards / shop_merge_wishlist apply.
 */

export const MAX_SAVED = 100;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whatever storage held, as a clean list: strings that look like product ids, once each. */
export function sanitizeSaved(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    if (typeof v !== "string" || !UUID.test(v)) continue;
    const id = v.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
    if (out.length >= MAX_SAVED) break;
  }
  return out;
}

/** Save (to the front) or unsave. Returns the new list and whether it is now saved. */
export function toggleSaved(list: string[], productId: string): { list: string[]; saved: boolean } {
  const id = productId.toLowerCase();
  if (list.includes(id)) return { list: list.filter((x) => x !== id), saved: false };
  return { list: [id, ...list].slice(0, MAX_SAVED), saved: true };
}
