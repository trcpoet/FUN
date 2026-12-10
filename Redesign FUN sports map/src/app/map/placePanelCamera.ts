import {
  PLACE_PANEL_FRACTION,
  PLACE_PANEL_MIN_WIDTH_PX,
  PLACE_PANEL_MOBILE_OFFSET_Y_PX,
} from "./mapConfig";

/**
 * How wide the place panel is on a wide screen, in CSS pixels.
 *
 * Half the window, but never narrower than the minimum and never wider than
 * the window itself (a 400px minimum on a 390px phone would overflow — though
 * phones get the full-screen layout and never ask).
 */
export function placePanelWidthPx(viewportWidth: number): number {
  if (!Number.isFinite(viewportWidth) || viewportWidth <= 0) return 0;
  const wanted = Math.max(PLACE_PANEL_MIN_WIDTH_PX, Math.round(viewportWidth * PLACE_PANEL_FRACTION));
  return Math.min(wanted, viewportWidth);
}

/**
 * The `offset` to pass to `map.easeTo` so a selection lands where it can be seen.
 *
 * On a wide screen the panel covers the left part of the map, so centring the
 * selection would put it under the panel. Mapbox's `offset` shifts the target
 * relative to the container's centre; shifting it right by half the panel puts
 * it in the middle of the strip that is still visible.
 *
 * On a phone the panel covers everything, so the camera keeps the nudge it has
 * always had: the selection is where you expect it when the panel closes.
 */
export function placePanelCameraOffset(
  isMobile: boolean,
  viewportWidth: number,
  containerWidth: number = viewportWidth,
): [number, number] {
  if (isMobile) return [0, PLACE_PANEL_MOBILE_OFFSET_Y_PX];
  const panel = placePanelWidthPx(viewportWidth);
  if (panel <= 0 || containerWidth <= panel) return [0, 0];
  const visibleCentre = panel + (containerWidth - panel) / 2;
  return [Math.round(visibleCentre - containerWidth / 2), 0];
}
