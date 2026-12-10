import { formatOpeningHours, isOpenNow } from "./openingHours";
import { formatAccess } from "./venueInfoHelpers";
import { UNNAMED_VENUE, venueActivity, type HotPickVenue } from "./hotPicks";
import { formatDistanceKm } from "./eventCardFormat";

/**
 * Everything a venue's event card says, as words — the DevEvent card's location
 * line, title and date | time row, for a place instead of an event.
 *
 * Pure, so the copy is tested rather than eyeballed: roughly seven in ten venues
 * have no OSM name, most have no hours, and the card has to read well for all of
 * them, not just the well-mapped ones.
 */

export type VenueCardChipTone = "live" | "soon" | "open" | "closed";

export type VenueCardMeta = {
  /** The venue's name, or what it is when OSM never named it ("Basketball · Pitch"). */
  title: string;
  /** What it is, when the title is a name. Null when the title already says it. */
  kind: string | null;
  /** "350 m", "1.2 km". */
  distance: string | null;
  /** The clock line: open now, closed now, the hours, or "Hours not listed". */
  hours: string;
  /** The second line: what is on here, or why it is worth the trip when nothing is. */
  activity: string;
  /** The chip on the poster: live or soon beats open/closed. Null when nothing honest to say. */
  chip: { label: string; tone: VenueCardChipTone } | null;
};

/** OSM values are snake_case and multi-valued (`sports_centre`, `basketball;soccer`) — make them readable. */
export function readableOsm(s: string): string {
  // Commas count as separators too: OSM writes multi-values both ways ("grass;dirt", "grass,dirt").
  return s
    .replace(/[_;,]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** "Basketball · Pitch" from the sport and leisure tags, or "Sports venue". */
export function venueKindLabel(v: Pick<HotPickVenue, "sport" | "leisure">): string {
  const parts = [v.sport, v.leisure].filter(Boolean) as string[];
  return parts.length ? parts.map(readableOsm).join(" · ") : "Sports venue";
}

/**
 * Place quality: the reason to go when nothing is on.
 *
 * `access` only earns a mention when it is a real constraint — "Public" is the
 * assumption every card already makes, and the raw `access=yes` tag used to print
 * as a lone "Yes".
 */
export function venueQualityLabel(v: Pick<HotPickVenue, "surface" | "access" | "lit">): string | null {
  const access = formatAccess(v.access);
  const parts = [
    v.surface ? readableOsm(v.surface) : null,
    access && access !== "Public" ? access : null,
    v.lit === "yes" ? "Lit" : null,
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

export function venueCardMeta(v: HotPickVenue, nowMs: number): VenueCardMeta {
  const kind = venueKindLabel(v);
  const unnamed = !v.name?.trim() || v.name === UNNAMED_VENUE;
  const activity = venueActivity(v.games, nowMs);
  // `null` from the parser means "we could not read these hours", which is not "closed".
  const open = isOpenNow(v.openingHours, new Date(nowMs));
  const formattedHours = v.openingHours?.trim() ? formatOpeningHours(v.openingHours) ?? v.openingHours.trim() : null;

  const hours =
    open === true ? "Open now" : open === false ? "Closed now" : formattedHours ?? "Hours not listed";

  const activityLine =
    activity.tier !== "none" && activity.headline
      ? activity.headline
      : venueQualityLabel(v) ?? (activity.upcomingCount > 0 ? `${activity.upcomingCount} coming up` : "No games on yet");

  const chip: VenueCardMeta["chip"] =
    activity.tier === "live"
      ? { label: "Live", tone: "live" }
      : activity.tier === "soon"
        ? { label: "Soon", tone: "soon" }
        : open === true
          ? { label: "Open now", tone: "open" }
          : open === false
            ? { label: "Closed", tone: "closed" }
            : null;

  return {
    title: unnamed ? kind : v.name.trim(),
    kind: unnamed ? null : kind,
    distance: formatDistanceKm(v.distanceKm),
    hours,
    activity: activityLine,
    chip,
  };
}
