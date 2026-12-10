import { useEffect, useSyncExternalStore } from "react";
import { bindSavedOwner, getSavedSnapshot, subscribeSaved } from "../lib/shop/savedStore";

/** A guest's saves on this device (empty for a member, whose saves are the server's). */
export function useGuestSaved() {
  return useSyncExternalStore(subscribeSaved, getSavedSnapshot, getSavedSnapshot);
}

/**
 * Keeps the saved store pointed at whoever is signed in, so a guest's saves are
 * folded into their account the moment they sign in — wherever that happens.
 */
export function useBindShopSaved(userId: string | null, authLoading: boolean) {
  useEffect(() => {
    if (!authLoading) bindSavedOwner(userId);
  }, [userId, authLoading]);
}
