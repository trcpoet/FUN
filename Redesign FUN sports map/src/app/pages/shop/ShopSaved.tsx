import { useEffect } from "react";
import { Link } from "react-router";
import { Heart, Smartphone } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useQuery } from "../../../hooks/useCachedQuery";
import { useGuestSaved } from "../../../hooks/useShopSaved";
import { profileAuthPath } from "../../../lib/guestAccess";
import { SHOP_ME_TTL_MS, SHOP_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { ProductGrid, ProductGridSkeleton } from "../../components/shop/ProductCard";
import { SHOP_FOCUS, SHOP_PRIMARY_BUTTON, ShopNotice, ShopPage } from "../../components/shop/ShopChrome";
import { cn } from "../../components/ui/utils";

/**
 * /shop/saved — open to everyone. A member sees their saved list from the server; a
 * guest sees what they saved on this device, and how to keep it everywhere.
 */
export default function ShopSaved() {
  const { user, loading: authLoading } = useAuth();
  const guest = useGuestSaved();
  const member = useQuery(user ? shopQueries.wishlist(user.id) : null, SHOP_ME_TTL_MS);
  const device = useQuery(!user && guest.ids.length > 0 ? shopQueries.savedCards(guest.ids) : null, SHOP_TTL_MS);
  const query = user ? member : device;
  const items = user ? (member.data ?? []) : guest.ids.length > 0 ? (device.data ?? []) : [];

  useEffect(() => {
    const previous = document.title;
    document.title = "Saved · FUN Shop";
    return () => {
      document.title = previous;
    };
  }, []);

  const guestNote =
    !authLoading && !user ? (
      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-sm text-slate-300">
        <Smartphone className="size-4 shrink-0 text-primary" aria-hidden />
        <p className="min-w-0 flex-1">Saved on this device. Sign in to keep them on every device you use.</p>
        <Link
          to={profileAuthPath("signin")}
          state={{ from: "/shop/saved" }}
          className={cn("inline-flex min-h-11 items-center rounded-full px-3 font-semibold text-primary underline underline-offset-4 hover:text-white", SHOP_FOCUS)}
        >
          Sign in
        </Link>
      </div>
    ) : null;

  return (
    <ShopPage title="Saved" eyebrow="FUN Shop" backTo="/shop" showSaved={false}>
      {guestNote}
      {authLoading || query.loading ? (
        <ProductGridSkeleton count={4} />
      ) : query.error && !query.data ? (
        <ShopNotice
          title="Couldn't load your saved items"
          body={query.error.message}
          action={
            <button type="button" onClick={query.refetch} className={SHOP_PRIMARY_BUTTON}>
              Try again
            </button>
          }
        />
      ) : items.length === 0 ? (
        <ShopNotice
          title="Nothing saved yet"
          body={
            user
              ? "Tap the heart on anything in the shop to keep it here — on every device you sign in on."
              : "Tap the heart on anything in the shop to keep it here."
          }
          action={
            <Link to="/shop" className={SHOP_PRIMARY_BUTTON}>
              <Heart className="size-4" aria-hidden /> Browse the shop
            </Link>
          }
        />
      ) : (
        <ProductGrid products={items} heading="Saved products" />
      )}
    </ShopPage>
  );
}
