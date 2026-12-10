/**
 * A guest's saved products: one small store, read with `useSyncExternalStore`
 * (useShopSaved), the same shape as the bag (cartStore.ts).
 *
 *   - A guest's saves live in localStorage under `fun_shop_saved:guest` — product ids
 *     only, nothing that names anyone — so the heart works without an account.
 *   - A member's saves are the server's (`shop_wishlist`, read through
 *     shopQueries.wishlistIds); this store holds nothing for them.
 *   - Signing in folds the guest's saves into the account (`shop_merge_wishlist`)
 *     at an idle moment; they are cleared from the device only once the server holds
 *     them, and the member's cached lists are refreshed.
 */

import { cacheInvalidate } from "../requestCache";
import { sanitizeSaved, toggleSaved } from "./saved";
import { SHOP_ME_PREFIX } from "./shopQueries";
import { mergeShopWishlist } from "./shopApi";

export type SavedSnapshot = {
  /** Null for a guest. */
  owner: string | null;
  /** A guest's saves on this device, newest first. Empty for a member. */
  ids: string[];
};

const KEY = "fun_shop_saved:guest";

function readGuest(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? sanitizeSaved(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function writeGuest(ids: string[]) {
  try {
    if (ids.length === 0) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify(ids));
  } catch {
    // Private mode or full storage: the saves still work for this visit.
  }
}

let snapshot: SavedSnapshot = { owner: null, ids: typeof localStorage === "undefined" ? [] : readGuest() };
const listeners = new Set<() => void>();
let generation = 0;

function publish(next: SavedSnapshot) {
  snapshot = next;
  for (const l of listeners) l();
}

export function subscribeSaved(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getSavedSnapshot(): SavedSnapshot {
  return snapshot;
}

if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === KEY && snapshot.owner === null) publish({ owner: null, ids: readGuest() });
  });
}

function idle(run: () => void) {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}

/** Point the store at whoever is signed in (ShopCartBinder, on every auth change). */
export function bindSavedOwner(userId: string | null): void {
  if (snapshot.owner === userId) return;
  const gen = ++generation;
  if (!userId) {
    publish({ owner: null, ids: readGuest() });
    return;
  }
  publish({ owner: userId, ids: [] });
  const pending = readGuest();
  if (pending.length === 0) return;
  idle(() => {
    void (async () => {
      const { error } = await mergeShopWishlist(pending);
      if (error) return; // offline or not deployed: they stay on the device for next time
      // Only what was merged leaves the device; anything saved since stays for next time.
      const left = readGuest().filter((id) => !pending.includes(id));
      writeGuest(left);
      cacheInvalidate(`${SHOP_ME_PREFIX}${userId}:wishlist`);
      if (gen === generation) publish({ ...snapshot });
    })();
  });
}

/** A guest's heart. Returns whether the product is now saved. */
export function toggleGuestSave(productId: string): boolean {
  const { list, saved } = toggleSaved(readGuest(), productId);
  writeGuest(list);
  if (snapshot.owner === null) publish({ owner: null, ids: list });
  return saved;
}
