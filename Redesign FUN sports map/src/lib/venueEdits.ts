import { supabase } from "./supabase";
import type { VenueEditField, VenueOverrideRow, VenueSuggestion } from "./venueEditFields";

/**
 * Members suggesting venue fixes — the reads and writes. See
 * 20261210110000_venue_edit_suggestions.sql for the rules the server enforces.
 */

/** Words for what `suggest_venue_edit` refuses. Its hints carry the specifics. */
const SUGGEST_ERRORS: Record<string, string> = {
  not_signed_in: "Sign in to suggest a fix.",
  venue_not_found: "This venue isn't in our map data any more.",
  too_many_suggestions: "That's 30 suggestions today — try again tomorrow.",
  invalid_field: "That can't be changed here.",
};

/**
 * What members agreed on for a venue. Public — no user ids — so guests get the
 * corrected name and hours too. Empty when nothing was agreed, or when the table
 * is not deployed yet (the venue then reads exactly as OSM has it).
 */
export async function fetchVenueOverrides(venueId: string): Promise<VenueOverrideRow[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from("venue_overrides")
    .select("field, value, supporters")
    .eq("venue_id", venueId);
  if (error || !Array.isArray(data)) return [];
  return data as VenueOverrideRow[];
}

/** Every suggestion for a venue, as counts. Members only. */
export async function getVenueSuggestions(venueId: string): Promise<{ data: VenueSuggestion[]; error: Error | null }> {
  if (!supabase) return { data: [], error: new Error("Supabase not configured") };
  const { data, error } = await supabase.rpc("get_venue_suggestions", { p_venue_id: venueId });
  if (error) return { data: [], error: new Error(error.message) };
  return { data: (data as VenueSuggestion[]) ?? [], error: null };
}

/** Suggest a value — or agree with one, by suggesting the same value. */
export async function suggestVenueEdit(params: {
  venueId: string;
  field: VenueEditField;
  value: string;
}): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.rpc("suggest_venue_edit", {
    p_venue_id: params.venueId,
    p_field: params.field,
    p_value: params.value,
  });
  if (!error) return { error: null };
  if (error.message === "invalid_value") return { error: new Error(error.hint ? `${error.hint}.` : "That value isn't valid.") };
  return { error: new Error(SUGGEST_ERRORS[error.message] ?? error.message) };
}

export async function withdrawVenueEdit(params: { venueId: string; field: VenueEditField }): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.rpc("withdraw_venue_edit", {
    p_venue_id: params.venueId,
    p_field: params.field,
  });
  return { error: error ? new Error(error.message) : null };
}
