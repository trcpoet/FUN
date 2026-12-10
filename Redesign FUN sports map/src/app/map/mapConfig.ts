/**
 * Tunable map UX constants — venue whisper, games speak when local enough.
 * Adjust thresholds here rather than hunting through MapboxMap.tsx.
 */

/**
 * The map's Studio style; override with `VITE_MAPBOX_STYLE_URL` in .env if you publish a
 * new one. The shop's map card renders the same style through the Static Images API.
 */
export const MAP_STYLE_URL =
  (import.meta.env.VITE_MAPBOX_STYLE_URL as string | undefined)?.trim() ||
  "mapbox://styles/trcpoet/cmn1l2br1003e01s52y4q9uzt";

/** Venue footprint (polygon) fill — default calm state */
// IMPORTANT: polygon opacity is also controlled by `fill-opacity` in Mapbox style,
// so these colors should NOT include extra alpha (otherwise it becomes nearly invisible).
export const VENUE_FILL_COLOR_DEFAULT = "#94a3b8"; // slate-400 (grey)
export const VENUE_FILL_COLOR_HOVER = "rgba(100, 116, 139, 0.16)";
/** Selected venue: warm but not alarm-yellow */
export const VENUE_FILL_COLOR_SELECTED = "#e2e8f0"; // slate-200 (grey)

export const VENUE_OUTLINE_COLOR_DEFAULT = "rgba(148, 163, 184, 0.30)"; // subtle grey
export const VENUE_OUTLINE_COLOR_SELECTED = "rgba(226, 232, 240, 0.55)"; // subtle selected grey
export const VENUE_OUTLINE_WIDTH_DEFAULT = 1;
export const VENUE_OUTLINE_WIDTH_SELECTED = 1.75;

/**
 * Small center dot on venue cluster (map-native, no flag icon).
 * @alias VENUE_MARKER_SIZE — use radius as the primary “size” knob for venue glyphs.
 */
// Increased for visibility at neighborhood scale.
export const VENUE_DOT_RADIUS_PX = 6.5;
export const VENUE_MARKER_BASE_RADIUS_PX = VENUE_DOT_RADIUS_PX;

/** Default footprint fill strength (also set on layer; tune 0.08–0.18). */
export const VENUE_MARKER_FILL_OPACITY_DEFAULT = 0.12;

/** Hover: slightly shrink dot / icon (slow zoom-out feel). */
export const VENUE_DOT_HOVER_SCALE = 0.88;
/** Footprint opacity when hovering (between default 0.12 and selected 0.22). */
export const VENUE_FILL_OPACITY_HOVER = 0.16;
/** Mapbox paint transition duration for venue dot + footprint hover (ms). */
export const MAP_MARKER_HOVER_TRANSITION_MS = 750;
/** Mapbox `icon-size` for individual game sport symbols (was ~0.82; larger = bigger emoji on map). */
export const GAME_ICON_LAYOUT_BASE = 0.96;
/** Selected game icon scale (vs `GAME_ICON_LAYOUT_BASE`). */
export const GAME_ICON_LAYOUT_SELECTED = 1.15;
/** Legacy peak scale (unused for click — tap uses dip below base; kept for tuning reference). */
export const GAME_ICON_LAYOUT_BUMP_PEAK = 1.26;
/** During GL tap: `icon-size` multiplies base by this at the deepest “press” (zoom out, then return). */
export const GAME_ICON_GL_CLICK_DIP_MULT = 0.86;
/** Game sport icon: multiply base layout size when hovered (under 1 = zoom out). */
export const GAME_ICON_HOVER_MULT = 0.92;
/**
 * Exponential smoothing time constant (ms) for hover zoom in/out (rAF + dt).
 * Higher = slower, smoother settle (especially when leaving after a click).
 */
export const GAME_ICON_HOVER_TAU_MS = 1050;

/** Individual game sport icons (GL): subtle rotation wobble amplitude (degrees). */
export const GAME_ICON_ROTATE_AMPLITUDE_DEG = 5;
/** Full oscillation period (ms) for the sport icon rotation wobble. */
export const GAME_ICON_ROTATE_PERIOD_MS = 5200;
/** GL click: slow zoom-out → return (ms). One half-sine on `icon-size` dip. */
export const GAME_ICON_BUMP_DURATION_MS = 1400;
/**
 * HTML pins: same gesture, longer so the DOM scale read matches GL (rAF + `htmlPinPressScale`).
 */
