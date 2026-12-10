import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { Package, Search, Truck } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useMyProfile } from "../../../hooks/useMyProfile";
import { useQuery } from "../../../hooks/useCachedQuery";
import { SHOP_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { shopBrowsePath } from "../../../lib/shop/filters";
import { formatPrice } from "../../../lib/shop/money";
import { FREE_SHIPPING_THRESHOLD_CENTS } from "../../../lib/shop/shipping";
import { sportEmoji } from "../../../lib/sportVisuals";
import { ProductArt } from "../../components/shop/ProductVisuals";
import { ProductGridSkeleton, ProductShelf } from "../../components/shop/ProductCard";
import { SHOP_FOCUS, SHOP_PRIMARY_BUTTON, ShopNotice, ShopPage, TestModeNote } from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";

const NO_SPORTS: string[] = [];

/**
 * /shop — the storefront. Open to everyone: the catalog names no one, so a guest
 * browses, fills a bag and only meets an account at checkout.
 */
export default function ShopHome() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { athleteProfile } = useMyProfile();
  const sports = user ? (athleteProfile.primarySports ?? NO_SPORTS) : NO_SPORTS;
  const home = useQuery(shopQueries.home(sports), SHOP_TTL_MS);
  const [q, setQ] = useState("");

  useEffect(() => {
    const previous = document.title;
    document.title = "Shop · FUN";
    return () => {
      document.title = previous;
    };
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(shopBrowsePath({ q: q.trim() }));
  };

  const data = home.data;

  return (
    <ShopPage title="FUN Shop" eyebrow="Gear for the next game" backTo="/" backLabel="Back to the map">
      <section className="relative overflow-hidden rounded-[32px] border border-white/[0.08] bg-gradient-to-br from-primary/15 via-white/[0.02] to-violet-500/10 px-5 py-8 sm:px-8 sm:py-10">
        <p className="text-[11px] font-black uppercase tracking-[0.25em] text-primary">Made to play</p>
        <h2 className="mt-2 max-w-xl text-3xl font-black uppercase italic leading-[0.95] tracking-tighter text-white sm:text-5xl">
          Gear up for the next game.
        </h2>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-300">
          Shoes, kits and equipment picked for the sports people actually play on the map.
        </p>
        <form role="search" onSubmit={submit} className="mt-6 flex max-w-lg gap-2">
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
        <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-300">
          <li className="inline-flex items-center gap-1.5">
            <Truck className="size-4 text-primary" aria-hidden /> Free shipping over {formatPrice(FREE_SHIPPING_THRESHOLD_CENTS)}
          </li>
          <li className="inline-flex items-center gap-1.5">
            <Package className="size-4 text-primary" aria-hidden /> 30-day returns
          </li>
        </ul>
      </section>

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
              <h2 id="shop-departments" className="mb-3 text-lg font-black uppercase italic tracking-tighter text-white">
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
            note={sports.length > 0 ? `Because you play ${sports.slice(0, 2).join(" and ")}` : undefined}
            products={data.for_you}
            seeAllTo={sports[0] ? shopBrowsePath({ sport: sports[0] }) : undefined}
          />
          <ProductShelf title="Featured" products={data.featured} seeAllTo={shopBrowsePath({ sort: "featured" })} />

          {data.sports.length > 0 ? (
            <section aria-labelledby="shop-sports" className="mt-10">
              <h2 id="shop-sports" className="mb-3 text-lg font-black uppercase italic tracking-tighter text-white">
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
