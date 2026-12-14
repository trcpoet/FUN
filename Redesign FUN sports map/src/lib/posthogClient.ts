// The one module that imports PostHog. errorReporting loads it with a dynamic
// import after the page has loaded, and only when `VITE_POSTHOG_KEY` is set, so a
// deployment without the key never downloads it. The default `posthog-js` entry
// bundles every product (replay, surveys, flags, toolbar…), about 140 kB gzipped;
// the slim entry plus the error-tracking extensions alone is what this app uses.
import posthog from "posthog-js/dist/module.slim";
import { ErrorTrackingExtensions } from "posthog-js/dist/extension-bundles";

export { posthog };
export const extensionClasses = { ...ErrorTrackingExtensions };