export const GAME_ICON_HTML_BUMP_DURATION_MS = 4200;
/** Max scale loss at bottom of press (1 = full shrink). */
export const GAME_ICON_HTML_PRESS_DEPTH = 0.12;

/** Smoothstep — eases both ends of normalized time (0–1). */
export function smoothstep01(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
}

/**
 * 0→1→0 envelope for GL `icon-size` click dip: slow in/out (smoothstep time) × sine hump.
 */
export function glIconClickBumpPulse(elapsedMs: number, totalMs: number): number {
  const u = Math.min(1, Math.max(0, elapsedMs / totalMs));
  return Math.sin(smoothstep01(u) * Math.PI);
}

/**
 * Smooth press/release: sin²(π·τ) has **zero derivative** at τ=0 and τ=1 (unlike plain sin).
 * τ is double-smoothstepped from linear time so zoom-out / return feels deliberate, not snappy.
 */
export function htmlPinPressScale(
  elapsedMs: number,
  totalMs: number,
  pressDepth = GAME_ICON_HTML_PRESS_DEPTH
): number {
  const u = Math.min(1, Math.max(0, elapsedMs / totalMs));
  const tau = smoothstep01(smoothstep01(u));
  return 1 - pressDepth * Math.sin(Math.PI * tau) ** 2;
}
/** Mouseleave debounce when moving between venue polygon and dot (avoids hover flicker). */
export const VENUE_HOVER_LEAVE_DEBOUNCE_MS = 60;

export const VENUE_DOT_RADIUS_HOVER_PX = 5;
export const VENUE_DOT_RADIUS_SELECTED_PX = 9.25;
export const VENUE_DOT_COLOR = "rgb(34, 211, 238)"; // cyan-400 — reads as “interactive” vs basemap
export const VENUE_DOT_STROKE = "rgba(2, 6, 23, 0.75)"; // near-black halo for contrast
export const VENUE_DOT_STROKE_WIDTH = 1.1;
export const VENUE_DOT_COLOR_SELECTED = "rgb(125, 211, 252)"; // sky-300 — selected reads “lit”
export const VENUE_DOT_GLOW_WIDTH_SELECTED = 12;
export const VENUE_DOT_GLOW_OPACITY_SELECTED = 0.32;

/**
 * Pulsating halos — dark bluish-purple “gradient” (two layers + RGB lerp in rAF).
 * Idle: steady pulse; after venue click/selection: hz eases down to a slow calm (see MapboxMap).
 */
export const VENUE_PULSE_OUTER_RGB_A = { r: 8, g: 145, b: 178 } as const; // cyan-ish dark
export const VENUE_PULSE_OUTER_RGB_B = { r: 56, g: 189, b: 248 } as const; // sky-400
export const VENUE_PULSE_INNER_RGB_A = { r: 34, g: 211, b: 238 } as const; // cyan-400
export const VENUE_PULSE_INNER_RGB_B = { r: 125, g: 211, b: 252 } as const; // sky-300

/** Halo grow/shrink range (px) — large swing so expansion reads clearly on the map */
export const VENUE_DOT_PULSE_RADIUS_MIN_PX = 9;
export const VENUE_DOT_PULSE_RADIUS_MAX_PX = 34;
export const VENUE_DOT_PULSE_INNER_RADIUS_MIN_PX = 6;
export const VENUE_DOT_PULSE_INNER_RADIUS_MAX_PX = 22;
/** Inner ring phase offset (rad) — slight lag vs outer for a softer “breathe” */
export const VENUE_PULSE_INNER_PHASE_LAG_RAD = 0.65;
export const VENUE_DOT_PULSE_OPACITY_MIN = 0.08;
export const VENUE_DOT_PULSE_OPACITY_MAX = 0.22;
export const VENUE_DOT_PULSE_INNER_OPACITY_MAX = 0.28;
export const VENUE_DOT_PULSE_BLUR_MIN = 0.95;
export const VENUE_DOT_PULSE_BLUR_MAX = 1.25;
export const VENUE_DOT_PULSE_INNER_BLUR_MIN = 0.45;
export const VENUE_DOT_PULSE_INNER_BLUR_MAX = 0.8;

