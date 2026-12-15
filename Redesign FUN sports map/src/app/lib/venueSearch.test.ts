import { describe, expect, it } from "vitest";
import { venueMatchesQuery } from "./venueSearch";

const riverside = { name: "Riverside Park Courts", sport: "basketball", leisure: "pitch" };
const unnamed = { name: "Unnamed venue", sport: "pickleball;tennis", leisure: "pitch" };
const plaza = { name: "Plaza de Fútbol", sport: "soccer", leisure: "pitch" };

describe("venueMatchesQuery", () => {
  it("matches everything for an empty query", () => {
    expect(venueMatchesQuery(riverside, "")).toBe(true);
    expect(venueMatchesQuery(riverside, "   ")).toBe(true);
  });

  it("needs every word, across name and sport", () => {
    expect(venueMatchesQuery(riverside, "riverside basketball")).toBe(true);
    expect(venueMatchesQuery(riverside, "riverside soccer")).toBe(false);
  });

  it("finds unnamed venues by sport, including multi-sport OSM values", () => {
    expect(venueMatchesQuery(unnamed, "pickle")).toBe(true);
    expect(venueMatchesQuery(unnamed, "tennis")).toBe(true);
  });

  it("ignores case and accents", () => {
    expect(venueMatchesQuery(plaza, "FUTBOL")).toBe(true);
  });
});
