/**
 * The size a shopper last put in the bag, per size system ("10" in shoes, "M" in
 * clothing), preselected on the next product in the same system when it is in
 * stock. Kept on this device only: a size says nothing about who someone is, and a
 * guest gets the same convenience as a member.
 */

import type { SizeSystemId } from "./sizeGuides";
import type { ShopVariant } from "./types";

const KEY = "fun_shop_sizes";

type Remembered = Partial<Record<SizeSystemId, string>>;

function read(): Remembered {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Remembered = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "string" && v.length > 0 && v.length <= 24) out[k as SizeSystemId] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function recallSize(system: SizeSystemId | null): string | null {
  if (!system) return null;
  return read()[system] ?? null;
}

export function rememberSize(system: SizeSystemId | null, size: string): void {
  if (!system) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...read(), [system]: size }));
  } catch {
    // Private mode or full storage: nothing to remember this visit.
  }
}

/**
 * The size to start on: the only size, when there is just one in stock; otherwise
 * the remembered size if this color has it in stock; otherwise none (the shopper picks).
 */
export function preselectSize(variants: Pick<ShopVariant, "size" | "available">[], remembered: string | null): string | null {
  if (variants.length === 1) return variants[0].available > 0 ? variants[0].size : null;
  if (!remembered) return null;
  const hit = variants.find((v) => v.size === remembered);
  return hit && hit.available > 0 ? hit.size : null;
}
