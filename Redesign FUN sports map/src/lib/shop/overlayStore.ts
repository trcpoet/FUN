/**
 * The shop's two app-wide sheets — quick add (opened from any product card) and the
 * mini bag (shown after anything is added) — as one tiny store, so any page can open
 * them and one host (main.tsx) renders them. The sheets' code loads the first time
 * one opens.
 */

export type MiniBagLine = {
  slug: string;
  colorwayId: string;
  productName: string;
  colorwayName: string;
  size: string;
  imagePath: string | null;
  hex: string;
  categoryId: string;
  unitCents: number;
  compareAtCents: number | null;
  added: number;
};

export type ShopOverlayState = {
  /** A product to quick-add, opened on a color (id or name) when one was picked on the card. */
  quickAdd: { slug: string; color: string | null } | null;
  miniBag: MiniBagLine | null;
};

let state: ShopOverlayState = { quickAdd: null, miniBag: null };
const listeners = new Set<() => void>();

function set(next: ShopOverlayState) {
  state = next;
  for (const l of listeners) l();
}

export function subscribeShopOverlays(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getShopOverlays(): ShopOverlayState {
  return state;
}

export function openQuickAdd(slug: string, color: string | null = null): void {
  set({ quickAdd: { slug, color }, miniBag: null });
}

export function closeQuickAdd(): void {
  if (state.quickAdd) set({ ...state, quickAdd: null });
}

/** After an add: the quick-add sheet (if open) gives way to the mini bag. */
export function showMiniBag(line: MiniBagLine): void {
  set({ quickAdd: null, miniBag: line });
}

export function closeMiniBag(): void {
  if (state.miniBag) set({ ...state, miniBag: null });
}
