import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GameRow, MapNoteRow } from "../lib/supabase";
import type { VenueSelection } from "../app/components/mapboxMapTypes";
import { fetchGamesNearPoint, fetchNotesNearby, fetchVenueById } from "../lib/api";
import { fetchSportsVenuesFromDb } from "../app/lib/sportsVenues";
import type { VenueAnchor } from "../app/lib/notesAtVenue";
import { venuePageLists, type VenuePageLists } from "../app/lib/venuePageLists";

/** Games are listed up to the 120 m discovery ring; read a little past it. */
const GAMES_RADIUS_KM = 0.5;
/** Notes are only listed when a venue's pin absorbs them (42 m). */
const NOTES_RADIUS_KM = 0.3;
/** Neighbours within twice the absorb radius can claim a game; read a margin around that. */
const NEIGHBOUR_BOX_METERS = 200;

export type VenuePageState =
  | { status: "loading" }
  | { status: "missing" }
  | { status: "error"; message: string }
  | { status: "ready"; venue: VenueSelection; lists: VenuePageLists; listsFailed: boolean };

function boxAround(lat: number, lng: number, meters: number) {
  const dLat = meters / 111_320;
  const dLng = meters / (111_320 * Math.max(0.01, Math.cos((lat * Math.PI) / 180)));
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
}

/**
 * Everything the venue page shows that the venue panel does not load itself: the venue
 * row (with agreed community fixes), and the games and notes its map pin would carry.
 *
 * Read again when the session changes — a guest and a member read different functions —
 * and every minute, so a game that finished drops off the list as it does on the map.
 */
export function useVenuePageData(venueId: string | null, viewerKey: string | null) {
  const [venue, setVenue] = useState<VenueSelection | null>(null);
  const [status, setStatus] = useState<"loading" | "missing" | "error" | "ready">("loading");
  const [message, setMessage] = useState("");
  const [games, setGames] = useState<GameRow[]>([]);
  const [notes, setNotes] = useState<MapNoteRow[]>([]);
  const [neighbours, setNeighbours] = useState<VenueAnchor[]>([]);
  const [listsFailed, setListsFailed] = useState(false);
  const [nonce, setNonce] = useState(0);
  const [minute, setMinute] = useState(() => Math.floor(Date.now() / 60_000));
  const loadedIdRef = useRef<string | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setMinute(Math.floor(Date.now() / 60_000)), 15_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (!venueId) {
      setStatus("missing");
      return;
    }
    let cancelled = false;
    if (loadedIdRef.current !== venueId) {
      // Another venue: nothing of the last one may show under the new name.
      loadedIdRef.current = venueId;
      setVenue(null);
      setGames([]);
      setNotes([]);
      setNeighbours([]);
      setListsFailed(false);
      setStatus("loading");
    }

    void (async () => {
      const found = await fetchVenueById(venueId);
      if (cancelled) return;
      if (!found.data) {
        if (found.error) {
          setMessage(found.error.message);
          setStatus("error");
        } else {
          setStatus("missing");
        }
        return;
      }
      const v = found.data;
      setVenue(v);
      setStatus("ready");

      const { lat, lng } = v.center;
      const [g, n, around] = await Promise.all([
        fetchGamesNearPoint(lat, lng, GAMES_RADIUS_KM),
        fetchNotesNearby({ lat, lng, radiusKm: NOTES_RADIUS_KM }),
        fetchSportsVenuesFromDb(boxAround(lat, lng, NEIGHBOUR_BOX_METERS)).catch(() => null),
      ]);
      if (cancelled) return;
      setGames(g.data);
      setNotes(n.data);
      setListsFailed(Boolean(g.error || n.error));
      setNeighbours(
        around && around.status === "ok"
          ? around.geojson.features.map((f) => ({
              id: f.properties.id,
              lat: f.geometry.coordinates[1]!,
              lng: f.geometry.coordinates[0]!,
            }))
          : [],
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [venueId, viewerKey, nonce]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);

  const state: VenuePageState = useMemo(() => {
    if (status === "loading") return { status };
    if (status === "missing") return { status };
    if (status === "error" || !venue) return { status: "error", message: message || "Couldn't load this place." };
    const lists = venuePageLists({
      venue: { id: venue.id, lat: venue.center.lat, lng: venue.center.lng },
      neighbours,
      games,
      notes,
      // The map checks "has this ended?" once a minute too (mapMinuteEpoch).
      nowMs: minute * 60_000,
    });
    return { status: "ready", venue, lists, listsFailed };
  }, [status, venue, message, neighbours, games, notes, minute, listsFailed]);

  return { state, reload };
}
