import { useEffect, useSyncExternalStore } from "react";
import { cartCount } from "../lib/shop/cart";
import {
  addCartItem,
  bindCartOwner,
  getCartSnapshot,
  removeCartItem,
  setCartItemQuantity,
  subscribeCart,
} from "../lib/shop/cartStore";

/** The bag, live: the same snapshot for every component that shows it. */
export function useShopCart() {
  const cart = useSyncExternalStore(subscribeCart, getCartSnapshot, getCartSnapshot);
  return {
    items: cart.items,
    count: cartCount(cart.items),
    owner: cart.owner,
    synced: cart.synced,
    add: addCartItem,
    setQuantity: setCartItemQuantity,
    remove: removeCartItem,
  };
}

/** Units in the bag, for badges — re-renders only when the bag changes. */
export function useShopCartCount(): number {
  const cart = useSyncExternalStore(subscribeCart, getCartSnapshot, getCartSnapshot);
  return cartCount(cart.items);
}

/**
 * Keeps the bag pointed at whoever is signed in. Mounted once, beside the routes,
 * so a guest's bag is folded into their account the moment they sign in — wherever
 * in the app that happens.
 */
export function useBindShopCart(userId: string | null, authLoading: boolean) {
  useEffect(() => {
    if (!authLoading) bindCartOwner(userId);
  }, [userId, authLoading]);
}
