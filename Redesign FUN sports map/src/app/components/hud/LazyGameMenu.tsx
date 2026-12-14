import { lazy, Suspense, useEffect, useState } from "react";
import type { GameMenuProps } from "./GameMenu";

/** Loads the menu's code. Called on intent (pointer over the Orb), so the tap opens it at once. */
export const preloadGameMenu = () => import("./GameMenu");

const GameMenu = lazy(preloadGameMenu);

/**
 * The game menu, fetched only when someone reaches for it: most visits never open it, and the
 * map's first load should not pay for the shop's illustrations. Once opened it stays mounted,
 * so closing animates and reopening is instant.
 */
export function LazyGameMenu(props: GameMenuProps) {
  const [mounted, setMounted] = useState(props.open);
  useEffect(() => {
    if (props.open) setMounted(true);
  }, [props.open]);
  if (!mounted) return null;
  return (
    <Suspense fallback={null}>
      <GameMenu {...props} />
    </Suspense>
  );
}
