import { describe, it, expect } from "vitest";
import { buildSatelliteSnapshotUrl, SNAPSHOT_SIZES } from "./staticMap";

const TOKEN = "pk.test-token";
const POINT = { lat: 32.735687123, lng: -97.108065987 };

describe("buildSatelliteSnapshotUrl", () => {
  it("asks for plain satellite imagery at the size's camera and @2x", () => {
    const url = buildSatelliteSnapshotUrl(TOKEN, POINT, "card")!;
    expect(url).toBe(
      "https://api.mapbox.com/styles/v1/mapbox/satellite-v9/static/" +
        "-97.10807,32.73569,17,0/410x300@2x?access_token=pk.test-token",
    );
  });

  it("rounds coordinates so every card for one spot shares a URL (and a cache entry)", () => {
    const a = buildSatelliteSnapshotUrl(TOKEN, { lat: 32.7356871, lng: -97.1080659 }, "card");
    const b = buildSatelliteSnapshotUrl(TOKEN, { lat: 32.7356874, lng: -97.1080661 }, "card");
    expect(a).toBe(b);
  });

  it("puts the pin overlay before the camera, in lng,lat order", () => {
    const url = buildSatelliteSnapshotUrl(TOKEN, POINT, "thumb", { pin: true })!;
    expect(url).toContain("/static/pin-l+00f2fe(-97.10807,32.73569)/-97.10807,32.73569,16,0/400x225@2x?");
  });

  it("keeps every size inside the API's 1280px limit", () => {
    for (const spec of Object.values(SNAPSHOT_SIZES)) {
      expect(spec.width).toBeLessThanOrEqual(1280);
      expect(spec.height).toBeLessThanOrEqual(1280);
    }
  });

  it("returns null without a token, so callers fall back to artwork instead of a 401", () => {
    expect(buildSatelliteSnapshotUrl(undefined, POINT, "card")).toBeNull();
    expect(buildSatelliteSnapshotUrl("   ", POINT, "card")).toBeNull();
  });

  it("returns null for coordinates that are not on Earth", () => {
    expect(buildSatelliteSnapshotUrl(TOKEN, { lat: Number.NaN, lng: 0 }, "card")).toBeNull();
    expect(buildSatelliteSnapshotUrl(TOKEN, { lat: 91, lng: 0 }, "card")).toBeNull();
    expect(buildSatelliteSnapshotUrl(TOKEN, { lat: 0, lng: -181 }, "card")).toBeNull();
  });

  it("encodes the token", () => {
    const url = buildSatelliteSnapshotUrl("a b&c", POINT, "card")!;
    expect(url.endsWith("access_token=a%20b%26c")).toBe(true);
  });
});
