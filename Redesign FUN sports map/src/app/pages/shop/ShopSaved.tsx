import { useEffect } from "react";
import { Link } from "react-router";
import { Heart } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { useQuery } from "../../../hooks/useCachedQuery";
import { SHOP_ME_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { ProductGrid, ProductGridSkeleton } from "../../components/shop/ProductCard";
import { SHOP_PRIMARY_BUTTON, ShopNotice, ShopPage } from "../../components/shop/ShopChrome";

/** /shop/saved — members only (RequireMember in main.tsx). */
export default function ShopSaved() {
  const { user } = useAuth();
  const saved = useQuery(user ? shopQueries.wishlist(user.id) : null, SHOP_ME_TTL_MS);

  useEffect(() => {
    const previous = document.title;
    document.title = "Saved · FUN Shop";
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <ShopPage title="Saved" eyebrow="FUN Shop" backTo="/shop" showSaved={false}>
      {saved.loading ? (
        <ProductGridSkeleton count={4} />
      ) : saved.error && !saved.data ? (
        <ShopNotice
          title="Couldn't load your saved items"
          body={saved.error.message}
          action={
            <button type="button" onClick={saved.refetch} className={SHOP_PRIMARY_BUTTON}>
              Try again
            </button>
          }
        />
      ) : (saved.data ?? []).length === 0 ? (
        <ShopNotice
          title="Nothing saved yet"
          body="Tap the heart on anything in the shop to keep it here — on every device you sign in on."
          action={
            <Link to="/shop" className={SHOP_PRIMARY_BUTTON}>
              <Heart className="size-4" aria-hidden /> Browse the shop
            </Link>
          }
        />
      ) : (
        <ProductGrid products={saved.data ?? []} heading="Saved products" />
      )}
    </ShopPage>
  );
}