/** Outer pulse only: animated ring — dark + thin when contracted, light + thick when expanded */
export const VENUE_DOT_PULSE_STROKE_WIDTH_MIN_PX = 0.6;
export const VENUE_DOT_PULSE_STROKE_WIDTH_MAX_PX = 1.9;
export const VENUE_PULSE_STROKE_RGB_DARK = { r: 2, g: 6, b: 23 } as const; // slate-950
export const VENUE_PULSE_STROKE_RGB_LIGHT = { r: 224, g: 242, b: 254 } as const; // sky-100-ish

/** Constant inviting pulse (cycles/s) */
export const VENUE_DOT_PULSE_HZ_IDLE = 0.4;
/** Slows into this when a venue is selected (pairs with footprint / dot emphasis) */
export const VENUE_DOT_PULSE_HZ_SELECTED = 0.09;
/** How fast idle ↔ selected pulse speed blends (higher = snappier) */
export const VENUE_DOT_PULSE_HZ_SMOOTHING = 6;

/** Polygon footprint radius around clustered venue (meters) — smaller = subtler */
export const VENUE_AREA_RADIUS_METERS = 42;

/**
 * A note within this radius of a venue is shown ON the venue (badge + Notes tab) instead of
 * getting its own map pin. Note markers are DOM elements and always paint above the GL venue
 * layers, so a note left at a venue's coordinates would otherwise cover it and swallow the
 * click. Deliberately tighter than the 120 m used for "games near this venue" — only notes
 * that genuinely overlap the icon get absorbed; one across the park keeps its own pin.
 */
export const NOTE_VENUE_ABSORB_RADIUS_METERS = VENUE_AREA_RADIUS_METERS;

/**
 * Same rule, applied to games. A game created from a venue card inherits that venue's exact
 * centre, so its GL sport icon lands pixel-on-pixel over the venue's own icon — and because
 * both symbol layers set `icon-allow-overlap`, the game (painted later) wins. On a tennis
 * court both glyphs are 🎾, so the venue becomes invisible *and* unclickable.
 *
 * A game inside this radius therefore surrenders its own pin and is drawn as part of the
 * venue's composite pin instead (see `VenueActivityPin`). Same 42 m as notes and for the same
 * reason: absorb only what genuinely overlaps the icon.
 */
export const GAME_VENUE_ABSORB_RADIUS_METERS = VENUE_AREA_RADIUS_METERS;

/**
 * How far the venue card looks for games to *list*. Wider than the absorb radius on purpose:
 * absorbing is about occlusion, listing is about discovery. Games between the two radii keep
 * their own map pin and appear under the card's "Nearby" heading, so the pin badge (absorbed
 * only) never disagrees with the "At this venue" list.
 */
export const VENUE_GAME_LIST_RADIUS_METERS = 120;

/** Composite venue pin (venue + absorbed games/notes) — diameter in px. */
export const VENUE_ACTIVITY_PIN_SIZE_PX = 56;

/** Mapbox venue clustering — above this zoom, individual venue points emit. */
export const VENUE_CLUSTER_MAX_ZOOM = 16;

/** Pixel radius for venue clustering when zoomed out. */
export const VENUE_CLUSTER_RADIUS_PX = 40;

/** Base `icon-size` for venue sport symbols on the map. */
export const VENUE_ICON_LAYOUT_BASE = 0.72;

/** Defer venue network fetch below this zoom (aligned with neighborhood-scale dots). */
export const VENUE_FETCH_MIN_ZOOM = 9;

/** Re-fetch only when the debounced center moves farther than this (km) — avoids touch-pan abort storms. */
export const VENUE_FETCH_CENTER_ABORT_KM = 0.75;

/**
 * How often to re-read venues while `/api/warm-venues` is importing an area.
 *
 * That job commits one tile at a time, so re-reading fills the map in progressively
 * instead of leaving it blank until everything is done.
 */
