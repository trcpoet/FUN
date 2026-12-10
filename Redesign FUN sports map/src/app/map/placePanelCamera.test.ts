import { describe, it, expect } from "vitest";
import { placePanelCameraOffset, placePanelWidthPx } from "./placePanelCamera";
import { PLACE_PANEL_MIN_WIDTH_PX, PLACE_PANEL_MOBILE_OFFSET_Y_PX } from "./mapConfig";

describe("placePanelWidthPx", () => {
  it("is half the window on a wide screen", () => {
    expect(placePanelWidthPx(1440)).toBe(720);
    expect(placePanelWidthPx(1920)).toBe(960);
  });

  it("never drops below the readable minimum", () => {
    expect(placePanelWidthPx(768)).toBe(PLACE_PANEL_MIN_WIDTH_PX);
  });

  it("never exceeds the window", () => {
    expect(placePanelWidthPx(360)).toBe(360);
    expect(placePanelWidthPx(0)).toBe(0);
    expect(placePanelWidthPx(Number.NaN)).toBe(0);
  });
});

describe("placePanelCameraOffset", () => {
  it("keeps the old downward nudge on a phone, where the panel covers the map", () => {
    expect(placePanelCameraOffset(true, 390)).toEqual([0, PLACE_PANEL_MOBILE_OFFSET_Y_PX]);
  });

  it("puts the selection in the middle of the visible right half", () => {
    // Panel 0–720, visible 720–1440, centre 1080: 360px right of the container's centre.
    expect(placePanelCameraOffset(false, 1440)).toEqual([360, 0]);
  });

  it("accounts for the minimum width on a narrow desktop", () => {
    // Panel 0–400, visible 400–800, centre 600: 200px right of 400.
    expect(placePanelCameraOffset(false, 800)).toEqual([200, 0]);
  });

  it("does not shift when nothing of the map is visible", () => {
    expect(placePanelCameraOffset(false, 400)).toEqual([0, 0]);
  });
});
