import { useCallback } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import type { SignInGateAction } from "../SignInGate";
import { resolveHudAction, type HudItemId, type HudSurface } from "./hudNav";

export type HudNavigationOptions = {
  surface: HudSurface;
  isGuest: boolean;
  /** Ask a guest to sign in, then return them to `returnTo`. */
  onGate: (action: SignInGateAction, returnTo: string) => void;
  /** On the map: open the Nearby tracker in place. */
  onOpenNearby?: () => void;
  /** On the map: open the messenger in place. */
  onOpenMessages?: () => void;
};

/** What a menu tap does — the same everywhere the game menu opens. */
export function useHudNavigation({ surface, isGuest, onGate, onOpenNearby, onOpenMessages }: HudNavigationOptions) {
  const navigate = useNavigate();
  return useCallback(
    (id: HudItemId) => {
      const action = resolveHudAction(id, { isGuest, surface });
      switch (action.kind) {
        case "soon":
          // The tracker's page is the next pillar; until it exists, say so rather than open an
          // empty screen.
          toast("Workout tracker is coming soon", {
            id: "workouts-soon",
            description: "Log workouts, track your PRs and see your training week — right next to the map.",
          });
          return;
        case "gate":
          onGate(action.action, action.returnTo);
          return;
        case "openNearby":
          onOpenNearby?.();
          return;
        case "openMessages":
          onOpenMessages?.();
          return;
        case "navigate":
          navigate(action.to);
          return;
      }
    },
    [surface, isGuest, onGate, onOpenNearby, onOpenMessages, navigate],
  );
}