export const VENUE_WARM_POLL_MS = 4_000;

/**
 * How many times to re-read before giving up on a background import.
 *
 * At the interval above this is ~48s of patience, which covers a warm request's nine
 * tiles at the ~4-5s each a healthy Overpass mirror takes. Throttled mirrors push it well
 * past that, so giving up is NOT "the area is empty" — tiles are committed as they land,
 * so the next pan or revisit picks up whatever arrived meanwhile. Hence the message tells
 * the user to check back rather than declaring the neighbourhood empty.
 */
export const VENUE_WARM_POLL_ATTEMPTS = 12;

// —— Zoom / bounds: when is “near me” meaningful? ——————————————

/** Below this zoom: hide all game layers (clusters + individuals). World / continent view. */
export const GAME_LAYER_MIN_ZOOM = 4.0;

/**
 * Below this zoom: hide individual unclustered game symbols; clusters still allowed
 * if within [GAME_LAYER_MIN_ZOOM, GAME_INDIVIDUAL_MIN_ZOOM).
 */
export const GAME_INDIVIDUAL_MIN_ZOOM = 8.0;

/** First zoom where individual game pins / emoji are allowed (with bounds check). */
export const GAME_VISIBILITY_MIN_ZOOM = GAME_INDIVIDUAL_MIN_ZOOM;

/** First zoom where any game layer (including clusters) may appear. */
export const CLUSTER_MIN_ZOOM = GAME_LAYER_MIN_ZOOM;

/**
 * Mapbox `clusterMaxZoom`: above this zoom, the source emits individual points.
 * Keep this **below** `GAME_INDIVIDUAL_MIN_ZOOM` so singles stay hidden until the local gate.
 */
export const GAME_CLUSTER_MAX_ZOOM = 11;

/** Alias — same as `GAME_CLUSTER_MAX_ZOOM` (Mapbox cluster dissolution). */
export const CLUSTER_MAX_ZOOM = GAME_CLUSTER_MAX_ZOOM;

/** Zoom ceiling for “clusters only” product mode (individuals use `GAME_INDIVIDUAL_MIN_ZOOM`). */
export const CLUSTER_ONLY_MAX_ZOOM = GAME_INDIVIDUAL_MIN_ZOOM;

/** Pixel radius for game clustering (merge nearby pins when zoomed out). */
export const GAME_CLUSTER_RADIUS_PX = 58;

/** Show venue area polygons only when zoom is at or above this (neighborhood+). */
export const VENUE_FOOTPRINT_MIN_ZOOM = 6.0;

/** Show venue center dots when zoom >= this (slightly earlier than full footprint). */
export const VENUE_DOT_MIN_ZOOM = 4.0;

/** Product alias — first zoom where any venue affordance appears (dots). */
export const VENUE_VISIBILITY_MIN_ZOOM = VENUE_DOT_MIN_ZOOM;

/** Hide everything venue-related below this (optional hard floor). */
export const VENUE_LAYER_MIN_ZOOM = 3.5;

/** If visible bounds width exceeds this (km), treat as non-local; tighten game display. */
export const LOCAL_BOUNDS_THRESHOLD_KM = 120;

/** When zoom is local but many games, cap points sent to the map (nearest to center). */
export const MAX_VISIBLE_INDIVIDUAL_GAMES = 72;

/** Other players: only when zoomed in enough to be socially relevant. */
export const PLAYER_MARKERS_MIN_ZOOM = 5.0;

/** Throttle ms for visibility recalculation on move/zoom */
export const MAP_VISIBILITY_THROTTLE_MS = 80;

// —— Press-and-hold to open Create Game ————————————————————————
/** How long (ms) to hold an empty spot before Create Game opens. */
export const MAP_LONG_PRESS_MS = 800;
/** Drag past this many px during a hold and the gesture hands off to map pan. */
export const MAP_LONG_PRESS_MOVE_CANCEL_PX = 12;
/** Diameter (px) of the progress ring drawn at the contact point. */
export const MAP_LONG_PRESS_RING_SIZE_PX = 56;
/** After a long-press completes, ignore dblclick this long so a hold doesn't also double-tap. */
export const MAP_DOUBLE_TAP_SUPPRESS_AFTER_LONG_PRESS_MS = 300;

