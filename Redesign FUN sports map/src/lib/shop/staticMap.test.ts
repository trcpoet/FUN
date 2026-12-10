import { describe, expect, it } from "vitest";
import { coarse, fitZoom, pinPosition, project, staticMapUrl } from "./staticMap";

describe("project", () => {
  it("puts null island at the middle of the world and grows by 2x per zoom", () => {
    expect(project({ lng: 0, lat: 0 }, 0)).toEqual({ x: 256, y: 256 });
    expect(project({ lng: 0, lat: 0 }, 1)).toEqual({ x: 512, y: 512 });
    expect(project({ lng: 180, lat: 0 }, 0).x).toBe(512);
    expect(project({ lng: 0, lat: 85.05112878 }, 0).y).toBeCloseTo(0, 3);
  });
});

describe("pinPosition", () => {
  const austin = { lng: -97.75, lat: 30.27 };
  it("puts the center in the middle and east/north where they belong", () => {
    expect(pinPosition(austin, austin, 12, 600, 450)).toEqual({ x: 0.5, y: 0.5 });
    const ne = pinPosition(austin, { lng: -97.74, lat: 30.28 }, 12, 600, 450);
    expect(ne.x).toBeGreaterThan(0.5);
    expect(ne.y).toBeLessThan(0.5);
  });
});

describe("fitZoom", () => {
  const center = { lng: -97.75, lat: 30.27 };
  it("zooms in on close games and out for spread-out ones, within bounds", () => {
    const close = fitZoom(center, [{ lng: -97.751, lat: 30.271 }], 600, 450);
    const far = fitZoom(center, [{ lng: -97.6, lat: 30.4 }], 600, 450);
    expect(close).toBe(14);
    expect(far).toBeLessThan(close);
    expect(far).toBeGreaterThanOrEqual(9);
    for (const p of [{ lng: -97.6, lat: 30.4 }]) {
      const pos = pinPosition(center, p, far, 600, 450);
      expect(pos.x).toBeLessThanOrEqual(1 - 32 / 600 + 1e-9);
      expect(pos.y).toBeGreaterThanOrEqual(32 / 450 - 1e-9);
    }
  });

  it("has a sensible default with nothing to fit", () => {
    expect(fitZoom(center, [], 600, 450)).toBe(12);
  });
});

describe("staticMapUrl", () => {
  const base = { token: "pk.test", center: { lng: -97.7512, lat: 30.2678 }, zoom: 11.5, width: 640, height: 480 };
  it("builds a Static Images URL for a mapbox:// style", () => {
    expect(staticMapUrl({ ...base, style: "mapbox://styles/someone/abc123" })).toBe(
      "https://api.mapbox.com/styles/v1/someone/abc123/static/-97.7512,30.2678,11.50,0/640x480@2x?access_token=pk.test",
    );
  });

  it("returns null without a token or for a style it can't address", () => {
    expect(staticMapUrl({ ...base, token: " ", style: "mapbox://styles/someone/abc123" })).toBeNull();
    expect(staticMapUrl({ ...base, style: "https://example.com/style.json" })).toBeNull();
  });

  it("caps the size at what the API serves", () => {
    expect(staticMapUrl({ ...base, width: 2000, height: 900, style: "mapbox://styles/a/b" })).toContain("/1280x900@2x");
  });
});

describe("coarse", () => {
  it("rounds to about a kilometer", () => {
    expect(coarse({ lng: -97.75123, lat: 30.26789 })).toEqual({ lng: -97.75, lat: 30.27 });
  });
});
