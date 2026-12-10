import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { LocateFixed, MapPin, Package, Search, Truck } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useMyProfile } from "../../../hooks/useMyProfile";
import { useQuery } from "../../../hooks/useCachedQuery";
import { getLastKnownCoords, locateOnce } from "../../../hooks/useGeolocation";
import { SHOP_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { EMPTY_FILTERS, shopBrowsePath } from "../../../lib/shop/filters";
import { formatPrice } from "../../../lib/shop/money";
import { gamesThisWeek, gearShelfTitle, sportCounts } from "../../../lib/shop/nearby";
import { SHOP_NEARBY_RADIUS_KM } from "../../../lib/shop/shopApi";
import { FREE_SHIPPING_THRESHOLD_CENTS } from "../../../lib/shop/shipping";
import { sportEmoji } from "../../../lib/sportVisuals";
import { NearbyGamesHero } from "../../components/shop/NearbyGamesHero";
import { ProductArt } from "../../components/shop/ProductVisuals";
import { ProductGridSkeleton, ProductShelf } from "../../components/shop/ProductCard";
import {
  SHOP_FOCUS,
  SHOP_PRIMARY_BUTTON,
  SHOP_SECONDARY_BUTTON,
  SHOP_SECTION_HEADING,
  ShopNotice,
  ShopPage,
  TestModeNote,
} from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";

const NO_SPORTS: string[] = [];

function ShopSearch() {
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(shopBrowsePath({ q: q.trim() }));
  };
  return (
    <form role="search" onSubmit={submit} className="flex max-w-lg gap-2">
      <label htmlFor="shop-search" className="sr-only">
        Search the shop
      </label>
      <div className="relative flex-1">
        <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          id="shop-search"
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Basketball shoes, yoga mat…"
          autoComplete="off"
          enterKeyHint="search"
          className={cn(
            "h-12 w-full rounded-full border border-white/10 bg-black/40 pl-11 pr-4 text-sm text-white placeholder:text-slate-400",
            SHOP_FOCUS,
          )}
        />
      </div>
      <button type="submit" className={SHOP_PRIMARY_BUTTON}>
        Search
      </button>
    </form>
  );
}

function Promises({ className }: { className?: string }) {
  return (
    <ul className={cn("flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-300", className)}>
      <li className="inline-flex items-center gap-1.5">
        <Truck className="size-4 text-primary" aria-hidden /> Free shipping over {formatPrice(FREE_SHIPPING_THRESHOLD_CENTS)}
      </li>
      <li className="inline-flex items-center gap-1.5">
        <Package className="size-4 text-primary" aria-hidden /> 30-day returns
      </li>
    </ul>
  );
}

/**
 * /shop — the storefront. Open to everyone: the catalog names no one, so a guest
 * browses, fills a bag and only meets an account at checkout.
 *
 * With games around the shopper (their last location from the map, or "Use my
 * location"), it opens on them — the "Map-native" direction: the sports in play, a
 * map of the week's games, and gear for the chosen sport. Without, the classic hero.
 */
