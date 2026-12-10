import { resolveCatalogSport, type SportCategory } from "../../lib/sportsCatalog";

/**
 * The colour of a sport, as a Tailwind gradient — the poster a card falls back to
 * when it has neither a photo nor a satellite snapshot (no Mapbox token, or the
 * image failed).
 *
 * The named sports keep the gradients the map's game card has always used, so a
 * basketball game looks the same colour everywhere. Everything else in the
 * catalog takes its category's colour rather than one grey for all of them.
 *
 * Class names are written out in full: Tailwind finds them by scanning source.
 */
const BY_SPORT: Record<string, string> = {
  soccer: "from-emerald-600 to-green-800",
  football: "from-amber-600 to-orange-800",
  basketball: "from-orange-500 to-red-700",
  tennis: "from-yellow-500 to-lime-700",
  volleyball: "from-blue-500 to-indigo-700",
  baseball: "from-red-500 to-rose-800",
  hockey: "from-sky-500 to-blue-800",
  cricket: "from-teal-500 to-cyan-800",
  rugby: "from-purple-600 to-violet-800",
  golf: "from-lime-600 to-green-700",
  pickleball: "from-lime-500 to-emerald-800",
};

const BY_CATEGORY: Record<SportCategory, string> = {
  court: "from-orange-500 to-rose-800",
  field: "from-emerald-600 to-green-900",
  fitness: "from-fuchsia-600 to-purple-900",
  combat: "from-red-600 to-rose-900",
  water: "from-sky-500 to-blue-900",
  wheels: "from-amber-500 to-orange-800",
  ice: "from-cyan-400 to-sky-800",
  target: "from-yellow-500 to-amber-800",
  climb: "from-stone-500 to-stone-800",
  adventure: "from-teal-600 to-emerald-900",
  mind: "from-indigo-500 to-violet-900",
};

const DEFAULT_GRADIENT = "from-slate-600 to-slate-900";

/** `bg-gradient-to-br` stops for a sport label, alias, OSM token or map suffix. */
export function sportGradientClass(sport: string | null | undefined): string {
  const raw = (sport ?? "").trim().toLowerCase();
  if (!raw) return DEFAULT_GRADIENT;
  // OSM packs several sports into one value ("basketball;volleyball"); lead with the first.
  const first = raw.split(/[;,]/)[0]!.trim();
  if (BY_SPORT[first]) return BY_SPORT[first]!;
  const def = resolveCatalogSport(first);
  if (!def) return DEFAULT_GRADIENT;
  return BY_SPORT[def.mapboxSuffix] ?? BY_CATEGORY[def.category] ?? DEFAULT_GRADIENT;
}
