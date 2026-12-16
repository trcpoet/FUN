import React, { Component, StrictMode, Suspense, lazy, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router";
import { AuthProvider, useAuth } from "./app/contexts/AuthContext";
import { UnreadProvider } from "./app/contexts/UnreadContext";
import { RequireAuth } from "./app/components/RequireAuth";
import { RequireOnboarding } from "./app/components/RequireOnboarding";
import { RequireMember } from "./app/components/RequireMember";
import { PublicOnly } from "./app/components/PublicOnly";
import { AccountSetupGate } from "./app/components/AccountSetupGate";
import { ScrollManager } from "./app/components/ScrollManager";
import "./styles/index.css";
import { FunOrbitLoader } from "./app/components/FunOrbitLoader";
import { Toaster } from "./app/components/ui/sonner";
import { Analytics } from "@vercel/analytics/react";
import { SpeedInsights } from "@vercel/speed-insights/react";
import { reportError, startErrorReporting } from "./lib/errorReporting";
import { isChunkLoadError, recoverFromStaleChunk } from "./lib/staleChunk";
import { pruneStoredCache } from "./lib/requestCache";
import { useBindShopCart } from "./hooks/useShopCart";
import { useBindShopSaved } from "./hooks/useShopSaved";
import { getShopOverlays, subscribeShopOverlays } from "./lib/shop/overlayStore";

void startErrorReporting({
  sentryDsn: (import.meta.env.VITE_SENTRY_DSN || "").trim(),
  posthogKey: (import.meta.env.VITE_POSTHOG_KEY || "").trim(),
  posthogHost: (import.meta.env.VITE_POSTHOG_HOST || "").trim(),
});

// Stored lists from an earlier build, or too old to show, are dead weight in
// localStorage; clear them once the first screen is up.
window.setTimeout(pruneStoredCache, 5000);

const App = lazy(() => import("./app/App.tsx"));
const ForgotPassword = lazy(() => import("./app/pages/ForgotPassword.tsx"));
const ResetPassword = lazy(() => import("./app/pages/ResetPassword.tsx"));
const Onboarding = lazy(() => import("./app/pages/Onboarding.tsx"));
const Profile = lazy(() => import("./app/pages/Profile.tsx"));
const GuestProfile = lazy(() => import("./app/pages/GuestProfile.tsx"));
const PublicProfile = lazy(() => import("./app/pages/PublicProfile.tsx"));
const Feed = lazy(() => import("./app/pages/Feed.tsx"));
const RecommendedGames = lazy(() => import("./app/pages/RecommendedGames.tsx"));
const SavedPosts = lazy(() => import("./app/pages/SavedPosts.tsx"));
const PopularVenues = lazy(() => import("./app/pages/PopularVenues.tsx"));
const VenuePage = lazy(() => import("./app/pages/VenuePage.tsx"));
const RedeemInvite = lazy(() => import("./app/pages/RedeemInvite.tsx"));
const AccountSetup = lazy(() => import("./app/pages/AccountSetup.tsx"));
const LegalPage = lazy(() => import("./app/pages/LegalPage.tsx"));
const ShopHome = lazy(() => import("./app/pages/shop/ShopHome.tsx"));
const ShopBrowse = lazy(() => import("./app/pages/shop/ShopBrowse.tsx"));
const ShopProduct = lazy(() => import("./app/pages/shop/ShopProduct.tsx"));
const ShopCart = lazy(() => import("./app/pages/shop/ShopCart.tsx"));
const ShopSaved = lazy(() => import("./app/pages/shop/ShopSaved.tsx"));
const ShopOrders = lazy(() => import("./app/pages/shop/ShopOrders.tsx"));
const ShopOrder = lazy(() => import("./app/pages/shop/ShopOrder.tsx"));
// Development only: every product illustration in every colorway, for reviewing the art.
// The condition is a build-time constant, so production bundles leave the page out.
const ShopOverlays = lazy(() => import("./app/components/shop/ShopOverlays.tsx"));
const ArtContactSheet = import.meta.env.DEV ? lazy(() => import("./app/pages/shop/ArtContactSheet.tsx")) : null;

function RouteFallback() {
  return <FunOrbitLoader />;
}

/**
 * Keeps the shop bag and saved items pointed at whoever is signed in, wherever they
 * sign in: a guest's bag and saves are folded into their account the moment the
 * session appears.
 */
function ShopCartBinder() {
  const { user, loading } = useAuth();
  useBindShopCart(user?.id ?? null, loading);
  useBindShopSaved(user?.id ?? null, loading);
  return null;
}

/**
 * The shop's quick-add and mini-bag sheets, for every route. Their code loads the
 * first time one opens, then stays so later ones open (and close) without a wait.
 */
function ShopOverlaysHost() {
  const state = useSyncExternalStore(subscribeShopOverlays, getShopOverlays, getShopOverlays);
  const [needed, setNeeded] = useState(false);
  if (!needed && (state.quickAdd || state.miniBag)) setNeeded(true);
  return needed ? (
    <Suspense fallback={null}>
      <ShopOverlays />
    </Suspense>
  ) : null;
}

/**
 * Profile is the app's only account surface.
 *
 * Signed out it IS the sign-in screen; signed in it is your profile. There is no
 * `/login` page behind the map any more, because a first-time visitor should meet
 * the map, not a form — and when they do want an account, "Profile" is the one
 * place to look, exactly as it is for a member.
 */
function ProfileRoute() {
  const { user, loading } = useAuth();
  if (loading) return <RouteFallback />;
  if (!user) return <GuestProfile />;
  return (
    <RequireOnboarding>
      <Profile />
    </RequireOnboarding>
  );
}

/**
 * `/login` and `/signup` live on as aliases: password-reset mails, old bookmarks
 * and `?redirect=` links from invites all still point at them.
 */
function AuthAlias({ mode }: { mode: "signin" | "signup" }) {
  const location = useLocation();
  const search = new URLSearchParams(location.search);
  search.set("auth", mode);
  return <Navigate to={{ pathname: "/profile", search: `?${search.toString()}` }} state={location.state} replace />;
}

type RouteErrorBoundaryProps = { children: React.ReactNode };
type RouteErrorBoundaryState = { error: Error | null; reloadDeclined: boolean };

class RouteErrorBoundary extends Component<RouteErrorBoundaryProps, RouteErrorBoundaryState> {
  state: RouteErrorBoundaryState = { error: null, reloadDeclined: false };

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error, reloadDeclined: false };
  }

  // In production React does not rethrow what a boundary catches, so Sentry's
  // global handlers never see it; this is the only way these crashes get reported.
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // A screen's file from before a deploy (see lib/staleChunk): expected, not a
    // bug. Reload into the new version; report it only if that is not possible.
    if (isChunkLoadError(error)) {
      if (recoverFromStaleChunk(error)) return;
      this.setState({ reloadDeclined: true });
      if (navigator.onLine === false) return;
    }
    reportError(error, { componentStack: info.componentStack });
  }

  render() {
    const { error, reloadDeclined } = this.state;
    if (error) {
      const stale = isChunkLoadError(error);
      // The reload is already under way: show the app's loader, not an error.
      if (stale && !reloadDeclined) return <FunOrbitLoader tagline="Updating FUN…" />;
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      const title = stale ? (offline ? "You're offline" : "FUN was just updated") : "Something went wrong";
      const body = stale
        ? offline
          ? "This screen hasn't downloaded yet. Reconnect, then reload."
          : "Reload to get the latest version."
        : error.message || "Failed to load this page.";
      return (
        <div className="flex h-screen w-full items-center justify-center bg-background px-6">
          <div className="max-w-md text-center">
            <p className="text-lg font-semibold text-slate-100">{title}</p>
            <p className="mt-2 text-sm text-slate-400">{body}</p>
            <button
              type="button"
              className="mt-4 rounded-full bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/70"
              onClick={() => window.location.reload()}
            >
              Reload
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * One root, even across a hot reload.
 *
 * Vite re-evaluates this module when you edit it, which would call
 * `createRoot` a second time on a container that already has one — React logs
 * a red error and the edit appears to break the app. Holding the root on the
 * element makes an HMR pass a re-render instead.
 *
 * Worth the five lines because StrictMode below is only useful if the console
 * is trustworthy; a spurious error every time someone edits the entry file is
 * how people learn to ignore it.
 */
const container = document.getElementById("root")!;
type RootHolder = HTMLElement & { __funRoot?: ReturnType<typeof createRoot> };
const holder = container as RootHolder;
const root = holder.__funRoot ?? createRoot(container);
holder.__funRoot = root;

root.render(
  /*
    StrictMode is inert in production. The element itself stays in the bundle —
    a few bytes — but React's production build ships none of the double-invoke
    machinery, so a user's experience is byte-for-byte what it was. Verified
    against dist/: the react chunk contains no double-render path.
    
    What it buys: in dev, React calls every component twice and mounts each
    effect, unmounts it, then mounts it again. That turns the bugs that never
    throw into bugs you see immediately — a realtime channel that does not
    unsubscribe, a timer that is never cleared, a listener left attached. Those
    are invisible to Sentry, because nothing crashes; they surface as duplicate
    messages and a warm phone. This is the only thing that catches them before
    a user does, and FUN opens realtime channels on every chat thread.
    
    It also validates the purity the React Compiler assumes, so the two belong
    together.
  */
  <StrictMode>
  <AuthProvider>
    {/*
      Above the router, so unread state survives navigation and its three
      realtime channels are opened once per session rather than once per mount
      of whatever surface happens to be showing a badge.
    */}
    <UnreadProvider>
    <BrowserRouter>
      <ScrollManager />
      <ShopCartBinder />
      <ShopOverlaysHost />
      <RouteErrorBoundary>
        <Suspense fallback={<RouteFallback />}>
          <AccountSetupGate>
          <Routes>
            <Route path="/" element={<App />} />
            <Route path="/account-setup" element={<AccountSetup />} />
            <Route path="/terms" element={<LegalPage slug="terms" />} />
            <Route path="/privacy" element={<LegalPage slug="privacy" />} />
            <Route path="/guidelines" element={<LegalPage slug="guidelines" />} />
            <Route path="/child-safety" element={<LegalPage slug="child-safety" />} />
            <Route path="/login" element={<AuthAlias mode="signin" />} />
            <Route path="/signup" element={<AuthAlias mode="signup" />} />
            <Route
              path="/forgot-password"
              element={
                <PublicOnly>
                  <ForgotPassword />
                </PublicOnly>
              }
            />
            {/* Unguarded: the recovery link establishes a session, and PublicOnly
                would bounce it to "/" before the user can set a new password. */}
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route
              path="/onboarding"
              element={
                <RequireAuth>
                  <Onboarding />
                </RequireAuth>
              }
            />
            <Route path="/profile" element={<ProfileRoute />} />
            <Route
              path="/feed"
              element={
                <RequireMember
                  title="The feed is for players"
                  body="Recaps, notes and what the players near you are up to. The map stays open to everyone."
                >
                  <Feed />
                </RequireMember>
              }
            />
            <Route
              path="/feed/games"
              element={
                <RequireMember
                  title="Recommended games are for players"
                  body="We match games to your sports, level and week once you have a profile. Browse the map meanwhile."
                >
                  <RecommendedGames />
                </RequireMember>
              }
            />
            <Route
              path="/feed/saved"
              element={
                <RequireMember
                  title="Saved posts are for players"
                  body="Save photos and games from the feed and they wait for you here, on every device."
                >
                  <SavedPosts />
                </RequireMember>
              }
            />
            {/* Venues are public and games come through the guest-safe read, so Nearby needs no
                account; saving a venue asks for one at the tap. The old path still lands here. */}
            <Route path="/nearby" element={<PopularVenues />} />
            <Route path="/feed/venues" element={<Navigate to="/nearby" replace />} />
            <Route
              path="/athlete/:userId"
              element={
                <RequireMember
                  title="Players are visible to players"
                  body="Profiles, stats and histories are for people with an account — which means they can see yours too."
                >
                  <PublicProfile />
                </RequireMember>
              }
            />
            {/* A venue's own page, e.g. /venues/way/287016135. Open to guests, like the map's venues. */}
            <Route path="/venues/*" element={<VenuePage />} />
            <Route path="/g/:token" element={<RedeemInvite />} />
            {/* The shop: guests browse, fill a bag and save on the device; orders are for members. */}
            <Route path="/shop" element={<ShopHome />} />
            <Route path="/shop/browse" element={<ShopBrowse />} />
            <Route path="/shop/p/:slug" element={<ShopProduct />} />
            {ArtContactSheet ? <Route path="/shop/_art" element={<ArtContactSheet />} /> : null}
            <Route path="/shop/cart" element={<ShopCart />} />
            <Route path="/shop/saved" element={<ShopSaved />} />
            <Route
              path="/shop/orders"
              element={
                <RequireMember title="Orders live in your account" body="Sign in to see what you've ordered and where it is.">
                  <ShopOrders />
                </RequireMember>
              }
            />
            <Route
              path="/shop/orders/:orderId"
              element={
                <RequireMember title="Orders live in your account" body="Sign in to see this order.">
                  <ShopOrder />
                </RequireMember>
              }
            />
            <Route path="/terms-of-sale" element={<LegalPage slug="terms-of-sale" />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
          </AccountSetupGate>
        </Suspense>
      </RouteErrorBoundary>
    </BrowserRouter>
    <Toaster theme="dark" richColors position="top-center" />
    <Analytics />
    <SpeedInsights />
    </UnreadProvider>
  </AuthProvider>
  </StrictMode>
);
