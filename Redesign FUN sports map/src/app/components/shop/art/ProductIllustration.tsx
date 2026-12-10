import { useId } from "react";
import { tones, type ArtSpec } from "../../../../lib/shop/art";
import { APPAREL } from "./apparel";
import { GEAR } from "./gear";
import type { Drawing } from "./kit";
import { SHOES } from "./shoes";

/** Every drawing by `ArtKind`; `drawings.test.ts` checks none is missing. */
export const DRAWINGS: Record<string, Drawing> = { ...SHOES, ...APPAREL, ...GEAR };

/**
 * One product, drawn in its colorway. Decorative to assistive tech — the element
 * around it carries the name (see ProductArt).
 */
export function ProductIllustration({ spec, className }: { spec: ArtSpec; className?: string }) {
  // Several illustrations share a page; their gradient ids must not collide.
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const u = (name: string) => `art${id}-${name}`;
  const Draw = DRAWINGS[spec.kind];
  if (!Draw) return null;
  return (
    <svg viewBox="0 0 400 400" className={className} aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id={u("ground")}>
          <stop offset="0" stopColor="#0b0f1a" stopOpacity="0.3" />
          <stop offset="1" stopColor="#0b0f1a" stopOpacity="0" />
        </radialGradient>
      </defs>
      <Draw P={tones(spec.p)} A={tones(spec.a)} T={tones(spec.t)} u={u} />
    </svg>
  );
}
