import { describe, it, expect, vi, beforeEach } from "vitest";

const init = vi.fn();
const captureException = vi.fn();
const phInit = vi.fn();
const phCapture = vi.fn();

const DSN = "https://key@o0.ingest.sentry.io/0";
const KEY = "phc_test";

/** A fresh copy of the module each time: its queue and sinks are module state. */
async function load() {
  vi.resetModules();
  return import("./errorReporting");
}

/** Starts reporting and lets the deferred SDK imports settle, whatever readyState happens to be. */
async function start(
  mod: typeof import("./errorReporting"),
  config: import("./errorReporting").ErrorReportingConfig = { sentryDsn: DSN },
) {
  const done = mod.startErrorReporting(config);
  window.dispatchEvent(new Event("load"));
  await done;
}

/** The before_send filter PostHog was given. */
function beforeSend() {
  return phInit.mock.calls[0][1].before_send as (e: unknown) => unknown;
}

beforeEach(() => {
  for (const fn of [init, captureException, phInit, phCapture]) fn.mockReset();
  vi.doMock("./sentryClient", () => ({ init, captureException }));
  vi.doMock("./posthogClient", () => ({
    posthog: { init: phInit, captureException: phCapture },
    extensionClasses: {},
  }));
});

describe("errorReporting", () => {
  it("holds errors raised before the SDK arrives and sends them once it does", async () => {
    const mod = await load();
    const early = new Error("before Sentry loaded");
    mod.reportError(early, { componentStack: "at Feed" });
    expect(captureException).not.toHaveBeenCalled();

    await start(mod);

    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(early, { extra: { componentStack: "at Feed" } });

    const late = new Error("after");
    mod.reportError(late);
    expect(captureException).toHaveBeenLastCalledWith(late, undefined);
    expect(captureException).toHaveBeenCalledTimes(2);
  });

  it("sends the error, never who: every identity-bearing collector is off", async () => {
    const mod = await load();
    await start(mod);

    expect(init).toHaveBeenCalledTimes(1);
    const options = init.mock.calls[0][0];
    expect(options.dsn).toBe(DSN);
    expect(options.dataCollection).toEqual({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    });
  });

  it("caps the queue so a crash loop before load cannot grow it without bound", async () => {
    const mod = await load();
    for (let i = 0; i < 50; i++) mod.reportError(new Error(`e${i}`));

    await start(mod);

    expect(captureException).toHaveBeenCalledTimes(20);
  });

  it("carries on quietly when the SDK cannot load", async () => {
    vi.doMock("./sentryClient", () => {
      throw new Error("blocked by an extension");
    });
    const mod = await load();
    mod.reportError(new Error("lost"));

    await expect(start(mod)).resolves.toBeUndefined();
    expect(captureException).not.toHaveBeenCalled();
  });

  it("loads nothing when no key is set", async () => {
    const mod = await load();
    await start(mod, { sentryDsn: "", posthogKey: "" });
    expect(init).not.toHaveBeenCalled();
    expect(phInit).not.toHaveBeenCalled();
  });

  it("sends each error to both services, early ones included, exactly once", async () => {
    const mod = await load();
    const early = new Error("early");
    mod.reportError(early, { componentStack: "at Map" });

    await start(mod, { sentryDsn: DSN, posthogKey: KEY });
    const late = new Error("late");
    mod.reportError(late);

    expect(captureException.mock.calls.map((c) => c[0])).toEqual([early, late]);
    expect(phCapture.mock.calls).toEqual([
      [early, { componentStack: "at Map" }],
      [late, undefined],
    ]);
  });

  it("still reports to Sentry when PostHog is blocked", async () => {
    vi.doMock("./posthogClient", () => {
      throw new Error("blocked");
    });
    const mod = await load();
    await start(mod, { sentryDsn: DSN, posthogKey: KEY });
    mod.reportError(new Error("x"));
    expect(captureException).toHaveBeenCalledTimes(1);
  });

  it("runs PostHog as an error tracker only: no analytics, nothing stored, no profiles", async () => {
    const mod = await load();
    await start(mod, { posthogKey: KEY });

    expect(init).not.toHaveBeenCalled();
    const [key, options] = phInit.mock.calls[0];
    expect(key).toBe(KEY);
    expect(options).toMatchObject({
      api_host: "https://us.i.posthog.com",
      capture_exceptions: true,
      autocapture: false,
      capture_pageview: false,
      capture_pageleave: false,
      disable_session_recording: true,
      disable_surveys: true,
      advanced_disable_flags: true,
      persistence: "memory",
      person_profiles: "never",
    });
  });

  it("uses the configured PostHog host", async () => {
    const mod = await load();
    await start(mod, { posthogKey: KEY, posthogHost: "https://eu.i.posthog.com" });
    expect(phInit.mock.calls[0][1].api_host).toBe("https://eu.i.posthog.com");
  });

  it("lets only exceptions through to PostHog, with URLs cut at the query string", async () => {
    const mod = await load();
    await start(mod, { posthogKey: KEY });
    const filter = beforeSend();

    expect(filter({ event: "$pageview", properties: {} })).toBeNull();
    expect(filter(null)).toBeNull();

    const kept = filter({
      event: "$exception",
      properties: {
        $current_url: "https://fun.example/map?lat=40.7&lng=-74#venue",
        $referrer: "https://ref.example/path?token=abc",
        $session_entry_referrer: "http://localhost:5173/?lat=40.7",
        $browser: "Chrome?",
        $exception_list: [],
      },
    }) as { properties: Record<string, unknown> };
    expect(kept.properties.$current_url).toBe("https://fun.example/map");
    expect(kept.properties.$referrer).toBe("https://ref.example/path");
    expect(kept.properties.$session_entry_referrer).toBe("http://localhost:5173/");
    expect(kept.properties.$browser).toBe("Chrome?");
    expect(kept.properties.$exception_list).toEqual([]);
  });
});
