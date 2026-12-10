import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { Heart } from "lucide-react";
import { toast } from "sonner";
import { toggleShopWishlist } from "../../../lib/api";
import { profileAuthPath } from "../../../lib/guestAccess";
import { cacheInvalidate } from "../../../lib/requestCache";
import { useQuery } from "../../../hooks/useCachedQuery";
import { useGuestSaved } from "../../../hooks/useShopSaved";
import { toggleGuestSave } from "../../../lib/shop/savedStore";
import { SHOP_ME_PREFIX, SHOP_ME_TTL_MS, shopQueries } from "../../../lib/shop/shopQueries";
import { beginToggle, likeStateFrom, revertToggle, settleToggle, syncFromServer, type LikeState } from "../../lib/likeState";
import { cn } from "../ui/utils";
import { SHOP_FOCUS } from "./ShopChrome";

/** The "saved on this device" hint, once per visit. */
let toldGuestAboutSaves = false;

/**
 * Save for later. A member's heart flips instantly and settles on the server's
 * answer (the shared likeState bookkeeping, so a refetch mid-tap can't un-press it).
 * A guest's heart saves on this device, like the bag, and signing in brings those
 * saves into the account.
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
  const navigate = useNavigate();
  const guest = useGuestSaved();
  const ids = useQuery(userId ? shopQueries.wishlistIds(userId) : null, SHOP_ME_TTL_MS);
  const savedOnServer = Boolean(ids.data?.includes(productId));
  const [state, setState] = useState<LikeState>(() => likeStateFrom({ liked_by_me: savedOnServer }));
  const savedOnDevice = !userId && guest.ids.includes(productId.toLowerCase());

  useEffect(() => {
    setState((s) => syncFromServer(s, { liked_by_me: savedOnServer }));
  }, [savedOnServer]);

  const toggle = async () => {
    if (!userId) {
      const saved = toggleGuestSave(productId);
      if (saved && !toldGuestAboutSaves) {
        toldGuestAboutSaves = true;
        toast("Saved on this device", {
          id: "shop-save",
          description: "Sign in to keep your saved gear on every device.",
          action: {
            label: "Sign in",
            onClick: () => navigate(profileAuthPath("signin"), { state: { from: `${location.pathname}${location.search}` } }),
          },
        });
      }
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

  const pressed = userId ? state.liked : savedOnDevice;

  return (
    <>
      <button
        type="button"
        onClick={() => void toggle()}
        aria-pressed={pressed}
        aria-label={pressed ? `Saved: ${productName}. Remove from saved` : `Save ${productName}`}
        className={cn(
          "flex size-11 items-center justify-center rounded-full border transition",
          pressed
            ? "border-rose-400/50 bg-rose-500/15 text-rose-300"
            : "border-white/15 bg-white/[0.04] text-slate-200 hover:border-rose-400/40 hover:text-rose-300",
          SHOP_FOCUS,
          className,
        )}
      >
        <Heart className={cn("size-5", pressed && "fill-current")} aria-hidden />
      </button>
    </>
  );
}
