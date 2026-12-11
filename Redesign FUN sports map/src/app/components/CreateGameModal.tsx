import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { format, isSameDay, startOfToday } from "date-fns";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { Calendar } from "./ui/calendar";
import {
  Trophy,
  Users,
  PenLine,
  MapPin,
  Clock,
  Search,
  AlignLeft,
  ChevronDown,
  SlidersHorizontal,
  Timer,
  Globe,
  Lock,
  ShieldCheck,
  CalendarDays,
  Loader2,
  Minus,
  Plus,
  Move,
  Hourglass,
  History,
} from "lucide-react";
import { RangeSlider } from "./ui/RangeSlider";
import {
  checkNearbySimilarGames,
  createGame,
  createMapNote,
  getActiveHostedGamesCount,
  suggestLocationLabel,
  updateGame,
  type NearbySimilarGame,
} from "../../lib/api";
import { parseRequirements } from "../lib/gameFilters";
import { isGameLive } from "../../lib/mapGameTimer";
import { getSportsForPicker, filterSportsByQuery, sportEmojiFor } from "../../lib/sportDisplay";
import { POPULAR_SPORT_LABELS } from "../../lib/sportsCatalog";
import {
  LEVEL_OPTIONS,
  AGE_RANGE_OPTIONS,
  MATCH_TYPE_OPTIONS,
  SAME_GENDER_MATCH_TYPE,
  VISIBILITY_OPTIONS,
  emptyGameRequirements,
  durationPresetsForSport,
  defaultDurationForSport,
  formatDurationLabel,
  MIN_DURATION_MIN,
  MAX_DURATION_MIN,
  visibilityLabelToEnum,
  visibilityEnumToLabel,
  type GameRequirementsPayload,
  type VisibilityLabel,
} from "../../lib/gamePreferenceOptions";
import { cn } from "./ui/utils";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "./ui/collapsible";
import { Label } from "./ui/label";
import { Switch } from "./ui/switch";
import type { GameRow, MapNoteVisibility } from "../../lib/supabase";
import { useSharedNow } from "../../hooks/useSharedNow";
import { PlacePanel } from "./place/PlacePanel";
import { useIsNarrowViewport } from "../../hooks/useIsNarrowViewport";
import { GameEventCard } from "./cards/GameEventCard";
import { PosterImage } from "./cards/PosterImage";
import { TogglePill } from "./cards/Pill";
import {
  DEFAULT_NOTE_LIFETIME_HOURS,
  NOTE_HISTORY_DAYS,
  NOTE_LIFETIME_CHOICES,
  type NoteLifetimeHours,
} from "../../lib/noteLifetime";

const MIN_SPOTS = 2;
const MAX_SPOTS = 20;

/** One-tap start offsets for the "When" picker, in minutes from now. */
const QUICK_START_PRESETS = [
  { label: "In 15 min", minutes: 15 },
  { label: "In 30 min", minutes: 30 },
  { label: "In 1 hour", minutes: 60 },
  { label: "In 2 hours", minutes: 120 },
] as const;

export type CreateGamePrefill = {
  /** Sport id used as the initial selection. */
  sport?: string;
  /** Recommended title for the new game (e.g. "Rematch — Sunday Hoops"). */
  title?: string;
  /** Game roster cap. */
  spotsNeeded?: number;
  /** Duration in minutes (clamped to 15–480). */
  durationMinutes?: number;
  /** Visibility label as shown in the picker. */
  visibility?: VisibilityLabel;
  /** Optional rematch metadata: copied to the new chat as a system message. */
  rematchOfGameId?: string;
  rematchOfTitle?: string;
};

/**
 * Where the spot came from, which decides what the location card says:
 * a pressed-and-held point, a venue's "Start a game here", the viewer's own
 * position (the feed's "Host one"), or the last game's spot (a rematch).
 */
export type CreateLocationSource = "pin" | "venue" | "here" | "rematch";

export type CreateGameModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the game will be: the pressed-and-held point, the venue, or the viewer. */
  userCoords: { lat: number; lng: number } | null;
  /** The venue's name when started from a venue; null for a dropped pin. */
  locationLabel?: string | null;
  locationSource?: CreateLocationSource;
  onSuccess: (gameId?: string | null) => void;
  ensureSession?: () => Promise<boolean>;
  /** Pre-fill the form (used by the "Plan rematch" CTA). */
  prefill?: CreateGamePrefill | null;
  /**
   * Which half the form opens on. The venue's Note action needs "note"; everything
   * else wants the default. Only read when the form opens, so the toggle still
   * works normally afterwards.
   */
  initialKind?: "game" | "note";
  /** The venue the form was opened from: a note posted here joins its recent history once it ends. */
  venueId?: string | null;
  /** "← Back to <venue>" when the form was opened from a venue's panel. */
  onBack?: () => void;
  backLabel?: string;
  /**
   * Edit a game the viewer hosts instead of creating one: the form opens filled in,
   * saves through `update_game`, and keeps the pin and the sport where they are.
   */
  editGame?: GameRow | null;
};

const ALL_SPORTS = getSportsForPicker();
const POPULAR_SPORTS = ALL_SPORTS.filter((s) => POPULAR_SPORT_LABELS.includes(s.id));

/** How far the duration slider reaches. The DB ceiling (MAX_DURATION_MIN) is 8h. */
const SLIDER_MAX_DURATION_MIN = 240;

function clampDuration(n: number): number {
  if (!Number.isFinite(n)) return 90;
  return Math.max(MIN_DURATION_MIN, Math.min(MAX_DURATION_MIN, Math.round(n)));
}

const VISIBILITY_META: Record<VisibilityLabel, { hint: string; icon: typeof Globe }> = {
  "Public (Map)": {
    hint: "Anyone can see the pin and join the chat.",
    icon: Globe,
  },
  "Friends Only": {
    hint: "Mutuals join directly. Strangers need host approval.",
    icon: ShieldCheck,
  },
  "Invite Only": {
    hint: "Hidden from the map. Only people with your invite link can join.",
    icon: Lock,
  },
};