// —— Cinematic 3D map tiers (device / motion) ———————————————————

export type CinematicTier = "off" | "lite" | "full";

/**
 * What this device can afford, from the inputs a browser will actually tell us.
 *
 * Pure so it can be tested; `getCinematicTier` reads the live values and calls it.
 * `deviceMemory` and `hardwareConcurrency` are undefined on Safari and Firefox, and
 * "undefined" must never be read as "weak" — an iPhone reports neither and renders
 * this map comfortably. Only a stated-and-low number, or a renderer we know is
 * unaccelerated, drops a device to `lite`.
 */
export function classifyCinematicTier(input: {
  reducedMotion: boolean;
  /** True when the WebGL renderer string names a software rasterizer. */
  softwareRenderer: boolean;
  /** navigator.deviceMemory — Chromium only, in GB, and coarse (0.5/1/2/4/8). */
  deviceMemory?: number;
}): CinematicTier {
  if (input.reducedMotion) return "off";
  // No GPU: every frame is drawn on the CPU (headless Chrome, a VM, a browser with
  // hardware acceleration switched off). Terrain and antialias are unaffordable there,
  // and an ambient animation would hold the main thread for the life of the page.
  if (input.softwareRenderer) return "lite";
  // Deliberately NOT hardwareConcurrency: an iPhone reports 4 and out-renders an
  // eight-core budget Android. Memory is the signal that tracks GPU class on the
  // devices that actually struggle, and Safari not reporting it means Apple
  // hardware stays on `full` — which is the right answer there anyway.
  if (input.deviceMemory != null && input.deviceMemory <= 4) return "lite";
  return "full";
}

/** True when this browser's WebGL renderer is a software rasterizer. */
export function isSoftwareRendererName(renderer: string | null | undefined): boolean {
  if (!renderer) return false;
  return /swiftshader|llvmpipe|software|softpipe|basic render|microsoft basic/i.test(renderer);
}

/**
 * Reads the WebGL renderer once per page, through a throwaway context that is
 * released immediately (browsers cap how many may be live at a time).
 */
let softwareRendererCache: boolean | null = null;
export function detectSoftwareRenderer(): boolean {
  if (softwareRendererCache != null) return softwareRendererCache;
  if (typeof document === "undefined") return false;
  let result = false;
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl2") ?? canvas.getContext("webgl")) as WebGLRenderingContext | null;
    if (!gl) {
      // No WebGL at all — mapbox will fall back or fail; either way, promise it nothing.
      result = true;
    } else {
      const dbg = gl.getExtension("WEBGL_debug_renderer_info") as { UNMASKED_RENDERER_WEBGL: number } | null;
      const name = String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
      result = isSoftwareRendererName(name);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    }
  } catch (_) {
    result = false;
  }
  softwareRendererCache = result;
  return result;
}

/**
 * Device tier: reduced motion is `off`, an unaccelerated or small device is `lite`.
 *
 * `_isMobile` is kept in the signature (callers pass it) but unused: phone-ness
 * says nothing useful about rendering budget on its own — see classifyCinematicTier.
 */
export function getCinematicTier(_isMobile: boolean): CinematicTier {
  if (typeof window === "undefined") return "full";
  const nav = navigator as Navigator & { deviceMemory?: number };
  return classifyCinematicTier({
    reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    softwareRenderer: detectSoftwareRenderer(),
    deviceMemory: nav.deviceMemory,
  });
}

/**
 * How long an ambient animation runs before settling.
 *
 * Ambient motion used to be unconditional and endless, which is the single most
 * expensive thing this app did: EVERY mapbox style write calls `_update(true)` →
 * `triggerRepaint()` (mapbox-gl 3.22.0, Map.setPaintProperty), and the default
 * property transition is 300ms, during which the style is re-marked dirty every
 * frame — so a write landing every 50ms kept the whole map redrawing at display
 * rate, forever, and `idle` never fired. Lighthouse measured 27–35s of Total
 * Blocking Time against a 200ms target.
 *
 * A burst keeps the design — the halo still breathes when venues arrive or a pin
 * is selected — but the map then goes quiet, which is also what lets a phone stop
 * rendering. Attention is the point of the animation, and attention is finite.
 */
