import { useEffect, useState } from "react";
import { useLocation } from "react-router";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { toggleShopWishlist } from "../../../lib/api";
import { cacheInvalidate } from "../../../lib/requestCache";
import { useQuery } from "../../../hooks/useCachedQuery";
import { SHOP_ME_PREFIX, SHOP_ME_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { beginToggle, likeStateFrom, revertToggle, settleToggle, syncFromServer, type LikeState } from "../../lib/likeState";
import { SignInGate } from "../SignInGate";
import { cn } from "../ui/utils";
import { SHOP_FOCUS } from "./ShopChrome";

/**
 * Save for later. A member's heart flips instantly and settles on the server's
 * answer (the shared likeState bookkeeping, so a refetch mid-tap can't un-press it).
 * A guest gets the sign-in sheet, and comes back to this product afterwards.
 */
export function WishlistButton({
  productId,
  productName,
  userId,
  className,
}: {
  productId: string;
  productName: string;
  userId: string | null;
  className?: string;
}) {
  const location = useLocation();
  const ids = useQuery(userId ? shopQueries.wishlistIds(userId) : null, SHOP_ME_TTL_MS);
  const savedOnServer = Boolean(ids.data?.includes(productId));
  const [state, setState] = useState<LikeState>(() => likeStateFrom({ liked_by_me: savedOnServer }));
  const [gate, setGate] = useState(false);

  useEffect(() => {
    setState((s) => syncFromServer(s, { liked_by_me: savedOnServer }));
  }, [savedOnServer]);

  const toggle = async () => {
    if (!userId) {
      setGate(true);
      return;
    }
    if (state.pending) return;
    setState(beginToggle);
    const { saved, error } = await toggleShopWishlist(productId);
    if (error) {
      setState(revertToggle);
      toast.error(error.message, { id: "shop-save" });
      return;
    }
    setState((s) => settleToggle(s, saved));
    cacheInvalidate(`${SHOP_ME_PREFIX}${userId}:wishlist`);
    ids.mutate((prev) => {
      const rest = (prev ?? []).filter((id) => id !== productId);
      return saved ? [productId, ...rest] : rest;
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-pressed={state.liked}
        aria-label={state.liked ? `Saved: ${productName}. Remove from saved` : `Save ${productName}`}
        className={cn(
          "flex size-11 items-center justify-center rounded-full border transition",
          state.liked
            ? "border-rose-400/50 bg-rose-500/15 text-rose-300"
            : "border-white/15 bg-white/[0.04] text-slate-200 hover:border-rose-400/40 hover:text-rose-300",
          SHOP_FOCUS,
          className,
        )}
      >
        <Heart className={cn("size-5", state.liked && "fill-current")} aria-hidden />
      </button>
      <SignInGate
        action={gate ? "save" : null}
        returnTo={`${location.pathname}${location.search}`}
        onClose={() => setGate(false)}
      />
    </>
  );
}