export default function ShopHome() {
  const { user } = useAuth();
  const { athleteProfile } = useMyProfile();
  const mySports = user ? (athleteProfile.primarySports ?? NO_SPORTS) : NO_SPORTS;
  const home = useQuery(shopQueries.home(mySports), SHOP_TTL_MS);

  const [coords, setCoords] = useState(getLastKnownCoords);
  const [locating, setLocating] = useState<"idle" | "asking" | "unavailable">("idle");
  const near = useQuery(coords ? shopQueries.nearbyGames(coords) : null, SHOP_TTL_MS);
  const [now] = useState(() => new Date());
  const week = useMemo(() => (near.data ? gamesThisWeek(near.data, now) : []), [near.data, now]);
  const nearSports = useMemo(() => sportCounts(week), [week]);
  const [pickedSport, setPickedSport] = useState<string | null>(null);
  const activeSport = pickedSport && nearSports.some((s) => s.sport === pickedSport) ? pickedSport : (nearSports[0]?.sport ?? null);
  const gear = useQuery(activeSport ? shopQueries.search({ ...EMPTY_FILTERS, sport: activeSport }, 0) : null, SHOP_TTL_MS);
  const gearItems = (gear.data?.items ?? []).filter((c) => c.in_stock).slice(0, 10);
  const nearbyMode = coords != null && week.length > 0;
  const nearbyPending = coords != null && near.loading;

  useEffect(() => {
    const previous = document.title;
    document.title = "Shop · FUN";
    return () => {
      document.title = previous;
    };
  }, []);

  const gearUp = (sport: string) => {
    setPickedSport(sport);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    requestAnimationFrame(() =>
      document.getElementById("shop-gear")?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" }),
    );
  };

  const useMyLocation = async () => {
    setLocating("asking");
    const next = await locateOnce();
    if (next) {
      setCoords(next);
      setLocating("idle");
    } else {
      setLocating("unavailable");
    }
  };

  const data = home.data;

  return (
    <ShopPage title="FUN Shop" eyebrow="Gear for the next game" backTo="/" backLabel="Back to the map">
      {nearbyPending ? (
        <div className="h-[34rem] animate-pulse rounded-[32px] border border-white/[0.06] bg-white/[0.03] lg:h-[26rem]" aria-hidden />
      ) : nearbyMode && coords ? (
        <>
          <NearbyGamesHero
            center={coords}
            games={week}
            sports={nearSports}
            activeSport={activeSport}
            onPickSport={setPickedSport}
            onGearUp={gearUp}
            now={now}
          />
          <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="w-full sm:max-w-lg sm:flex-1">
              <ShopSearch />
            </div>
            <Promises />
          </div>
        </>
      ) : (
        <section className="relative overflow-hidden rounded-[32px] border border-white/[0.08] bg-gradient-to-br from-primary/15 via-white/[0.02] to-violet-500/10 px-5 py-8 sm:px-8 sm:py-10">
          <p className="text-[11px] font-black uppercase tracking-[0.25em] text-primary">Made to play</p>
          <h2 className="mt-2 max-w-xl text-3xl font-black uppercase italic leading-[0.95] tracking-tighter text-white sm:text-5xl">
            Gear up for the next game.
          </h2>
          <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-300">
            Shoes, kits and equipment picked for the sports people actually play on the map.
          </p>
          <div className="mt-6">
            <ShopSearch />
          </div>
          <Promises className="mt-6" />
          {coords == null ? (
            <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.08] bg-black/25 px-4 py-3">
              <MapPin className="size-4 shrink-0 text-primary" aria-hidden />
              <p className="min-w-0 flex-1 text-sm text-slate-300" aria-live="polite">
                {locating === "unavailable"
                  ? "Couldn't get your location. Allow it for this site to see gear for games near you."
                  : "See gear for the games happening near you."}
              </p>
              <button
                type="button"
                onClick={() => void useMyLocation()}
                disabled={locating === "asking"}
                className={cn(SHOP_SECONDARY_BUTTON, "min-h-11 px-4")}
              >
                <LocateFixed className="size-4" aria-hidden />
                {locating === "asking" ? "Locating…" : "Use my location"}
              </button>
            </div>
          ) : near.data && week.length === 0 ? (
            <p className="mt-6 flex flex-wrap items-center gap-2 text-sm text-slate-300">
              <MapPin className="size-4 shrink-0 text-primary" aria-hidden />
              No games within {SHOP_NEARBY_RADIUS_KM} km this week.
              <Link to="/" className="font-semibold text-primary underline underline-offset-4 hover:text-white">
                Start one on the map
              </Link>
            </p>
          ) : null}
        </section>
      )}

      {nearbyMode && activeSport && gearItems.length > 0 ? (
        <div id="shop-gear" className="scroll-mt-24">
          <ProductShelf
            title={gearShelfTitle(activeSport, week, now)}
            products={gearItems}
            seeAllTo={shopBrowsePath({ sport: activeSport })}
            seeAllLabel={`See all ${activeSport.toLowerCase()} gear`}
          />
        </div>
      ) : null}

      {home.loading ? (
        <div className="mt-10" role="status" aria-live="polite">
          <span className="sr-only">Loading the shop…</span>
          <ProductGridSkeleton count={8} />
        </div>
      ) : home.error && !data ? (
        <div className="mt-10">
          <ShopNotice
            title="Couldn't load the shop"
            body={home.error.message}
            action={
              <button type="button" onClick={home.refetch} className={SHOP_PRIMARY_BUTTON}>
                Try again
              </button>
            }
          />
        </div>
      ) : data ? (
        <>
          {data.categories.length > 0 ? (
            <section aria-labelledby="shop-departments" className="mt-10">
              <h2 id="shop-departments" className={cn(SHOP_SECTION_HEADING, "mb-3")}>
                Shop by department
              </h2>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {data.categories.map((c) => (
                  <li key={c.id}>
                    <Link
                      to={shopBrowsePath({ category: c.id })}
                      className={cn(
                        "group relative block aspect-[4/5] overflow-hidden rounded-3xl border border-white/[0.08] transition hover:border-primary/40",
                        SHOP_FOCUS,
                      )}
                    >
                      <ProductArt
                        imagePath={c.image_path}
                        alt=""
                        hex="#1d2841"
                        categoryId={c.id}
                        className="transition-transform duration-[var(--dur-panel)] group-hover:scale-[1.04]"
                      />
                      <span className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent p-4">
                        <span className="block text-base font-black uppercase italic tracking-tighter text-white">{c.name}</span>
                        <span className="text-xs text-slate-300">{c.count} products</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <ProductShelf
            title="For your sports"
            note={mySports.length > 0 ? `Because you play ${mySports.slice(0, 2).join(" and ")}` : undefined}
            products={data.for_you}
            seeAllTo={mySports[0] ? shopBrowsePath({ sport: mySports[0] }) : undefined}
          />
          <ProductShelf title="Featured" products={data.featured} seeAllTo={shopBrowsePath({ sort: "featured" })} />

          {data.sports.length > 0 ? (
            <section aria-labelledby="shop-sports" className="mt-10">
              <h2 id="shop-sports" className={cn(SHOP_SECTION_HEADING, "mb-3")}>
                Shop by sport
              </h2>
              <ul className="flex flex-wrap gap-2">
                {data.sports.slice(0, 14).map((s) => (
                  <li key={s.id}>
                    <Link
                      to={shopBrowsePath({ sport: s.id })}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-4 text-sm text-slate-200 transition hover:border-primary/40 hover:text-white",
                        SHOP_FOCUS,
                      )}
                    >
                      <span aria-hidden>{sportEmoji(s.id)}</span>
                      {s.id}
                      <span className="text-xs text-slate-400">{s.count}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <ProductShelf title="New arrivals" products={data.new_arrivals} seeAllTo={shopBrowsePath({ sort: "newest" })} />
          <ProductShelf title="On sale" products={data.on_sale} seeAllTo={shopBrowsePath({ onSale: true })} />

          <nav aria-label="Your shop" className="mt-12 flex flex-wrap gap-3">
            <Link to="/shop/orders" className={cn("inline-flex min-h-11 items-center rounded-full border border-white/10 px-4 text-sm text-slate-300 hover:text-white", SHOP_FOCUS)}>
              Your orders
            </Link>
            <Link to="/shop/saved" className={cn("inline-flex min-h-11 items-center rounded-full border border-white/10 px-4 text-sm text-slate-300 hover:text-white", SHOP_FOCUS)}>
              Saved items
            </Link>
            <Link to="/terms-of-sale" className={cn("inline-flex min-h-11 items-center rounded-full border border-white/10 px-4 text-sm text-slate-300 hover:text-white", SHOP_FOCUS)}>
              Terms of sale
            </Link>
          </nav>
          <TestModeNote className="mt-4 max-w-xl" />
        </>
      ) : null}
    </ShopPage>
  );
}
