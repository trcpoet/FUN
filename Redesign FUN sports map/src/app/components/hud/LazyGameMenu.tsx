import { lazy, Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { recoverFromStaleChunk } from "../../../lib/staleChunk";
import { ChunkBoundary } from "./ChunkBoundary";
import type { GameMenuProps } from "./GameMenu";

/** Loads the menu's code. Called on intent (pointer over the Orb), so the tap opens it at once. */
export const preloadGameMenu = () => import("./GameMenu");

/** A fresh lazy wrapper: React keeps a rejected import forever, so a retry needs a new one. */
const makeGameMenu = () => lazy(preloadGameMenu);

/**
 * The game menu, fetched only when someone reaches for it: most visits never open it, and the
 * map's first load should not pay for the shop's illustrations. Once opened it stays mounted,
 * so closing animates and reopening is instant.
 */
export function LazyGameMenu(props: GameMenuProps) {
  const { open, onOpenChange } = props;
  const [mounted, setMounted] = useState(open);
  const [attempt, setAttempt] = useState(0);
  const [GameMenu, setGameMenu] = useState(makeGameMenu);

  useEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  if (!mounted) return null;
  return (
    <ChunkBoundary
      key={attempt}
      onError={(error) => {
        // A failed download stays the menu's problem, not the screen's. A deploy replaced the
        // file: reload once, as the routes do. Otherwise say so, close, and let the next tap try
        // a fresh download.
        if (recoverFromStaleChunk(error)) return;
        toast.error("Couldn't open the menu", {
          id: "menu-load",
          description: "Check your connection and try again.",
        });
        onOpenChange(false);
        setMounted(false);
        setGameMenu(makeGameMenu);
        setAttempt((n) => n + 1);
      }}
    >
      <Suspense fallback={null}>
        <GameMenu {...props} />
      </Suspense>
    </ChunkBoundary>
  );
}
