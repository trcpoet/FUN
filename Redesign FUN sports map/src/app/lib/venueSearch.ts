import type { HotPickVenue } from "./hotPicks";
import { venueKindLabel } from "./venueCardMeta";

/** Lower-case, accents off, punctuation and OSM's `_` / `;` to spaces. */
function norm(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[_;,/.-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Does a venue answer what someone typed into Nearby's search?
 *
 * Every word has to appear somewhere in the venue's name, sport or kind, so "riverside
 * basketball" finds the courts in Riverside Park and "pickle" finds pickleball. Seven in ten
 * venues have no name, so the sport and kind ("Basketball · Pitch") carry most matches.
 */
export function venueMatchesQuery(v: Pick<HotPickVenue, "name" | "sport" | "leisure">, query: string): boolean {
  const words = norm(query).split(" ").filter(Boolean);
  if (words.length === 0) return true;
  const haystack = [norm(v.name), norm(v.sport), norm(v.leisure), norm(venueKindLabel(v))].join(" ");
  return words.every((w) => haystack.includes(w));
}
