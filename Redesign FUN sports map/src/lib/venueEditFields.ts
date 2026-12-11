/**
 * The venue facts members can fix, and how an agreed fix is laid over OpenStreetMap.
 *
 * Mirrors `normalize_venue_edit_value` in 20261210110000_venue_edit_suggestions.sql,
 * which is the rule: the server normalises and validates every suggestion. The client
 * only offers values the server will accept, and merges what members agreed on
 * (`venue_overrides`) over the OSM row it already reads. Pure, so it is tested.
 */

export type VenueEditField = "name" | "sport" | "surface" | "lit" | "opening_hours" | "website";

export const VENUE_EDIT_FIELDS: { field: VenueEditField; label: string; hint: string }[] = [
  { field: "name", label: "Name", hint: "What people call it" },
  { field: "sport", label: "Sports", hint: "What can be played here" },
  { field: "surface", label: "Surface", hint: "What you play on" },
  { field: "lit", label: "Lights", hint: "Can you play after dark?" },
  { field: "opening_hours", label: "Hours", hint: "e.g. Mo-Su 06:00-22:00" },
  { field: "website", label: "Website", hint: "e.g. cityparks.example.org/courts" },
];

/** The surfaces the server accepts, as OSM writes them. */
export const VENUE_SURFACES: { value: string; label: string }[] = [
  { value: "asphalt", label: "Asphalt" },
  { value: "concrete", label: "Concrete" },
  { value: "acrylic", label: "Acrylic (hard court)" },
  { value: "grass", label: "Grass" },
  { value: "artificial_turf", label: "Artificial turf" },
  { value: "clay", label: "Clay" },
  { value: "sand", label: "Sand" },
  { value: "wood", label: "Wood" },
  { value: "tartan", label: "Track (tartan)" },
  { value: "rubber", label: "Rubber" },
  { value: "dirt", label: "Dirt" },
  { value: "gravel", label: "Gravel" },
  { value: "paving_stones", label: "Paving stones" },
];

export type VenueOverrideRow = { field: string; value: string; supporters: number };

/** What `get_venue_suggestions` returns: counts, never who. */
export type VenueSuggestion = {
  field: VenueEditField;
  value: string;
  supporters: number;
  mine: boolean;
  shown: boolean;
};

/** A fact members changed: what it says now, how many agreed, and what OSM says. */
export type CommunityFact = { value: string; supporters: number; osm: string | null };

type Mergeable = {
  name?: string;
  sport?: string;
  surface?: string;
  lit?: string;
  opening_hours?: string;
  website?: string;
  community?: Partial<Record<VenueEditField, CommunityFact>>;
};

function isEditField(f: string): f is VenueEditField {
  return VENUE_EDIT_FIELDS.some((d) => d.field === f);
}

/**
 * The venue as members agreed it is: each overridden field replaced, and the OSM
 * original kept under `community` so the panel can say "community fix" and show
 * what the map data said.
 */
export function applyVenueOverrides<T extends Mergeable>(venue: T, overrides: VenueOverrideRow[]): T {
  if (!overrides.length) return venue;
  const out: T = { ...venue };
  const community: Partial<Record<VenueEditField, CommunityFact>> = { ...(venue.community ?? {}) };
  for (const o of overrides) {
    if (!isEditField(o.field) || !o.value) continue;
    const osm = (venue[o.field] as string | undefined)?.trim() || null;
    community[o.field] = { value: o.value, supporters: o.supporters, osm };
    (out as Record<string, unknown>)[o.field] = o.value;
  }
  out.community = community;
  return out;
}

/** Sports as the server stores them (`basketball;table_tennis`) from a set of OSM keys. */
export function joinSportKeys(keys: string[]): string {
  const seen: string[] = [];
  for (const raw of keys) {
    const k = raw.trim().toLowerCase().replace(/\s+/g, "_");
    if (k && !seen.includes(k)) seen.push(k);
  }
  return seen.slice(0, 4).join(";");
}

/** The pending alternatives for one field, best-backed first; the shown value is not "pending". */
export function pendingFor(suggestions: VenueSuggestion[], field: VenueEditField): VenueSuggestion[] {
  return suggestions
    .filter((s) => s.field === field && !s.shown)
    .sort((a, b) => b.supporters - a.supporters);
}

/** Why a member reports a fix — `report_venue_edit`'s reasons, in the order offered. */
export type VenueEditReportReason = "wrong" | "offensive" | "spam" | "other";

export const VENUE_EDIT_REPORT_REASONS: { reason: VenueEditReportReason; label: string }[] = [
  { reason: "wrong", label: "It's wrong" },
  { reason: "offensive", label: "Offensive" },
  { reason: "spam", label: "Spam" },
  { reason: "other", label: "Something else" },
];

/** One key per reported value, for "have I reported this?" lookups. */
export function venueEditKey(field: string, value: string): string {
  return `${field}\u0000${value}`;
}

/**
 * Words for what the venue-edit functions refuse (see 20261211090000_venue_edit_reports.sql
 * and 20261210110000). A refusal with a hint (`invalid_value`) reads as the hint.
 */
const VENUE_EDIT_ERRORS: Record<string, string> = {
  not_signed_in: "Sign in first.",
  venue_not_found: "This venue isn't in our map data any more.",
  too_many_suggestions: "That's 30 suggestions today — try again tomorrow.",
  too_many_reports: "That's 30 reports today — try again tomorrow.",
  invalid_field: "That can't be changed here.",
  value_rejected: "Players flagged that value — suggest a different one.",
  nothing_to_report: "Nobody suggested that, so there's nothing to report.",
};

export function venueEditErrorMessage(error: { message?: string; hint?: string | null }): string {
  const code = error.message ?? "";
  if (code === "invalid_value") return error.hint ? `${error.hint}.` : "That value isn't valid.";
  return VENUE_EDIT_ERRORS[code] ?? (code || "Something went wrong.");
}
