import { supabase } from "./supabase";
import {
  venueEditErrorMessage,
  venueEditKey,
  type VenueEditField,
  type VenueEditReportReason,
  type VenueOverrideRow,
  type VenueSuggestion,
} from "./venueEditFields";

/**
 * Members suggesting venue fixes — the reads and writes. See
 * 20261210110000_venue_edit_suggestions.sql and 20261211090000_venue_edit_reports.sql
 * for the rules the server enforces.
 */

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
  return { error: error ? new Error(venueEditErrorMessage(error)) : null };
}

export async function withdrawVenueEdit(params: { venueId: string; field: VenueEditField }): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.rpc("withdraw_venue_edit", {
    p_venue_id: params.venueId,
    p_field: params.field,
  });
  return { error: error ? new Error(error.message) : null };
}

/**
 * Report a suggested value — shown or pending. Enough reports take it down
 * (max(3, its supporters)); reporting your own suggestion withdraws it instead.
 */
export async function reportVenueEdit(params: {
  venueId: string;
  field: VenueEditField;
  value: string;
  reason: VenueEditReportReason;
}): Promise<{ error: Error | null }> {
  if (!supabase) return { error: new Error("Supabase not configured") };
  const { error } = await supabase.rpc("report_venue_edit", {
    p_venue_id: params.venueId,
    p_field: params.field,
    p_value: params.value,
    p_reason: params.reason,
  });
  return { error: error ? new Error(venueEditErrorMessage(error)) : null };
}

/**
 * The values you have reported at a venue, as `venueEditKey`s — the panel says
 * "Reported" for them. RLS returns only your own rows; empty for a guest, or while
 * the table is not deployed.
 */
export async function fetchMyVenueEditReports(venueId: string): Promise<Set<string>> {
  if (!supabase) return new Set();
  const { data, error } = await supabase
    .from("venue_edit_reports")
    .select("field, value")
    .eq("venue_id", venueId);
  if (error || !Array.isArray(data)) return new Set();
  return new Set((data as { field: string; value: string }[]).map((r) => venueEditKey(r.field, r.value)));
}
