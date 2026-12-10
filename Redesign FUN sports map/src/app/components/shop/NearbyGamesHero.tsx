import { useState } from "react";
import { Link } from "react-router";
import { MapPin } from "lucide-react";
import { sportEmoji } from "../../../lib/sportVisuals";
import { SHOP_NEARBY_RADIUS_KM } from "../../../lib/shop/shopApi";
import { gameTimeLabel, spotsLabel, type NearbyGame } from "../../../lib/shop/nearby";
import { coarse, fitZoom, pinPosition, staticMapUrl, type LngLat } from "../../../lib/shop/staticMap";
import { MAP_STYLE_URL } from "../../map/mapConfig";
import { cn } from "../ui/utils";
import { SHOP_FOCUS, SHOP_PRIMARY_BUTTON } from "./ShopChrome";

const MAPBOX_TOKEN = (import.meta.env.VITE_MAPBOX_ACCESS_TOKEN as string | undefined)?.trim() || undefined;
const MAP_W = 640;
const MAP_H = 480;

/**
 * The games around the shopper on a small map in the app's own style: one static
 * image (no map library on shop pages), pins drawn over it, and the next game for the
 * chosen sport as a card. Pins are decoration — the card and the chips carry the facts.
 */
function GamesMapCard({
  center,
  games,
  activeSport,
  next,
  now,
  onGearUp,
}: {
  center: LngLat;
  games: NearbyGame[];
  activeSport: string | null;
  next: NearbyGame | null;
  now: Date;
  onGearUp: (sport: string) => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const c = coarse(center);
  const points = games.filter((g) => Number.isFinite(g.lat) && Number.isFinite(g.lng)).map((g) => ({ g, p: { lng: g.lng, lat: g.lat } }));
  const zoom = fitZoom(c, points.map((x) => x.p), MAP_W, MAP_H, 40);
  const url = imageFailed ? null : staticMapUrl({ style: MAP_STYLE_URL, token: MAPBOX_TOKEN, center: c, zoom, width: MAP_W, height: MAP_H });

  // Phone: the next game sits under the map, so it doesn't cover it. Wider: over its corner.
  return (
    <div className="relative">
    <div className="relative aspect-[4/3] overflow-hidden rounded-[28px] border border-primary/20 bg-[#070b14] shadow-[0_0_40px_-12px_rgba(0,242,254,0.35)]">
      {url ? (
        <img
          src={url}
          alt=""
          aria-hidden
          decoding="async"
          onError={() => setImageFailed(true)}
          className="absolute inset-0 size-full object-cover opacity-90"
        />
      ) : (
        <div
          aria-hidden
          className="absolute inset-0 bg-[linear-gradient(rgba(0,242,254,0.06)_1px,transparent_1px),linear-gradient(90deg,rgba(0,242,254,0.06)_1px,transparent_1px)] bg-[size:40px_40px]"
        />
      )}
      <div aria-hidden className="absolute inset-0 bg-[radial-gradient(80%_70%_at_50%_45%,transparent_40%,rgba(5,8,15,0.65)_100%)]" />

      {points.map(({ g, p }) => {
        const pos = pinPosition(c, p, zoom, MAP_W, MAP_H);
        if (pos.x < 0 || pos.x > 1 || pos.y < 0 || pos.y > 1) return null;
        const active = g.sport === activeSport;
        const isNext = next?.id === g.id;
        return (
          <span
            key={g.id}
            aria-hidden
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
          >
            {isNext ? <span className="absolute inset-0 rounded-full bg-primary/60 motion-safe:animate-ping" /> : null}
            <span
              className={cn(
                "relative block rounded-full border border-white/70",
                active ? "size-3.5 bg-primary shadow-[0_0_14px_rgba(0,242,254,0.95)]" : "size-2.5 bg-sky-200/70",
              )}
            />
          </span>
        );
      })}

    </div>
      {next ? (
        <div className="mt-3 rounded-2xl border border-white/10 bg-[#0a0f1c]/85 p-3.5 backdrop-blur-xl sm:absolute sm:bottom-4 sm:left-4 sm:mt-0 sm:max-w-[19rem]">
          <p className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest">
            {next.status === "live" ? (
              <span className="rounded-full bg-[#ff6a00] px-2 py-0.5 text-[10px] font-black text-slate-950">Live now</span>
            ) : (
              <span className="text-primary">{gameTimeLabel(next, now)}</span>
            )}
          </p>
          <p className="mt-1 truncate text-sm font-semibold text-white">{next.title || `Pickup ${next.sport.toLowerCase()}`}</p>
          <p className="truncate text-xs text-slate-300">
            <span aria-hidden>{sportEmoji(next.sport)}</span> {next.sport}
            {next.location_label ? ` · ${next.location_label}` : ""} · {spotsLabel(next)}
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => onGearUp(next.sport)} className={cn(SHOP_PRIMARY_BUTTON, "min-h-10 flex-1 px-4 text-xs")}>
              Gear up
            </button>
            <Link
              to={`/?sport=${encodeURIComponent(next.sport)}`}
              className={cn(
                "inline-flex min-h-10 items-center justify-center rounded-full border border-white/15 px-4 text-xs font-semibold text-slate-200 transition hover:border-primary/40 hover:text-white",
                SHOP_FOCUS,
              )}
            >
              See on map
            </Link>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * The storefront's top when there are games nearby (the "Map-native" direction): what
 * is on this week, chips for each sport in play, and the map. Choosing a sport picks
 * the gear shelf below.
 */
export function NearbyGamesHero({
  center,
  games,
  sports,
  activeSport,
  onPickSport,
  onGearUp,
  now,
}: {
  center: LngLat;
  /** This week's games, soonest first (gamesThisWeek). */
  games: NearbyGame[];
  sports: { sport: string; count: number }[];
  activeSport: string | null;
  onPickSport: (sport: string) => void;
  onGearUp: (sport: string) => void;
  now: Date;
}) {
  const next = games.find((g) => g.sport === activeSport) ?? games[0] ?? null;
  return (
    <section
      aria-labelledby="shop-near-title"
      className="relative overflow-hidden rounded-[32px] border border-white/[0.08] bg-gradient-to-br from-primary/[0.12] via-white/[0.02] to-transparent p-5 sm:p-8"
    >
      <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr] lg:items-center lg:gap-10">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/30 px-3 py-1.5 text-[11px] font-bold uppercase tracking-widest text-slate-200">
            <MapPin className="size-3.5 text-primary" aria-hidden />
            Within {SHOP_NEARBY_RADIUS_KM} km · {games.length} {games.length === 1 ? "game" : "games"} this week
          </p>
          <h2
            id="shop-near-title"
            className="mt-4 max-w-md text-4xl font-black uppercase italic leading-[0.92] tracking-tighter text-white sm:text-5xl"
          >
            Gear for the games near you
          </h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-300">
            What's on around you this week, and what to bring to it.
          </p>
          <div role="group" aria-label="Sports near you" className="mt-5 flex flex-wrap gap-2">
            {sports.slice(0, 6).map((s) => (
              <button
                key={s.sport}
                type="button"
                aria-pressed={s.sport === activeSport}
                aria-label={`${s.sport}, ${s.count} ${s.count === 1 ? "game" : "games"}`}
                onClick={() => onPickSport(s.sport)}
                className={cn(
                  "inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm transition",
                  s.sport === activeSport
                    ? "border-primary/60 bg-primary/15 text-white"
                    : "border-white/10 bg-white/[0.03] text-slate-200 hover:border-white/30",
                  SHOP_FOCUS,
                )}
              >
                <span aria-hidden>{sportEmoji(s.sport)}</span>
                {s.sport}
                <span aria-hidden className="rounded-full bg-white/10 px-1.5 text-xs tabular-nums text-slate-200">
                  {s.count}
                </span>
              </button>
            ))}
          </div>
        </div>
        <GamesMapCard center={center} games={games} activeSport={activeSport} next={next} now={now} onGearUp={onGearUp} />
      </div>
    </section>
  );
}