export const AMBIENT_BURST_MS = 4200;
/** Amplitude ramp-down at the end of a burst, so the halo settles instead of snapping. */
export const AMBIENT_FADE_MS = 700;

/**
 * Amplitude multiplier for an ambient animation: 1 during the burst, easing to 0
 * across `AMBIENT_FADE_MS`, then 0 — at which point the caller stops its loop.
 */
export function ambientGain(nowMs: number, burstUntilMs: number, fadeMs = AMBIENT_FADE_MS): number {
  if (nowMs <= burstUntilMs) return 1;
  if (fadeMs <= 0) return 0;
  const t = (nowMs - burstUntilMs) / fadeMs;
  if (t >= 1) return 0;
  // smoothstep out, so the last visible frames are the slowest.
  const x = 1 - t;
  return x * x * (3 - 2 * x);
}

/**
 * Per-frame budget for the venue halo pulse, in ms between ticks.
 *
 * `Infinity` means "do not animate at all" — the caller writes the resting values
 * once and stops. Reduced motion lands there via `getCinematicTier`, and so does
 * any device without GPU acceleration: there, one map frame can cost hundreds of
 * milliseconds, so the pulse would be the whole main thread.
 */
export function getPulseTickMs(tier: CinematicTier): number {
  if (tier === "full") return 50; // 20Hz
  return Number.POSITIVE_INFINITY;
}

/**
 * Intro camera tilt after first tiles paint (idle).
 *
 * `lite` gets none. A tilt is the single most expensive camera state on a device
 * without GPU acceleration: it multiplies the visible tile count, turns on the
 * 3D building extrusions, and makes terrain matter. The map still arrives with
 * its palette, pins and data — it just arrives flat.
 */
export function getCinematicIntroPitch(tier: CinematicTier): number {
  return tier === "full" ? 62 : 0;
}

/** Venue tap: “land on the court” pitch. */
export function getCinematicVenuePitch(tier: CinematicTier): number {
  if (tier === "full") return 65;
  if (tier === "lite") return 45;
  return 0;
}

/** Slight orbit on desktop venue select. */
export function getCinematicVenueBearing(tier: CinematicTier): number {
  return tier === "full" ? 15 : 0;
}

export const CINEMATIC_INTRO_PITCH_DURATION_MS = 1800;
export const CINEMATIC_VENUE_EASE_DURATION_MS = 900;

/** ease-out quad — used for intro pitch tilt. */
export function easeOutQuad(t: number): number {
  return t * (2 - t);
}

/**
 * Atmosphere lives in Mapbox Studio (Global → Atmosphere). Do not call setFog() in code —
 * mixing both makes the horizon look muddy.
 * Basemap surface colors (land/water/landuse/roads/buildings/labels) are the exception:
 * they ARE code-owned — see `mapTheme.ts` (applied after every style.load).
 */
export const STUDIO_ATMOSPHERE_HINT = {
  "low-color": "#0a0f1c",
  "high-color": "#141e30",
  "space-color": "#05080f",
  "horizon-blend": 0.08,
  "star-intensity": 0.15,
} as const;

/**
 * The place panel: what opens when you tap a venue or a game, or press and hold
 * the map. Full screen on a phone; on a wider screen it covers the left part of
 * the window and the map stays live beside it, the way Google Maps does it.
 *
 * `PlacePanel` sizes itself from these, and `placePanelCamera.ts` uses the same
 * numbers to put the selection in the middle of the map that is still visible —
 * the two must agree, which is why neither hard-codes them.
 */
export const PLACE_PANEL_FRACTION = 0.5;
/** Below this a half-width panel is too narrow to read; it grows past half instead. */
export const PLACE_PANEL_MIN_WIDTH_PX = 400;
/**
 * On a phone the panel covers the map, so the camera keeps its old nudge: the
 * selection sits a little below centre, where it is when the panel closes.
 */
export const PLACE_PANEL_MOBILE_OFFSET_Y_PX = 80;
