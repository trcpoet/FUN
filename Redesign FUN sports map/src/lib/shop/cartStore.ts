/**
 * The bag: one small store, read with `useSyncExternalStore` (see useShopCart).
 *
 * Local-first, so adding to the bag is instant and the map's cart badge paints from
 * storage on the first frame:
 *   - a guest's bag lives in localStorage under `fun_shop_cart:guest` — nothing in it
 *     names anyone, so browsing and filling a bag never needs an account;
 *   - a member's bag is mirrored under `fun_shop_cart:<user id>` AND kept on the server
 *     (`shop_cart_items`), so it follows them to another device. Every edit is written
 *     through; a failed write puts the line back the way it was.
 *
 * Signing in folds the guest bag into the member's (`shop_merge_cart`, larger
 * quantity wins), then the server copy becomes the truth. That sync waits for an idle
 * moment: the map's first paint never waits on the shop.
 */

import { addToCart, mergeCarts, sanitizeCart, setCartQuantity, type CartItem } from "./cart";
import { fetchMyCart, mergeShopCart, setShopCartItem } from "./shopApi";

export type CartSnapshot = {
  /** Null for a guest. */
  owner: string | null;
  items: CartItem[];
  /** True once a member's bag has been reconciled with the server this session. */
  synced: boolean;
};

const STORAGE_PREFIX = "fun_shop_cart:";
const storageKey = (owner: string | null) => `${STORAGE_PREFIX}${owner ?? "guest"}`;

function readStored(owner: string | null): CartItem[] {
  try {
    const raw = localStorage.getItem(storageKey(owner));
    return raw ? sanitizeCart(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

function writeStored(owner: string | null, items: CartItem[]) {
  try {
    if (items.length === 0) localStorage.removeItem(storageKey(owner));
    else localStorage.setItem(storageKey(owner), JSON.stringify(items));
  } catch {
    // Private mode or full storage: the bag still works for this visit.
  }
}

let snapshot: CartSnapshot = {
  owner: null,
  items: typeof localStorage === "undefined" ? [] : readStored(null),
  synced: true,
};
const listeners = new Set<() => void>();
/** Lines edited while a member's first sync is in flight; the server copy must not undo them. */
const editedDuringSync = new Set<string>();
let syncGeneration = 0;

function publish(next: CartSnapshot) {
  snapshot = next;
  for (const listener of listeners) listener();
}

export function subscribeCart(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCartSnapshot(): CartSnapshot {
  return snapshot;
}

/** Another tab changed the same bag. */
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === storageKey(snapshot.owner)) publish({ ...snapshot, items: readStored(snapshot.owner) });
  });
}

function idle(run: () => void) {
  const w = window as Window & { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
  if (w.requestIdleCallback) w.requestIdleCallback(run, { timeout: 4000 });
  else window.setTimeout(run, 1500);
}

/**
 * Point the bag at whoever is signed in. Called on every auth change (ShopCartBinder).
 * Paints the right bag immediately from storage; a member's server sync follows.
 */
export function bindCartOwner(userId: string | null): void {
  if (snapshot.owner === userId) return;
  const generation = ++syncGeneration;
  editedDuringSync.clear();

  if (!userId) {
    publish({ owner: null, items: readStored(null), synced: true });
    return;
  }

  const guestItems = readStored(null);
  publish({ owner: userId, items: mergeCarts(readStored(userId), guestItems), synced: false });

  idle(() => {
    void (async () => {
      if (guestItems.length > 0) {
        const { error } = await mergeShopCart(guestItems);
        // The guest bag is cleared only once the server holds it.
        if (!error) writeStored(null, []);
      }
      const { data, error } = await fetchMyCart();
      if (generation !== syncGeneration) return; // signed out or switched meanwhile
      if (error) {
        // Offline or the shop isn't deployed: keep what is on screen; try next session.
        publish({ ...snapshot, synced: false });
        return;
      }
      let items = sanitizeCart(data.map((l) => ({ variantId: l.variant_id, quantity: l.quantity })));
      for (const id of editedDuringSync) {
        const local = snapshot.items.find((i) => i.variantId === id);
        items = local ? mergeCarts(items.filter((i) => i.variantId !== id), [local]) : items.filter((i) => i.variantId !== id);
      }
      editedDuringSync.clear();
      writeStored(userId, items);
      publish({ owner: userId, items, synced: true });
    })();
  });
}

/** Apply an edit locally, then write it through for a member. */
async function apply(next: CartItem[], variantId: string): Promise<{ error: Error | null }> {
  const owner = snapshot.owner;
  const before = snapshot.items.find((i) => i.variantId === variantId)?.quantity ?? 0;
  const after = next.find((i) => i.variantId === variantId)?.quantity ?? 0;
  if (before === after && next.length === snapshot.items.length) return { error: null };

  writeStored(owner, next);
  publish({ ...snapshot, items: next });
  if (!owner) return { error: null };
  if (!snapshot.synced) editedDuringSync.add(variantId);

  const { error } = await setShopCartItem(variantId, after);
  if (error && snapshot.owner === owner) {
    // Put the line back exactly as it was, unless something else changed it since.
    const current = snapshot.items.find((i) => i.variantId === variantId)?.quantity ?? 0;
    if (current === after) {
      const without = snapshot.items.filter((i) => i.variantId !== variantId);
      const reverted = before > 0 ? addToCart(without, variantId, before) : without;
      writeStored(owner, reverted);
      publish({ ...snapshot, items: reverted });
    }
  }
  return { error };
}

export function addCartItem(variantId: string, quantity = 1) {
  return apply(addToCart(snapshot.items, variantId, quantity), variantId);
}

export function setCartItemQuantity(variantId: string, quantity: number) {
  return apply(setCartQuantity(snapshot.items, variantId, quantity), variantId);
}

export function removeCartItem(variantId: string) {
  return apply(setCartQuantity(snapshot.items, variantId, 0), variantId);
}

/**
 * After a paid order: the server already removed these lines from the member's bag
 * (`shop_mark_order_paid`); drop them locally without another write.
 */
export function forgetPurchased(variantIds: string[]): void {
  if (variantIds.length === 0) return;
  const gone = new Set(variantIds);
  const items = snapshot.items.filter((i) => !gone.has(i.variantId));
  if (items.length === snapshot.items.length) return;
  writeStored(snapshot.owner, items);
  publish({ ...snapshot, items });
}
