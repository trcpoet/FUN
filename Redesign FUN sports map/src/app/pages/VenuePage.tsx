import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate, useParams } from "react-router";
import { ArrowLeft, MapPin } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useGoBack } from "../../hooks/useGoBack";
import { getLastKnownCoords } from "../../hooks/useGeolocation";
import { useVenuePageData } from "../../hooks/useVenuePageData";
import { returnToForGame, returnToForNote } from "../../lib/guestAccess";
import { venueIdFromSplat, venueOnMapPath, venuePagePath } from "../../lib/venuePath";
import { venueDisplayName } from "../lib/venueInfoHelpers";
import { VenueInfoPopup } from "../components/VenueInfoPopup";
import { SignInGate, type SignInGateAction } from "../components/SignInGate";

/**
 * A venue's own page — `/venues/way/287016135`.
 *
 * The map's place panel is a glance beside the map; this is the same venue as a page:
 * it opens without waiting for the map, Back returns to wherever you came from, and the
 * link can be shared and opened signed out. It renders the very same panel component in
 * its `page` layout, so the two can never drift apart.
 *
 * What only the map can do — draw a route, drop a game or a note on the spot, open a
 * game or a note — hands off to the map with a deep link (`?focusVenueId=…&then=…`,
 * `?focusGameId=`, `?focusNoteId=`), where those flows already live.
 *
 * Guests browse: the panel's reads are the guest-safe ones, and anything that writes or
 * names a person asks for an account at the moment it is tapped.
 */
export default function VenuePage() {
  const params = useParams();
  const venueId = venueIdFromSplat(params["*"]);
  const navigate = useNavigate();
  const goBack = useGoBack("/");
  const { user } = useAuth();
  const currentUserId = user?.id ?? null;
  const { state, reload } = useVenuePageData(venueId, currentUserId);
  // Distance and walk time without asking for location: the last fix the map saw, if any.
  const viewerCoords = useMemo(() => getLastKnownCoords(), []);

  const [gate, setGate] = useState<SignInGateAction | null>(null);
  const [gateReturnTo, setGateReturnTo] = useState<string | null>(null);
  const askToSignIn = (action: SignInGateAction, returnTo: string) => {
    setGateReturnTo(returnTo);
    setGate(action);
  };

  const venueName = state.status === "ready" ? venueDisplayName(state.venue) : null;
  useEffect(() => {
    if (!venueName) return;
    const previous = document.title;
    document.title = `${venueName} · FUN`;
    return () => {
      document.title = previous;
    };
  }, [venueName]);

  if (!venueId || state.status === "missing") {
    return (
      <PageMessage
        onBack={goBack}
        title="This place isn't on FUN"
        body="The link may be old, or the venue was removed from the map data."
        action={{ label: "Open the map", onClick: () => navigate("/") }}
      />
    );
  }

  if (state.status === "error") {
    return (
      <PageMessage
        onBack={goBack}
        title="Couldn't load this place"
        body="Check your connection and try again."
        action={{ label: "Try again", onClick: reload }}
      />
    );
  }

  if (state.status === "loading") {
    return <VenuePageSkeleton onBack={goBack} />;
  }

  const { venue, lists } = state;
  const id = venue.id;
  const pagePath = venuePagePath(id);

  // A member continues on the map; a guest is asked first, and comes back to the same step.
  const handOff = (action: "create" | "note") => {
    const target = venueOnMapPath(id, action);
    if (!currentUserId) {
      askToSignIn("create", target);
      return;
    }
    navigate(target);
  };

  const ensure = (action: SignInGateAction) => async () => {
    if (currentUserId) return true;
    askToSignIn(action, pagePath);
    return false;
  };

  return (
    <>
      <VenueInfoPopup
        layout="page"
        open
        venue={venue}
        gamesNearby={lists.atVenue}
        gamesNearbyRing={lists.nearby}
        notesAtVenue={lists.notes}
        currentUserId={currentUserId}
        viewerCoords={viewerCoords}
        onClose={goBack}
        onShowOnMap={() => navigate(venueOnMapPath(id))}
        onNavigateTo={() => navigate(venueOnMapPath(id, "route"))}
        onCreateGame={() => handOff("create")}
        onCreateNote={() => handOff("note")}
        onOpenGameDetails={(game) => navigate(returnToForGame(game.id))}
        onOpenNote={(note) => navigate(returnToForNote(note.id))}
        ensureSession={ensure("review")}
        ensureEditSession={ensure("edit")}
      />
      <SignInGate action={gate} returnTo={gateReturnTo} onClose={() => setGate(null)} />
    </>
  );
}

function PageFrame({ onBack, children }: { onBack: () => void; children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-[100dvh] w-full max-w-5xl flex-col bg-background text-slate-100 md:border-x md:border-[var(--outline-ghost)]">
      <div className="flex h-14 items-center px-3 pt-[env(safe-area-inset-top)]">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          title="Back"
          className="inline-flex size-10 items-center justify-center rounded-full bg-surface-2 text-slate-200 transition-colors hover:bg-surface-3 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          <ArrowLeft className="size-5" aria-hidden />
        </button>
      </div>
      {children}
    </main>
  );
}

function PageMessage({
  onBack,
  title,
  body,
  action,
}: {
  onBack: () => void;
  title: string;
  body: string;
  action: { label: string; onClick: () => void };
}) {
  return (
    <PageFrame onBack={onBack}>
      <div className="flex flex-1 flex-col items-center justify-center px-6 pb-24 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-surface-1 text-primary" aria-hidden>
          <MapPin className="size-6" />
        </span>
        <h1 className="mt-4 font-display text-xl font-bold text-white">{title}</h1>
        <p className="mt-1.5 max-w-sm text-sm text-slate-400">{body}</p>
        <button
          type="button"
          onClick={action.onClick}
          className="mt-5 inline-flex min-h-10 items-center justify-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60"
        >
          {action.label}
        </button>
      </div>
    </PageFrame>
  );
}

/** The page's shape while the venue row loads: the hero, the name, the actions. */
function VenuePageSkeleton({ onBack }: { onBack: () => void }) {
  return (
    <PageFrame onBack={onBack}>
      <div role="status" aria-label="Loading this place" className="flex-1">
        <div className="-mt-14 h-[clamp(14rem,40vh,22rem)] w-full animate-pulse bg-white/[0.04]" />
        <div className="space-y-3 px-4 pt-4 md:px-6">
          <div className="h-3 w-32 animate-pulse rounded bg-white/5" />
          <div className="h-7 w-2/3 animate-pulse rounded bg-white/[0.07]" />
          <div className="h-3 w-48 animate-pulse rounded bg-white/5" />
          <div className="flex gap-2 pt-2">
            <div className="h-10 w-28 animate-pulse rounded-full bg-white/5" />
            <div className="h-10 w-24 animate-pulse rounded-full bg-white/5" />
          </div>
        </div>
      </div>
    </PageFrame>
  );
}
