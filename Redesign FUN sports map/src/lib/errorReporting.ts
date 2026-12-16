/**
 * Crash reporting, kept off the critical path.
 *
 * Two services can receive errors, each switched on by its own key and each
 * optional: Sentry (`VITE_SENTRY_DSN`) and PostHog error tracking
 * (`VITE_POSTHOG_KEY`). Their SDKs are not small and FUN treats first paint as a
 * feature, so each is imported only after the page has loaded, and only when its
 * key is set: a deployment without one never downloads it. Errors thrown before a
 * service arrives are held (up to a cap) and sent to it once it does.
 *
 * What leaves the browser is the error, its stack and breadcrumbs — never who.
 * - Sentry's defaults would attach user fields, cookies, headers, request bodies
 *   and URL query strings (which carry the Supabase key on the realtime socket and
 *   coordinates on some routes), so every one of those is switched off.
 * - PostHog is run as an error tracker and nothing else: no autocapture, page
 *   views, replay, surveys or flags; nothing stored on the device (a fresh
 *   anonymous id per page load); no person profiles. A last filter drops any event
 *   that is not an exception and strips query strings and hashes from URLs.
 */

type Context = Record<string, unknown>;
type Capture = (error: unknown, context?: Context) => void;
type Pending = { error: unknown; context?: Context };

export type ErrorReportingConfig = {
  sentryDsn?: string;
  posthogKey?: string;
  /** PostHog ingestion host; US cloud by default. */
  posthogHost?: string;
};

const MAX_PENDING = 20;
const POSTHOG_US_HOST = "https://us.i.posthog.com";

/** Services that have loaded. */
const sinks: Capture[] = [];
/** Errors not yet seen by every service still loading; null once none is. */
let pending: Pending[] | null = [];

export function reportError(error: unknown, context?: Context): void {
  for (const sink of sinks) sink(error, context);
  hold(error, context);
}

function hold(error: unknown, context?: Context) {
  if (pending && pending.length < MAX_PENDING) pending.push({ error, context });
}

export function startErrorReporting(config: ErrorReportingConfig): Promise<void> {
  const loaders: (() => Promise<Capture>)[] = [];
  const { sentryDsn, posthogKey, posthogHost } = config;
  if (sentryDsn) loaders.push(() => loadSentry(sentryDsn));
  if (posthogKey) loaders.push(() => loadPosthog(posthogKey, posthogHost || POSTHOG_US_HOST));
  if (!loaders.length) {
    pending = null;
    return Promise.resolve();
  }

  // Each SDK installs its own global handlers on init; until then, these hold the
  // gap. They only queue, so a service that has already loaded (and caught the
  // error itself) is not sent it twice.
  const onError = (e: ErrorEvent) => hold(e.error ?? e.message);
  const onRejection = (e: PromiseRejectionEvent) => hold(e.reason);
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);

  return new Promise<void>((resolve) => {
    const load = () => {
      const arrivals = loaders.map((loader) =>
        loader()
          .then((capture) => {
            // Everything held so far happened before this service was listening.
            for (const p of pending ?? []) capture(p.error, p.context);
            sinks.push(capture);
          })
          .catch(() => {
            // Blocked by an ad blocker or offline: the app runs fine without it.
          }),
      );
      void Promise.all(arrivals).then(() => {
        pending = null;
        window.removeEventListener("error", onError);
        window.removeEventListener("unhandledrejection", onRejection);
        resolve();
      });
    };
    if (document.readyState === "complete") load();
    else window.addEventListener("load", load, { once: true });
  });
}

async function loadSentry(dsn: string): Promise<Capture> {
  const Sentry = await import("./sentryClient");
  Sentry.init({
    dsn,
    environment: import.meta.env.MODE,
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
  });
  return (error, context) => {
    Sentry.captureException(error, context ? { extra: context } : undefined);
  };
}

/**
 * Cuts the query string and hash off a URL, which on FUN can carry coordinates or
 * the Supabase key. Anything that is not an http(s) URL is returned as it was.
 * PostHog puts URLs in several properties ($current_url, $referrer,
 * $session_entry_url, $session_entry_referrer…), so every one is checked.
 */
export function stripUrl(value: unknown): unknown {
  if (typeof value !== "string" || !/^https?:\/\//i.test(value)) return value;
  const cut = value.search(/[?#]/);
  return cut === -1 ? value : value.slice(0, cut);
}

async function loadPosthog(key: string, host: string): Promise<Capture> {
  const { posthog, extensionClasses } = await import("./posthogClient");
  posthog.init(key, {
    __extensionClasses: extensionClasses,
    api_host: host,
    capture_exceptions: true,
    autocapture: false,
    capture_pageview: false,
    capture_pageleave: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    capture_performance: false,
    rageclick: false,
    disable_session_recording: true,
    disable_surveys: true,
    disable_product_tours: true,
    disable_conversations: true,
    disable_web_experiments: true,
    advanced_disable_flags: true,
    save_referrer: false,
    save_campaign_params: false,
    persistence: "memory",
    person_profiles: "never",
    before_send: (event) => {
      if (!event || event.event !== "$exception") return null;
      const properties = event.properties ?? {};
      for (const name of Object.keys(properties)) properties[name] = stripUrl(properties[name]);
      return event;
    },
  });
  return (error, context) => {
    posthog.captureException(error, context);
  };
}
