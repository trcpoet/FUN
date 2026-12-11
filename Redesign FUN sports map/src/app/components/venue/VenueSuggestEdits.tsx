import { useCallback, useEffect, useState } from "react";
import { Check, Flag, Loader2, Pencil, Users, X } from "lucide-react";
import { toast } from "sonner";
import type { VenueSelection } from "../mapboxMapTypes";
import {
  fetchMyVenueEditReports,
  getVenueSuggestions,
  reportVenueEdit,
  suggestVenueEdit,
  withdrawVenueEdit,
} from "../../../lib/api";
import {
  VENUE_EDIT_FIELDS,
  VENUE_EDIT_REPORT_REASONS,
  VENUE_SURFACES,
  joinSportKeys,
  pendingFor,
  venueEditKey,
  type VenueEditField,
  type VenueEditReportReason,
  type VenueSuggestion,
} from "../../../lib/venueEditFields";
import { SPORTS_CATALOG } from "../../../lib/sportsCatalog";
import { formatOpeningHours } from "../../lib/openingHours";
import { DetailSection } from "../cards/DetailRow";
import { TogglePill } from "../cards/Pill";
import { Input } from "../ui/input";
import { cn } from "../ui/utils";

/** `table_tennis` → "Table Tennis". */
function readableOsm(s: string): string {
  return s
    .replace(/[_;,]+/g, " ")
    .trim()
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** A sport's OSM key — what the venue data and the server store. */
function osmKey(s: (typeof SPORTS_CATALOG)[number]): string {
  return s.osmSport?.[0] ?? s.mapboxSuffix;
}

/** How a stored value reads in the panel. */
function display(field: VenueEditField, value: string | null | undefined): string | null {
  const v = value?.trim();
  if (!v) return null;
  if (field === "sport") return v.split(";").map((t) => readableOsm(t)).join(", ");
  if (field === "surface") return VENUE_SURFACES.find((s) => s.value === v)?.label ?? readableOsm(v);
  if (field === "lit") return v === "yes" ? "Lit at night" : v === "no" ? "No lights" : readableOsm(v);
  if (field === "opening_hours") return formatOpeningHours(v) ?? v;
  if (field === "website") return v.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return v;
}

function currentValue(venue: VenueSelection, field: VenueEditField): string | null {
  const raw = venue[field];
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

/**
 * "Suggest an edit", the way Google Maps does it — for the facts that come from
 * OpenStreetMap and are often wrong or missing.
 *
 * A suggestion shows once a second member agrees with it (suggesting the same value
 * is how you agree); until then it is listed under the fact with an Agree button.
 * Members never see who suggested what, only how many. Guests see the facts and
 * are asked for an account when they tap Edit.
 *
 * Any fix — shown or still pending — can be reported (wrong, offensive, spam): enough
 * reports take it down everywhere and it can't be suggested again
 * (20261211090000_venue_edit_reports.sql).
 */
export function VenueSuggestEdits({
  venue,
  isMember,
  ensureSession,
  onChanged,
}: {
  venue: VenueSelection;
  isMember: boolean;
  /** Opens the sign-in sheet for a guest; resolves true once there is a session. */
  ensureSession?: () => Promise<boolean>;
  /** A suggestion may have changed what the venue shows — reload it. */
  onChanged: () => void;
}) {
  const [suggestions, setSuggestions] = useState<VenueSuggestion[]>([]);
  const [editing, setEditing] = useState<VenueEditField | null>(null);
  const [draft, setDraft] = useState("");
  const [draftSports, setDraftSports] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  /** The values you've reported here (`venueEditKey`s), so they read "Reported". */
  const [reported, setReported] = useState<Set<string>>(new Set());
  /** The value whose "why are you reporting this?" row is open. */
  const [reporting, setReporting] = useState<{ field: VenueEditField; value: string } | null>(null);

  const load = useCallback(async () => {
    if (!isMember) {
      setSuggestions([]);
      setReported(new Set());
      return;
    }
    const [{ data }, mine] = await Promise.all([getVenueSuggestions(venue.id), fetchMyVenueEditReports(venue.id)]);
    setSuggestions(data);
    setReported(mine);
  }, [isMember, venue.id]);

  useEffect(() => {
    setEditing(null);
    setReporting(null);
    void load();
  }, [load]);

  const startReport = async (field: VenueEditField, value: string) => {
    if (ensureSession && !(await ensureSession())) return;
    setEditing(null);
    setReporting({ field, value });
  };

  const sendReport = async (reason: VenueEditReportReason) => {
    if (busy || !reporting) return;
    setBusy(true);
    const { field, value } = reporting;
    const { error } = await reportVenueEdit({ venueId: venue.id, field, value, reason });
    setBusy(false);
    if (error) {
      toast.error("Couldn't report that", { description: error.message });
      return;
    }
    setReporting(null);
    setReported((prev) => new Set(prev).add(venueEditKey(field, value)));
    toast.success("Reported — thanks", { description: "It comes down if other players agree." });
    await load();
    // A report can take the shown value down; read the venue again either way.
    onChanged();
  };

  const startEdit = async (field: VenueEditField) => {
    if (ensureSession && !(await ensureSession())) return;
    const now = currentValue(venue, field);
    setEditing(field);
    setDraft(field === "website" ? display("website", now) ?? "" : now ?? "");
    setDraftSports(field === "sport" && now ? now.split(";").map((t) => t.trim()).filter(Boolean) : []);
  };

  const submit = async (field: VenueEditField, value: string) => {
    if (busy || !value.trim()) return;
    setBusy(true);
    const { error } = await suggestVenueEdit({ venueId: venue.id, field, value });
    if (error) {
      setBusy(false);
      toast.error("Couldn't send that", { description: error.message });
      return;
    }
    const { data } = await getVenueSuggestions(venue.id);
    setSuggestions(data);
    setBusy(false);
    setEditing(null);
    const nowShown = data.some((s) => s.field === field && s.mine && s.shown);
    if (nowShown) {
      toast.success("Fixed — thanks", { description: "Another player agreed, so it's on the map now." });
      onChanged();
    } else {
      toast.success("Thanks — suggestion sent", { description: "It shows once another player agrees." });
    }
  };

  const withdraw = async (field: VenueEditField, wasShown: boolean) => {
    if (busy) return;
    setBusy(true);
    const { error } = await withdrawVenueEdit({ venueId: venue.id, field });
    setBusy(false);
    if (error) {
      toast.error("Couldn't withdraw that", { description: error.message });
      return;
    }
    await load();
    if (wasShown) onChanged();
  };

  return (
    <DetailSection title="Suggest an edit" id="venue-suggest-heading">
      <p className="text-sm leading-relaxed text-slate-400">
        Something wrong or missing? Suggest a fix — it shows once another player agrees. Nobody sees who
        suggested what.
      </p>

      <ul className="divide-y divide-white/[0.06] rounded-xl bg-surface-1">
        {VENUE_EDIT_FIELDS.map(({ field, label, hint }) => {
          const value = currentValue(venue, field);
          const community = venue.community?.[field];
          const pending = pendingFor(suggestions, field);
          const myShown = suggestions.find((s) => s.field === field && s.shown && s.mine);
          const isEditing = editing === field;
          return (
            <li key={field} className="px-4 py-3">
              <div className="flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">{label}</p>
                  <p className={cn("mt-0.5 break-words text-[15px]", value ? "text-slate-100" : "text-slate-400")}>
                    {display(field, value) ?? "Not listed"}
                  </p>
                  {community ? (
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400">
                      <span className="inline-flex items-center gap-1 rounded-md bg-primary/15 px-2 py-0.5 font-semibold text-primary">
                        <Users className="size-3" aria-hidden />
                        Community fix · {community.supporters}
                      </span>
                      <span className="font-mono tracking-tight">
                        map data: {display(field, community.osm) ?? "not listed"}
                      </span>
                      {myShown ? null : reported.has(venueEditKey(field, community.value)) ? (
                        <span className="text-slate-400">· Reported</span>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void startReport(field, community.value)}
                          aria-label={`Report the ${label.toLowerCase()} fix`}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold text-slate-300 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                        >
                          <Flag className="size-3" aria-hidden />
                          Report
                        </button>
                      )}
                    </p>
                  ) : null}
                </div>
                {!isEditing ? (
                  <button
                    type="button"
                    onClick={() => void startEdit(field)}
                    className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-2 text-slate-200 transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    aria-label={`Suggest a ${label.toLowerCase()}`}
                  >
                    <Pencil className="size-4" aria-hidden />
                  </button>
                ) : null}
              </div>

              {/* What others have suggested and is not showing yet. */}
              {pending.length > 0 || myShown ? (
                <ul className="mt-2 space-y-1.5">
                  {myShown ? (
                    <li className="flex items-center justify-between gap-2 text-xs text-slate-400">
                      <span>You agreed with what it says now.</span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void withdraw(field, true)}
                        className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-slate-300 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                      >
                        Withdraw
                      </button>
                    </li>
                  ) : null}
                  {pending.map((s) => (
                    <li key={s.value} className="flex items-center justify-between gap-2 rounded-lg bg-surface-2 px-3 py-2">
                      <span className="min-w-0 text-sm text-slate-200">
                        <span className="break-words">“{display(field, s.value)}”</span>
                        <span className="ml-1.5 font-mono text-xs tracking-tight text-slate-400">
                          · {s.supporters} {s.supporters === 1 ? "player" : "players"}
                          {s.mine ? " · yours" : ""}
                        </span>
                      </span>
                      {s.mine ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void withdraw(field, false)}
                          className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-slate-300 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                        >
                          Withdraw
                        </button>
                      ) : (
                        <span className="flex shrink-0 items-center gap-1">
                          {reported.has(venueEditKey(field, s.value)) ? (
                            <span className="px-1 text-xs text-slate-400">Reported</span>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void startReport(field, s.value)}
                              aria-label={`Report “${display(field, s.value)}”`}
                              title="Report"
                              className="inline-flex size-7 items-center justify-center rounded-full text-slate-400 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                            >
                              <Flag className="size-3.5" aria-hidden />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy}
                            onClick={async () => {
                              if (ensureSession && !(await ensureSession())) return;
                              void submit(field, s.value);
                            }}
                            className="inline-flex items-center gap-1 rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                          >
                            <Check className="size-3.5" aria-hidden />
                            Agree
                          </button>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}

              {reporting?.field === field ? (
                <div
                  role="group"
                  aria-label={`Why report “${display(field, reporting.value)}”?`}
                  className="mt-2 flex flex-wrap items-center gap-1.5 rounded-lg bg-surface-2 px-3 py-2"
                >
                  <span className="mr-1 text-xs text-slate-400">Why report it?</span>
                  {VENUE_EDIT_REPORT_REASONS.map(({ reason, label: reasonLabel }) => (
                    <button
                      key={reason}
                      type="button"
                      disabled={busy}
                      onClick={() => void sendReport(reason)}
                      className="rounded-full bg-surface-3 px-3 py-1 text-xs font-semibold text-slate-100 hover:bg-white/[0.12] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      {reasonLabel}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setReporting(null)}
                    className="rounded-full px-3 py-1 text-xs font-semibold text-slate-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  >
                    Cancel
                  </button>
                </div>
              ) : null}

              {isEditing ? (
                <form
                  className="mt-3 space-y-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const value = field === "sport" ? joinSportKeys(draftSports) : draft;
                    void submit(field, value);
                  }}
                >
                  {field === "lit" ? (
                    <div className="flex gap-2" role="group" aria-label="Lights">
                      <TogglePill pressed={draft === "yes"} onClick={() => setDraft("yes")}>
                        Lit at night
                      </TogglePill>
                      <TogglePill pressed={draft === "no"} onClick={() => setDraft("no")}>
                        No lights
                      </TogglePill>
                    </div>
                  ) : field === "surface" ? (
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Surface">
                      {VENUE_SURFACES.map((s) => (
                        <TogglePill key={s.value} pressed={draft === s.value} onClick={() => setDraft(s.value)}>
                          {s.label}
                        </TogglePill>
                      ))}
                    </div>
                  ) : field === "sport" ? (
                    <div className="flex flex-wrap gap-2" role="group" aria-label="Sports (up to 4)">
                      {SPORTS_CATALOG.filter((s) => s.popular || draftSports.includes(osmKey(s))).map((s) => {
                        const key = osmKey(s);
                        const on = draftSports.includes(key);
                        return (
                          <TogglePill
                            key={s.id}
                            pressed={on}
                            onClick={() =>
                              setDraftSports((prev) =>
                                on ? prev.filter((k) => k !== key) : prev.length >= 4 ? prev : [...prev, key],
                              )
                            }
                          >
                            <span aria-hidden>{s.emoji}</span>
                            {s.id}
                          </TogglePill>
                        );
                      })}
                    </div>
                  ) : (
                    <Input
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      placeholder={hint}
                      aria-label={label}
                      autoFocus
                      maxLength={field === "website" ? 200 : field === "name" ? 80 : 120}
                      className="h-10 rounded-xl border-white/10 bg-surface-2 text-[15px] text-slate-100 placeholder:text-slate-500"
                    />
                  )}
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(null)}
                      className="inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-sm font-semibold text-slate-300 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      <X className="size-4" aria-hidden />
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={busy || (field === "sport" ? draftSports.length === 0 : !draft.trim())}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary-container disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                    >
                      {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
                      Suggest
                    </button>
                  </div>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
    </DetailSection>
  );
}