/** A titled block of the form — DevEvent's section headings, in the display face. */
function FormSection({
  icon: Icon,
  title,
  hint,
  children,
  sectionRef,
}: {
  icon: React.ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  title: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  sectionRef?: React.Ref<HTMLElement>;
}) {
  return (
    <section ref={sectionRef} className="space-y-3" style={{ scrollMarginTop: 72 }}>
      <div>
        <h3 className="flex items-center gap-2 font-display text-base font-bold tracking-tight text-white">
          <Icon className="size-4 text-primary" aria-hidden />
          {title}
        </h3>
        {hint ? <p className="mt-0.5 text-xs leading-relaxed text-slate-400">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

const FIELD =
  "bg-surface-1 border-white/10 text-slate-100 placeholder:text-slate-500 rounded-xl focus-visible:ring-primary/40";

/**
 * Create a game (or leave a note) at a spot, in the place panel.
 *
 * It used to be a 360px card pinned next to the finger, 520px tall at most, with
 * the sport list squeezed into 140px. In the panel it gets the whole screen on a
 * phone and half the window beside the live map on a wider one:
 *
 *  - the spot has a name you can change, prefilled with its address the way a
 *    dropped pin is labelled in Google Maps;
 *  - on a wide screen, pressing and holding somewhere else on the map moves the
 *    pin and keeps everything typed (App moves `userCoords`; nothing here resets
 *    unless the form is opened again);
 *  - a wide panel shows the game as players will see it, as it is typed.
 */
export function CreateGameModal({
  open,
  onOpenChange,
  userCoords,
  locationLabel = null,
  locationSource = "pin",
  onSuccess,
  ensureSession,
  prefill = null,
  initialKind = "game",
  venueId = null,
  onBack,
  backLabel,
  editGame = null,
}: CreateGameModalProps) {
  const closeModal = useCallback(() => onOpenChange(false), [onOpenChange]);
  const narrow = useIsNarrowViewport();
  const nowMs = useSharedNow(30_000);
  const [createKind, setCreateKind] = useState<"game" | "note">("game");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [sport, setSport] = useState<string>(ALL_SPORTS[0]?.id ?? "Basketball");
  const [sportQuery, setSportQuery] = useState("");
  const [showAllSports, setShowAllSports] = useState(false);
  const [spots, setSpots] = useState<number>(4);
  const [dateTime, setDateTime] = useState("");
  const [durationMin, setDurationMin] = useState<number>(90);
  /** Set true after the user (or prefill) explicitly chose a duration so we don't auto-overwrite on sport change. */
  const [durationDirty, setDurationDirtyState] = useState(false);
  /**
   * The same flag, readable synchronously. The prefill and the "snap to the sport's
   * default" effect run in one pass when the form opens; the snap effect's closure
   * still sees the old `false`, so without this it overwrote a rematch's or an
   * edited game's length with the default.
   */
  const durationDirtyRef = useRef(false);
  const setDurationDirty = useCallback((v: boolean) => {
    durationDirtyRef.current = v;
    setDurationDirtyState(v);
  }, []);
  /** Popover date/time picker (replaces native datetime-local so we can use a "Done" label, not OS "Today"). */
  const [whenPickerOpen, setWhenPickerOpen] = useState(false);
  const [pickDate, setPickDate] = useState<Date | undefined>(undefined);
  const [pickTime, setPickTime] = useState("12:00");
  const [loading, setLoading] = useState(false);
  /**
   * What the submit is currently doing.
   *
   * Creating a game runs two rate-limit RPCs before the insert, and the button
   * said "Creating…" through all three — so the slowest part of the flow looked
   * like the fastest part having stalled.
   */
  const [submitStage, setSubmitStage] = useState<"checking" | "creating" | null>(null);
  const [error, setError] = useState<string | null>(null);
  /**
   * Which control the error is about, so it can be scrolled to and marked.
   * A "pick a date" message far below the date field is a message about
   * something the person cannot see.
   */
  const [errorField, setErrorField] = useState<"when" | null>(null);
  const whenSectionRef = useRef<HTMLElement>(null);
  const [playerPrefsOpen, setPlayerPrefsOpen] = useState(false);
  const [req, setReq] = useState<GameRequirementsPayload>(emptyGameRequirements());
  const [nearbyGames, setNearbyGames] = useState<NearbySimilarGame[]>([]);
  const [showWarning, setShowWarning] = useState(false);
  const [noteBody, setNoteBody] = useState("");
  const [noteVisibility, setNoteVisibility] = useState<MapNoteVisibility>("public");
  const [noteLifetime, setNoteLifetime] = useState<NoteLifetimeHours>(DEFAULT_NOTE_LIFETIME_HOURS);
  const [noteKeepInHistory, setNoteKeepInHistory] = useState(true);

  /** The spot's name: prefilled (venue name or the address), editable, sent as the game's place. */
  const [spotName, setSpotName] = useState(locationLabel?.trim() ?? "");
  const [spotNameLoading, setSpotNameLoading] = useState(false);
  /** Once the person types a name, moving the pin keeps it rather than overwriting it. */
  const spotNameEditedRef = useRef(false);

  useEffect(() => {
    if (open && editGame) {
      // Editing: everything comes from the game as it is now.
      const g = editGame;
      const rules = parseRequirements(g.requirements);
      const rawReq = (g.requirements ?? {}) as Record<string, unknown>;
      const school = typeof rawReq.school === "string" ? rawReq.school : "";
      setCreateKind("game");
      setTitle(g.title ?? "");
      setDescription(g.description ?? "");
      setSport(g.sport);
      setSportQuery("");
      setSpots(g.spots_needed);
      const start = g.starts_at ? new Date(g.starts_at) : null;
      setDateTime(start && !Number.isNaN(start.getTime()) ? format(start, "yyyy-MM-dd'T'HH:mm") : "");
      setError(null);
      setErrorField(null);
      const visibility = visibilityEnumToLabel(g.visibility);
      setReq({
        ...emptyGameRequirements(),
        skillLevel: rules.skillLevel,
        ageRange: rules.ageRange,
        matchType: rules.matchType === "Any" ? emptyGameRequirements().matchType : rules.matchType,
        visibility,
        school,
      });
      setPlayerPrefsOpen(
        rules.skillLevel !== "Any" ||
          rules.ageRange !== "Any" ||
          (rules.matchType !== "Any" && rules.matchType !== emptyGameRequirements().matchType) ||
          Boolean(school),
      );
      setNearbyGames([]);
      setShowWarning(false);
      setDurationMin(clampDuration(g.duration_minutes ?? 90));
      setDurationDirty(true);
      spotNameEditedRef.current = Boolean(g.location_label?.trim());
      setSpotName(g.location_label?.trim() ?? "");
      return;
    }
    if (open) {
      setCreateKind(initialKind);
      const initialSport = prefill?.sport?.trim() || (ALL_SPORTS[0]?.id ?? "Basketball");
      setTitle(prefill?.title ?? "");
      setDescription("");
      setSport(initialSport);
      setSportQuery("");
      setShowAllSports(!POPULAR_SPORTS.some((s) => s.id === initialSport));
      setSpots(prefill?.spotsNeeded ?? 4);
      const t = new Date(Date.now() + 60 * 60 * 1000);
      setDateTime(format(t, "yyyy-MM-dd'T'HH:mm"));
      setError(null);
      setPlayerPrefsOpen(prefill?.visibility != null);
      setReq({
        ...emptyGameRequirements(),
        ...(prefill?.visibility ? { visibility: prefill.visibility } : {}),
      });
      setNearbyGames([]);
      setShowWarning(false);
      const initialDuration = prefill?.durationMinutes ?? defaultDurationForSport(initialSport);
      setDurationMin(clampDuration(initialDuration));
      setDurationDirty(prefill?.durationMinutes != null);
      setNoteBody("");
      setNoteVisibility("public");
      setNoteLifetime(DEFAULT_NOTE_LIFETIME_HOURS);
      setNoteKeepInHistory(true);
      spotNameEditedRef.current = false;
      setSpotName(locationLabel?.trim() ?? "");
    }
  }, [open, prefill, editGame?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  /**
   * Name the spot. A venue already has one; a dropped pin gets its address, like
   * Google Maps labels a dropped pin. Runs again when the pin moves — keeping a
   * name the person typed — and a duplicate warning about the old spot is dropped.
   */
  useEffect(() => {
    if (!userCoords) return;
    setShowWarning(false);
    setNearbyGames([]);
    const fromVenue = locationLabel?.trim();
    if (fromVenue) {
      if (!spotNameEditedRef.current) setSpotName(fromVenue);
      return;
    }
    let cancelled = false;
    setSpotNameLoading(true);
    void suggestLocationLabel(userCoords.lat, userCoords.lng).then((label) => {
      if (cancelled) return;
      setSpotNameLoading(false);
      if (!spotNameEditedRef.current) setSpotName(label ?? "");
    });
    return () => {
      cancelled = true;
    };
  }, [userCoords?.lat, userCoords?.lng, locationLabel]); // eslint-disable-line react-hooks/exhaustive-deps

  // When the host changes sport before touching the duration, snap the
  // duration to the new sport's recommended default so the chip looks right.
  useEffect(() => {
    if (!open) return;
    if (durationDirty || durationDirtyRef.current) return;
    setDurationMin(clampDuration(defaultDurationForSport(sport)));
  }, [sport, durationDirty, open]);

  /** Editing never drops the roster below the people already in — the server refuses it too. */
  const minSpots = editGame ? Math.max(MIN_SPOTS, editGame.participant_count ?? 0) : MIN_SPOTS;
  const clampSpots = (n: number): number => Math.max(minSpots, Math.min(Math.max(MAX_SPOTS, minSpots), n));
  /** A live game's start is history: the form shows it but cannot move it. */
  const startLocked = editGame ? isGameLive(editGame, Date.now()) || editGame.status === "live" : false;

  const filteredSports = useMemo(() => {
    if (sportQuery.trim()) return filterSportsByQuery(ALL_SPORTS, sportQuery);
    return showAllSports ? ALL_SPORTS : POPULAR_SPORTS;
  }, [sportQuery, showAllSports]);

  const combineLocalDateTime = useCallback((d: Date, timeHHmm: string): string => {
    const parts = timeHHmm.split(":").map((x) => parseInt(x, 10));
    const hh = Number.isFinite(parts[0]) ? parts[0]! : 0;
    const mm = Number.isFinite(parts[1]) ? parts[1]! : 0;
    const out = new Date(d);
    out.setHours(hh, mm, 0, 0);
    return format(out, "yyyy-MM-dd'T'HH:mm");
  }, []);

  const syncPickerFromDateTimeString = useCallback(() => {
    if (dateTime.trim()) {
      const d = new Date(dateTime.trim());
      if (!Number.isNaN(d.getTime())) {
        setPickDate(d);
        setPickTime(format(d, "HH:mm"));
        return;
      }
    }
    const now = new Date();
    setPickDate(now);
    setPickTime(format(now, "HH:mm"));
  }, [dateTime]);

  const handleWhenOpenChange = useCallback(
    (isOpen: boolean) => {
      if (isOpen) syncPickerFromDateTimeString();
      setWhenPickerOpen(isOpen);
    },
    [syncPickerFromDateTimeString]
  );

  const applyWhenDone = useCallback(() => {
    if (!pickDate) {
      setWhenPickerOpen(false);
      return;
    }
    const combined = combineLocalDateTime(pickDate, pickTime);
    const asDate = new Date(combined);
    if (Number.isNaN(asDate.getTime())) {
      setError("Please enter a valid date and time.");
      setErrorField("when");
      return;
    }
    if (asDate.getTime() < Date.now()) {
      setError("Pick a date and time in the future.");
      setErrorField("when");
      return;
    }
    setDateTime(combined);
    setError(null);
    setErrorField(null);
    setWhenPickerOpen(false);
  }, [pickDate, pickTime, combineLocalDateTime]);

  /** One-tap start times. "Starts in 15 minutes" has to be a real choice. */
  const applyQuickStart = useCallback((minutesFromNow: number) => {
    const t = new Date(Date.now() + minutesFromNow * 60 * 1000);
    setDateTime(format(t, "yyyy-MM-dd'T'HH:mm"));
    setError(null);
    setErrorField(null);
    setWhenPickerOpen(false);
  }, []);

  const whenTriggerLabel = useMemo(() => {
    if (!dateTime.trim()) return "Pick date & time";
    const d = new Date(dateTime.trim());
    if (Number.isNaN(d.getTime())) return "Invalid — tap to fix";
    return format(d, "EEE, MMM d · h:mm a");
  }, [dateTime]);

  const minTimeHHmm = useMemo(() => {
    if (!pickDate || !isSameDay(pickDate, new Date())) return undefined;
    return format(new Date(), "HH:mm");
  }, [pickDate]);

  /** Bring the field an error is about into view. */
  useEffect(() => {
    if (errorField !== "when") return;
    whenSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [errorField]);

  /**
   * One submission at a time. The button only disables once `loading` renders,
   * and that is set after the session check: two quick taps both got through,
   * both passed the "similar game nearby" check before either insert landed, and
   * the host ended up with the same game twice. A ref, because state from the
   * first tap is not visible to the second tap's closure.
   */
  const submittingRef = useRef(false);

  const handleSubmit = async () => {
    if (createKind !== "game" || submittingRef.current) return;
    submittingRef.current = true;
    try {
      if (editGame) await submitEdit(editGame);
      else await submitGame();
    } finally {
      submittingRef.current = false;
    }
  };

  /**
   * Save an edit. No hosting-limit or duplicate checks — the game already exists —
   * and the server re-checks everything that matters (host only, not finished,
   * no start in the past, never fewer spots than players in).
   */
  const submitEdit = async (game: GameRow) => {
    let startsAt: string | null = game.starts_at;
    if (!startLocked) {
      if (!dateTime.trim()) {
        setError("Pick a date and time for the game.");
        setErrorField("when");
        return;
      }
      const d = new Date(dateTime.trim());
      if (Number.isNaN(d.getTime())) {
        setError("Please enter a valid date and time.");
        setErrorField("when");
        return;
      }
      // The form works in whole minutes; an unchanged start must not read as "moved".
      const moved = !game.starts_at || Math.abs(d.getTime() - Date.parse(game.starts_at)) >= 60_000;
      if (moved && d.getTime() < Date.now()) {
        setError("Pick a date and time in the future.");
        setErrorField("when");
        return;
      }
      startsAt = moved ? d.toISOString() : game.starts_at;
    }

    setLoading(true);
    setSubmitStage("creating");
    setError(null);
    setErrorField(null);
    const { error: err } = await updateGame({
      gameId: game.id,
      title: title.trim() || game.title,
      description: description.trim() || null,
      startsAt,
      durationMinutes: clampDuration(durationMin),
      spotsNeeded: spots,
      visibility: visibilityLabelToEnum(req.visibility),
      // Collapsed preferences leave whatever the game already stores (rematch links included).
      requirements: playerPrefsOpen
        ? {
            ...((game.requirements ?? {}) as Record<string, unknown>),
            skillLevel: req.skillLevel,
            ageRange: req.ageRange,
            matchType: req.matchType,
            visibility: req.visibility,
            school: req.school.trim() ? req.school.trim() : null,
          }
        : null,
      locationLabel: spotName.trim() || null,
    });
    setLoading(false);
    setSubmitStage(null);
    if (err) {
      setError(err.message);
      return;
    }
    onOpenChange(false);
    onSuccess(game.id);
  };

  const submitGame = async () => {
    if (!userCoords) {
      setError("Location required. Press and hold a spot on the map.");
      setErrorField(null);
      return;
    }
    if (ensureSession && !(await ensureSession())) {
      setError("Sign in to create this — your account is in the Profile tab.");
      setErrorField(null);
      return;
    }

    if (!dateTime.trim()) {
      setError("Pick a date and time for the game.");
      setErrorField("when");
      return;
    }
    const startDate = new Date(dateTime.trim());
    if (Number.isNaN(startDate.getTime())) {
      setError("Please enter a valid date and time.");
      setErrorField("when");
      return;
    }
    if (startDate.getTime() < Date.now()) {
      setError("Pick a date and time in the future.");
      setErrorField("when");
      return;
    }
    const startsAt = startDate.toISOString();

    setLoading(true);
    setSubmitStage("checking");
    setError(null);
    setErrorField(null);
    const activeCount = await getActiveHostedGamesCount();
    if (activeCount != null && activeCount >= 3) {
      setLoading(false);
      setSubmitStage(null);
      setError("You've reached your active hosting limit (max 3 at a time). Join existing games!");
      return;
    }

    if (!showWarning) {
      const nearby = await checkNearbySimilarGames({
        sport,
        lat: userCoords.lat,
        lng: userCoords.lng,
        startsAt,
      });
      if (nearby.length > 0) {
        setLoading(false);
        setSubmitStage(null);
        setNearbyGames(nearby);
        setShowWarning(true);
        return;
      }
    }

    setSubmitStage("creating");
    const visibility = visibilityLabelToEnum(req.visibility);
    const { gameId, error: err } = await createGame({
      title: title.trim() || "Pickup game",
      sport,
      lat: userCoords.lat,
      lng: userCoords.lng,
      spotsNeeded: spots,
      startsAt,
      locationLabel: spotName.trim() || null,
      description: description.trim() || null,
      durationMinutes: clampDuration(durationMin),
      visibility,
      requirements: playerPrefsOpen
        ? {
            skillLevel: req.skillLevel,
            ageRange: req.ageRange,
            matchType: req.matchType,
            visibility: req.visibility,
            school: req.school.trim() ? req.school.trim() : null,
            ...(prefill?.rematchOfGameId
              ? { rematch_of: prefill.rematchOfGameId, rematch_of_title: prefill.rematchOfTitle ?? null }
              : {}),
          }
        : prefill?.rematchOfGameId
          ? { rematch_of: prefill.rematchOfGameId, rematch_of_title: prefill.rematchOfTitle ?? null }
          : null,
    });

    setLoading(false);
    setSubmitStage(null);
    if (err) {
      setError(err.message);
      setErrorField(null);
      return;
    }
    onOpenChange(false);
    onSuccess(gameId);
  };

  const handleSubmitNote = async () => {
    if (createKind !== "note" || submittingRef.current) return;
    submittingRef.current = true;
    try {
      await submitNote();
    } finally {
      submittingRef.current = false;
    }
  };

  const submitNote = async () => {
    if (!userCoords) {
      setError("Location required. Press and hold a spot on the map.");
      setErrorField(null);
      return;
    }
    if (ensureSession && !(await ensureSession())) {
      setError("Sign in to create this — your account is in the Profile tab.");
      setErrorField(null);
      return;
    }

    setLoading(true);
    setError(null);
    const { error: err } = await createMapNote({
      lat: userCoords.lat,
      lng: userCoords.lng,
      body: noteBody,
      visibility: noteVisibility,
      placeName: spotName.trim() || null,
      lifetimeHours: noteLifetime,
      venueId,
      keepInHistory: noteKeepInHistory,
    });
    setLoading(false);
    if (err) {
      setError(err.message);
      return;
    }
    onOpenChange(false);
    onSuccess(null);
  };

  /** The game as it will look on the map and in the feed, built from the form as it is. */
  const previewGame = useMemo<GameRow | null>(() => {
    if (!userCoords) return null;
    const start = dateTime.trim() ? new Date(dateTime.trim()) : null;
    return {
      id: "preview",
      title: title.trim() || "Pickup game",
      sport,
      spots_needed: spots,
      participant_count: editGame?.participant_count ?? 1,
      spots_remaining: Math.max(0, spots - (editGame?.participant_count ?? 1)),
      substitute_count: editGame?.substitute_count ?? 0,
      starts_at: start && !Number.isNaN(start.getTime()) ? start.toISOString() : null,
      created_by: null,
      created_at: new Date(nowMs).toISOString(),
      status: editGame?.status ?? "open",
      live_started_at: editGame?.live_started_at ?? null,
      duration_minutes: durationMin,
      visibility: visibilityLabelToEnum(req.visibility),
      location_label: spotName.trim() || null,
      description: description.trim() || null,
      distance_km: Number.NaN,
      lat: userCoords.lat,
      lng: userCoords.lng,
    };
  }, [userCoords, dateTime, title, sport, spots, durationMin, req.visibility, spotName, description, nowMs, editGame]);

  const isGame = createKind === "game";
  const submitLabel = editGame
    ? loading
      ? "Saving…"
      : "Save changes"
    : isGame
    ? submitStage === "checking"
      ? "Checking the area…"
      : submitStage === "creating"
        ? "Creating game…"
        : "Create game"
    : loading
      ? "Posting…"
      : "Post note";
  const submitDisabled = !userCoords || loading || (createKind === "note" && !noteBody.trim());

  const submitButton = (
    <Button
      type="button"
      onClick={isGame ? handleSubmit : handleSubmitNote}
      disabled={submitDisabled}
      aria-busy={loading}
      className="h-11 w-full rounded-full border-0 bg-gradient-to-r from-primary-tint via-primary to-primary-container text-sm font-semibold text-primary-foreground shadow-[var(--glow-md)] transition hover:brightness-110 disabled:opacity-60"
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
      {submitLabel}
    </Button>
  );

  /** The sticky footer is the one place a message about the form is guaranteed to be read. */
  const errorLine = error ? (
    <p className="mb-2 rounded-xl bg-rose-500/12 px-3 py-2 text-[13px] leading-snug text-rose-200" role="alert">
      {error}
    </p>
  ) : null;

  const locationHint = editGame
    ? "The pin stays where players agreed to come — you can rename the spot."
    : locationSource === "here"
      ? "Using your current location."
      : narrow
        ? "To use another spot, close this and press and hold the map there."
        : "Press and hold anywhere on the map to move the pin. What you've typed stays.";

  const spotKindLabel = editGame
    ? "Game spot"
    : locationSource === "venue"
      ? "Venue"
      : locationSource === "here"
        ? "Your location"
        : locationSource === "rematch"
          ? "Same spot as last time"
          : "Dropped pin";

  return (
    <PlacePanel
      kind="create"
      title={editGame ? "Edit game" : isGame ? "New game" : "New note"}
      onClose={closeModal}
      onBack={onBack}
      backLabel={backLabel}
      aside={
        isGame && previewGame ? (
          <div className="space-y-4">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">Preview</p>
            <GameEventCard game={previewGame} nowMs={nowMs} />
            <p className="text-xs leading-relaxed text-slate-400">
              How it shows on the map and in the feed. Change anything on the left and it updates here.
            </p>
            {errorLine}
            {submitButton}
          </div>
        ) : undefined
      }
      footer={
        <>
          {errorLine}
          {submitButton}
        </>
      }
    >
      <div className="mx-auto max-w-2xl space-y-7 pt-2">
        <h2 className="sr-only">{editGame ? "Edit game" : isGame ? "New game" : "New note"}</h2>
        {/* Game or note. An edit is always a game. */}
        {editGame ? null : (
        <div
          role="radiogroup"
          aria-label="What to create"
          className="inline-flex rounded-full bg-surface-1 p-1"
        >
          {(["game", "note"] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={createKind === k}
              onClick={() => {
                setCreateKind(k);
                setError(null);
              }}
              className={cn(
                "min-h-9 rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                createKind === k ? "bg-primary text-primary-foreground" : "text-slate-300 hover:text-white",
              )}
            >
              {k === "game" ? "Game" : "Note"}
            </button>
          ))}
        </div>
        )}

        {/* Where — the pin, its name, and how to move it. */}
        <section aria-labelledby="create-where-heading" className="flex flex-wrap gap-4 rounded-xl bg-surface-1 p-3">
          <PosterImage
            point={userCoords}
            snapshotSize="thumb"
            pin
            glyph="📍"
            className="aspect-[4/3] w-28 shrink-0 rounded-lg @md:w-36"
            alt={userCoords ? "Satellite view of the spot, with the pin" : ""}
          />
          <div className="min-w-[13rem] flex-1 space-y-1.5">
            <h3
              id="create-where-heading"
              className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400"
            >
              <MapPin className="size-3.5 text-primary" aria-hidden />
              {spotKindLabel}
            </h3>
            <div className="relative">
              <Input
                value={spotName}
                onChange={(e) => {
                  spotNameEditedRef.current = true;
                  setSpotName(e.target.value);
                }}
                maxLength={120}
                placeholder={spotNameLoading ? "Finding the address…" : "Name this spot"}
                aria-label="Spot name"
                className={cn("h-10 pr-8 text-[15px] font-medium", FIELD)}
              />
              {spotNameLoading ? (
                <Loader2
                  className="absolute right-2.5 top-1/2 size-4 -translate-y-1/2 animate-spin text-slate-500"
                  aria-label="Finding the address"
                />
              ) : null}
            </div>
            {userCoords ? (
              <p className="font-mono text-xs tracking-tight text-slate-400">
                {userCoords.lat.toFixed(5)}, {userCoords.lng.toFixed(5)}
              </p>
            ) : null}
            <p className="flex items-start gap-1.5 text-xs leading-snug text-slate-400">
              {!narrow && locationSource !== "here" && !editGame ? (
                <Move className="mt-0.5 size-3.5 shrink-0 text-primary/80" aria-hidden />
              ) : null}
              {locationHint}
            </p>
          </div>
        </section>

        {createKind === "note" ? (
          <>
            <FormSection
              icon={AlignLeft}
              title="Note"
              hint="Nearby players see it on the map and in their feed, and can reply."
            >
              <Textarea
                value={noteBody}
                onChange={(e) => setNoteBody(e.target.value)}
                placeholder={spotName.trim() ? `Ask about ${spotName.trim()}…` : "Ask a question about this spot…"}
                rows={5}
                className={cn("min-h-[140px] text-[15px]", FIELD)}
                aria-label="Note text"
              />
            </FormSection>

            <FormSection icon={Globe} title="Who can see it">
              <div className="flex flex-wrap gap-2">
                {(["public", "friends", "private"] as const).map((opt) => (
                  <TogglePill key={opt} pressed={noteVisibility === opt} onClick={() => setNoteVisibility(opt)}>
                    {opt === "public" ? "Public" : opt === "friends" ? "Friends" : "Private"}
                  </TogglePill>
                ))}
              </div>
            </FormSection>

            <FormSection
              icon={Hourglass}
              title="Stays up for"
              hint="Then it leaves the map and the feed. You can end it sooner or keep it up longer, up to 3 days."
            >
              <div className="flex flex-wrap gap-2" role="group" aria-label="How long the note stays up">
                {NOTE_LIFETIME_CHOICES.map((c) => (
                  <TogglePill key={c.hours} pressed={noteLifetime === c.hours} onClick={() => setNoteLifetime(c.hours)}>
                    {c.label}
                  </TogglePill>
                ))}
              </div>
            </FormSection>

            {/* Only a public note at a venue can join the place's history: a dropped pin may be someone's home. */}
            {venueId && noteVisibility === "public" ? (
              <FormSection icon={History} title="After it ends">
                <div className="flex items-start justify-between gap-4 rounded-xl bg-surface-1 px-4 py-3">
                  <Label htmlFor="note-keep-in-history" className="block cursor-pointer text-sm font-normal leading-relaxed text-slate-200">
                    Keep it in {spotName.trim() || "this spot"}'s history for {NOTE_HISTORY_DAYS} days
                    <span className="mt-0.5 block text-xs text-slate-400">
                      People can read it there, without replies. Only you and anyone who replied see it after that.
                    </span>
                  </Label>
                  <Switch
                    id="note-keep-in-history"
                    checked={noteKeepInHistory}
                    onCheckedChange={setNoteKeepInHistory}
                    className="mt-0.5 shrink-0"
                  />
                </div>
              </FormSection>
            ) : null}
          </>
        ) : (
          <>
            {/* Sport — a grid you can see, not a 140px list. Fixed once people have joined. */}
            {editGame ? (
              <FormSection icon={Trophy} title="Sport" hint="The sport stays as it was — people joined for it.">
                <p className="inline-flex items-center gap-2 rounded-xl bg-surface-1 px-3 py-2 text-[15px] font-semibold text-slate-100">
                  <span aria-hidden>{sportEmojiFor(sport)}</span>
                  {sport}
                </p>
              </FormSection>
            ) : (
            <FormSection icon={Trophy} title="Sport">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-500" aria-hidden />
                <Input
                  value={sportQuery}
                  onChange={(e) => setSportQuery(e.target.value)}
                  placeholder="Search sports…"
                  className={cn("h-10 pl-9 text-sm", FIELD)}
                  aria-label="Search sports"
                />
              </div>
              <div role="radiogroup" aria-label="Sport" className="grid grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))] gap-2">
                {sportQuery.trim().length > 0 &&
                !ALL_SPORTS.some((s) => s.id.toLowerCase() === sportQuery.trim().toLowerCase()) ? (
                  <SportChoiceButton
                    selected={sport === sportQuery.trim()}
                    icon={sportEmojiFor(sportQuery.trim())}
                    label={`Use “${sportQuery.trim()}”`}
                    onSelect={() => setSport(sportQuery.trim())}
                  />
                ) : null}
                {sport && !ALL_SPORTS.some((s) => s.id === sport) && sport !== sportQuery.trim() ? (
                  <SportChoiceButton selected icon={sportEmojiFor(sport)} label={sport} onSelect={() => {}} />
                ) : null}
                {filteredSports.map((s) => (
                  <SportChoiceButton
                    key={s.id}
                    selected={sport === s.id}
                    icon={s.icon}
                    label={s.label}
                    onSelect={() => setSport(s.id)}
                  />
                ))}
              </div>
              {sportQuery.trim().length === 0 ? (
                <button
                  type="button"
                  onClick={() => setShowAllSports((v) => !v)}
                  className="inline-flex items-center gap-1 rounded text-xs font-semibold text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
                  aria-expanded={showAllSports}
                >
                  {showAllSports ? "Fewer sports" : `All ${ALL_SPORTS.length} sports`}
                  <ChevronDown className={cn("size-3.5 transition-transform", showAllSports && "rotate-180")} aria-hidden />
                </button>
              ) : filteredSports.length === 0 ? (
                <p className="text-xs text-slate-400">No sport matches — use it as typed above.</p>
              ) : null}
            </FormSection>
            )}

            {/* When — the common case is one tap; the calendar is there for the rest. */}
            <FormSection
              icon={Clock}
              title="When"
              hint={startLocked ? "This game has started, so its start can't move." : "Players need a real start time."}
              sectionRef={whenSectionRef}
            >
              {startLocked ? (
                <p className="flex min-h-11 items-center gap-3 rounded-xl bg-surface-1 px-3 text-[15px] text-slate-300">
                  <CalendarDays className="size-4 shrink-0 text-slate-400" aria-hidden />
                  {whenTriggerLabel}
                </p>
              ) : (
              <>
              <div className="flex flex-wrap gap-2">
                {QUICK_START_PRESETS.map(({ label, minutes }) => (
                  <TogglePill key={minutes} pressed={false} onClick={() => applyQuickStart(minutes)}>
                    {label}
                  </TogglePill>
                ))}
              </div>
              <Popover open={whenPickerOpen} onOpenChange={handleWhenOpenChange}>
                <PopoverTrigger asChild>
                  <button
                    type="button"
                    className={cn(
                      "flex min-h-11 w-full items-center gap-3 rounded-xl border bg-surface-1 px-3 text-left text-[15px] text-slate-100",
                      "focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                      errorField === "when" ? "border-rose-400/70" : "border-white/10",
                      !dateTime.trim() && "text-slate-500",
                    )}
                    aria-label={`Date and time of the game: ${whenTriggerLabel}`}
                  >
                    <CalendarDays className="size-4 shrink-0 text-primary" aria-hidden />
                    <span className="flex-1">{whenTriggerLabel}</span>
                    <ChevronDown className="size-4 text-slate-500" aria-hidden />
                  </button>
                </PopoverTrigger>
                <PopoverContent
                  align="start"
                  className="z-[100] w-auto max-w-[min(100vw-1.5rem,20rem)] border border-slate-700 bg-slate-900 p-0 text-slate-100 shadow-xl"
                >
                  <div className="border-b border-slate-800 p-1">
                    <Calendar
                      mode="single"
                      selected={pickDate}
                      onSelect={setPickDate}
                      disabled={{ before: startOfToday() }}
                      autoFocus
                      className="bg-transparent text-slate-100"
                    />
                  </div>
                  <div className="space-y-3 p-3">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium uppercase tracking-wide text-slate-400">Time</span>
                      <input
                        type="time"
                        value={pickTime}
                        min={minTimeHHmm}
                        onChange={(e) => setPickTime(e.target.value)}
                        className={cn(
                          "flex-1 rounded-lg border border-white/10 bg-slate-950/80 px-2 py-1.5 text-sm text-slate-200",
                          "focus:outline-none focus:ring-1 focus:ring-primary/40 [color-scheme:dark]",
                        )}
                        aria-label="Time of the game"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="ghost"
                        className="h-8 text-xs text-slate-400 hover:text-slate-200"
                        onClick={() => setWhenPickerOpen(false)}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="button"
                        className="h-8 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary-container"
                        onClick={applyWhenDone}
                      >
                        Done
                      </Button>
                    </div>
                  </div>
                </PopoverContent>
              </Popover>
              </>
              )}
            </FormSection>

            {/* Duration */}
            <FormSection
              icon={Timer}
              title="How long"
              hint="When this runs out, the pin leaves the map and the chat offers a rematch."
            >
              <div className="flex flex-wrap gap-2">
                {durationPresetsForSport(sport).map((preset) => (
                  <TogglePill
                    key={preset}
                    pressed={durationMin === preset}
                    onClick={() => {
                      setDurationMin(preset);
                      setDurationDirty(true);
                    }}
                    className="tabular-nums"
                  >
                    {formatDurationLabel(preset)}
                  </TogglePill>
                ))}
                {!durationPresetsForSport(sport).includes(durationMin) ? (
                  <TogglePill pressed onClick={() => setDurationDirty(true)} className="tabular-nums">
                    Custom: {formatDurationLabel(durationMin)}
                  </TogglePill>
                ) : null}
              </div>
              <RangeSlider
                min={MIN_DURATION_MIN}
                // The DB allows up to MAX_DURATION_MIN (8h); the slider reaches 4h,
                // because dragging through eight hours to pick ninety minutes is a
                // worse control. A longer prefill extends the track instead of
                // pinning the thumb while the real value stays higher.
                max={Math.max(SLIDER_MAX_DURATION_MIN, durationMin)}
                step={5}
                value={durationMin}
                onValueChange={(n) => {
                  setDurationMin(clampDuration(n));
                  setDurationDirty(true);
                }}
                aria-label="Game duration"
                aria-valuetext={formatDurationLabel(durationMin)}
              />
            </FormSection>

            {/* Players */}
            <FormSection
              icon={Users}
              title="Players"
              hint={
                editGame
                  ? `${minSpots} already in — the roster can't go below that. Raising it moves people off the waitlist.`
                  : `Up to ${MAX_SPOTS}. Once it's full, more people can still join as subs.`
              }
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  className="inline-flex size-11 items-center justify-center rounded-xl bg-surface-2 text-slate-100 transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-40"
                  aria-label="One fewer player"
                  onClick={() => setSpots((s) => clampSpots(s - 1))}
                  disabled={spots <= minSpots}
                >
                  <Minus className="size-4" aria-hidden />
                </button>
                <p className="min-w-16 text-center font-display text-2xl font-bold tabular-nums text-white" aria-live="polite">
                  {spots}
                </p>
                <button
                  type="button"
                  className="inline-flex size-11 items-center justify-center rounded-xl bg-surface-2 text-slate-100 transition-colors hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 disabled:opacity-40"
                  aria-label="One more player"
                  onClick={() => setSpots((s) => clampSpots(s + 1))}
                  disabled={spots >= Math.max(MAX_SPOTS, minSpots)}
                >
                  <Plus className="size-4" aria-hidden />
                </button>
                <RangeSlider
                  className="flex-1"
                  min={minSpots}
                  max={Math.max(MAX_SPOTS, minSpots)}
                  step={1}
                  value={spots}
                  onValueChange={(n) => setSpots(clampSpots(n))}
                  aria-label="Total spots for this game"
                  aria-valuetext={`${spots} ${spots === 1 ? "spot" : "spots"}`}
                />
              </div>
            </FormSection>

            {/* Visibility — drives chat membership rules. */}
            <FormSection
              icon={VISIBILITY_META[req.visibility as VisibilityLabel]?.icon ?? Globe}
              title="Who can see & join"
              hint={VISIBILITY_META[req.visibility as VisibilityLabel]?.hint ?? VISIBILITY_META["Public (Map)"].hint}
            >
              <div className="flex flex-wrap gap-2">
                {VISIBILITY_OPTIONS.map((opt) => {
                  const Icon = VISIBILITY_META[opt].icon;
                  return (
                    <TogglePill key={opt} pressed={req.visibility === opt} onClick={() => setReq((r) => ({ ...r, visibility: opt }))}>
                      <Icon className="size-3.5" aria-hidden />
                      {opt}
                    </TogglePill>
                  );
                })}
              </div>
            </FormSection>

            {/* Rematch banner — only when opened from a "Plan rematch" CTA. */}
            {prefill?.rematchOfTitle ? (
              <div className="rounded-xl bg-cyan-500/10 p-3 text-xs text-cyan-100">
                <span className="font-semibold">Rematch</span> of{" "}
                <span className="text-cyan-50">{prefill.rematchOfTitle}</span>. Sport, place, roster size,
                duration and who can join are filled in — change anything and create.
              </div>
            ) : null}

            {/* Name + description */}
            <FormSection icon={PenLine} title="Name your game">
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Friday Night Lights"
                maxLength={80}
                className={cn("h-11 text-[15px]", FIELD)}
                aria-label="Game name"
              />
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What to bring, house rules… (optional)"
                rows={3}
                className={cn("min-h-[88px] resize-none text-[15px]", FIELD)}
                aria-label="Description"
              />
            </FormSection>

            <Collapsible open={playerPrefsOpen} onOpenChange={setPlayerPrefsOpen}>
              <CollapsibleTrigger asChild>
                <button
                  type="button"
                  className={cn(
                    "flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 text-left text-sm transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                    playerPrefsOpen ? "bg-primary/10 text-primary" : "bg-surface-1 text-slate-200 hover:bg-surface-2",
                  )}
                >
                  <span className="flex items-center gap-2 font-medium">
                    <SlidersHorizontal className="size-4 shrink-0 text-primary/90" aria-hidden />
                    Player preferences
                    <span className="font-normal text-slate-400">(optional)</span>
                  </span>
                  <ChevronDown
                    className={cn("size-4 shrink-0 text-slate-500 transition-transform", playerPrefsOpen && "rotate-180")}
                    aria-hidden
                  />
                </button>
              </CollapsibleTrigger>
              <CollapsibleContent className="space-y-5 pt-4">
                <p className="text-xs leading-relaxed text-slate-400">
                  Stored on the game and shown to players — not map filters.
                </p>

                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-wide text-slate-400">Skill level</Label>
                  <div className="flex flex-wrap gap-2">
                    {LEVEL_OPTIONS.map((opt) => (
                      <TogglePill key={opt} pressed={req.skillLevel === opt} onClick={() => setReq((r) => ({ ...r, skillLevel: opt }))}>
                        {opt}
                      </TogglePill>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-wide text-slate-400">Age range</Label>
                  <div className="flex flex-wrap gap-2">
                    {AGE_RANGE_OPTIONS.map((opt) => (
                      <TogglePill key={opt} pressed={req.ageRange === opt} onClick={() => setReq((r) => ({ ...r, ageRange: opt }))}>
                        {opt}
                      </TogglePill>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="text-[11px] uppercase tracking-wide text-slate-400">Who can join</Label>
                  <div className="flex flex-wrap gap-2">
                    {MATCH_TYPE_OPTIONS.map((opt) => (
                      <TogglePill key={opt} pressed={req.matchType === opt} onClick={() => setReq((r) => ({ ...r, matchType: opt }))}>
                        {opt}
                      </TogglePill>
                    ))}
                  </div>
                  <p className="text-xs leading-snug text-slate-400">
                    {req.matchType === SAME_GENDER_MATCH_TYPE
                      ? "Only players whose gender matches yours will see this game on the map."
                      : "Anyone can find and join this game."}
                  </p>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="create-game-school" className="text-[11px] uppercase tracking-wide text-slate-400">
                    School / org (optional)
                  </Label>
                  <Input
                    id="create-game-school"
                    value={req.school}
                    onChange={(e) => setReq((r) => ({ ...r, school: e.target.value }))}
                    placeholder="e.g. Lincoln High"
                    className={cn("h-10 text-sm", FIELD)}
                  />
                </div>
              </CollapsibleContent>
            </Collapsible>

            {showWarning && nearbyGames.length > 0 ? (
              <div className="rounded-xl bg-amber-500/10 p-4" role="status">
                <h3 className="text-sm font-semibold text-amber-300">Similar games nearby</h3>
                <ul className="mt-1.5 space-y-1 text-xs text-amber-200/90">
                  {nearbyGames.map((g) => (
                    <li key={g.id}>
                      • {g.title} ({g.sport}) around {format(new Date(g.starts_at), "h:mm a")}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-xs text-amber-300">Still want a new one? Press Create game again.</p>
              </div>
            ) : null}
          </>
        )}
      </div>
    </PlacePanel>
  );
}

/** A sport in the picker: its glyph and name, as a tile you can see from across the screen. */
function SportChoiceButton({
  selected,
  icon,
  label,
  onSelect,
}: {
  selected: boolean;
  icon: string;
  label: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-12 items-center gap-2.5 rounded-xl px-3 text-left text-sm font-semibold transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
        selected
          ? "bg-primary/15 text-primary ring-1 ring-primary/60"
          : "bg-surface-1 text-slate-200 hover:bg-surface-2",
      )}
    >
      <span className="text-xl leading-none" aria-hidden>
        {icon}
      </span>
      <span className="min-w-0 truncate">{label}</span>
    </button>
  );
}
