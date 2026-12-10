import { useMemo } from "react";
import { formatOpeningHours } from "../../lib/openingHours";
import type { ReactNode } from "react";
import {
  Accessibility,
  Armchair,
  Building2,
  CircleParking,
  Clock,
  DoorOpen,
  Droplet,
  Globe,
  Layers,
  Lock,
  MapPin,
  Phone,
  ShowerHead,
  Sun,
  Ticket,
  Toilet,
  Umbrella,
  Users,
  Wifi,
} from "lucide-react";
import {
  formatAccess,
  formatAddress,
  formatCapacity,
  formatCoords,
  formatCount,
  formatLit,
  formatSurface,
  prettyLabel,
  telHref,
} from "../../lib/venueInfoHelpers";
import type { VenueGoogleDetails } from "../../../lib/api";
import type { VenueSelection } from "../mapboxMapTypes";
import { DetailRow, DetailSection } from "../cards/DetailRow";
import { Pill } from "../cards/Pill";

type Item = { key: string; label: string; icon: ReactNode };

type Props = {
  venue: VenueSelection;
  google?: VenueGoogleDetails | null;
  /** Normalised website, when the venue has one. */
  websiteHref?: string | null;
};

/**
 * The venue's facts, laid out like the "Event Details" list of the DevEvent
 * reference: one icon-led row per fact, then the amenities as tags.
 *
 * Most of this was already being fetched and thrown away — the OSM importer
 * dropped ~30 tags it received for free, and the Google lookup asked for four
 * fields. Nothing here is invented: these are claims about a real place, so a
 * tag that is merely absent renders nothing rather than a negative. ("no
 * toilets" and "nobody mapped the toilets" are different statements, and only
 * one of them is supported by the data.)
 */
export function VenueFactGrid({ venue, google, websiteHref = null }: Props) {
  const tags = venue.tags;

  // Countable facts read better as tags than as rows.
  const counts = useMemo(() => {
    const items: Item[] = [];
    const push = (key: string, label: string | null, icon: ReactNode) => {
      if (label) items.push({ key, label, icon });
    };
    push("hoops", formatCount(tags?.hoops, "hoop"), <Ticket className="size-3.5" aria-hidden />);
    push("lanes", formatCount(tags?.lanes, "lane"), <Ticket className="size-3.5" aria-hidden />);
    push("capacity", formatCapacity(tags?.capacity), <Users className="size-3.5" aria-hidden />);
    return items;
  }, [tags]);

  const amenities = useMemo(() => {
    const t = tags;
    const items: Item[] = [];
    const has = (v: string | undefined) => Boolean(v) && v !== "no";
    if (t) {
      if (has(t.toilets)) items.push({ key: "toilets", label: "Restrooms", icon: <Toilet className="size-3.5" aria-hidden /> });
      if (has(t.drinking_water))
        items.push({ key: "water", label: "Drinking water", icon: <Droplet className="size-3.5" aria-hidden /> });
      if (has(t.parking))
        items.push({ key: "parking", label: "Parking", icon: <CircleParking className="size-3.5" aria-hidden /> });
      if (has(t.shower)) items.push({ key: "shower", label: "Showers", icon: <ShowerHead className="size-3.5" aria-hidden /> });
      if (has(t.changing_room))
        items.push({ key: "changing", label: "Changing rooms", icon: <DoorOpen className="size-3.5" aria-hidden /> });
      if (has(t.internet_access) && t.internet_access !== "terminal")
        items.push({ key: "wifi", label: "Wi-Fi", icon: <Wifi className="size-3.5" aria-hidden /> });
      if (has(t.bench)) items.push({ key: "bench", label: "Seating", icon: <Armchair className="size-3.5" aria-hidden /> });
      if (has(t.covered)) items.push({ key: "covered", label: "Covered", icon: <Umbrella className="size-3.5" aria-hidden /> });
      if (t.wheelchair === "yes")
        items.push({ key: "wheelchair", label: "Step-free access", icon: <Accessibility className="size-3.5" aria-hidden /> });
      // "fee" is the one tag worth showing in both directions — free vs paid both matter.
      if (t.fee === "no") items.push({ key: "fee", label: "Free to use", icon: <Ticket className="size-3.5" aria-hidden /> });
      else if (has(t.fee)) items.push({ key: "fee", label: "Paid", icon: <Ticket className="size-3.5" aria-hidden /> });
    }
    // Google fills gaps OSM left blank, never overriding a mapped tag.
    if (!items.some((i) => i.key === "wheelchair") && google?.wheelchairAccessible) {
      items.push({ key: "wheelchair", label: "Step-free access", icon: <Accessibility className="size-3.5" aria-hidden /> });
    }
    if (!items.some((i) => i.key === "parking") && google?.freeParking) {
      items.push({ key: "parking", label: "Free parking", icon: <CircleParking className="size-3.5" aria-hidden /> });
    }
    return items;
  }, [tags, google]);

  // OSM hours are terse ("Mo-Fr 08:00-22:00"); Google's weekday lines read
  // better, so prefer them when the venue matched a real place. The parser
  // groups days ("Mon–Fri 8am–8pm") and returns null on anything exotic; the raw
  // OSM string is the fallback so information is never lost, just unformatted.
  const osmHours = useMemo(() => {
    const spec = venue.opening_hours?.trim();
    if (!spec) return [];
    return [formatOpeningHours(spec) ?? spec];
  }, [venue.opening_hours]);
  const googleHours = google?.openingHours?.length ? google.openingHours : null;
  const hours = googleHours ?? osmHours;

  const operator = prettyLabel(venue.operator);
  const address = google?.formattedAddress ?? formatAddress(tags?.addr);
  const phone = tags?.phone ?? google?.phone ?? null;
  const phoneLink = telHref(phone);
  const surface = formatSurface(venue.surface);
  const lit = formatLit(venue.lit);
  const access = formatAccess(venue.access);
  const closed = google?.businessStatus && google.businessStatus !== "OPERATIONAL";
  const tagsToShow = [...counts, ...amenities];
  /** "Hours · community fix" when members agreed on the value shown. */
  const fixed = (field: "surface" | "lit" | "opening_hours" | "website") =>
    venue.community?.[field] ? " · community fix" : "";

  return (
    <div className="space-y-6">
      {closed ? (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-sm text-amber-200">
          Google lists this place as{" "}
          {google?.businessStatus === "CLOSED_TEMPORARILY" ? "temporarily closed" : "permanently closed"}.
        </p>
      ) : null}

      <DetailSection title="Details" id="venue-details-heading">
        <div className="space-y-4">
          <DetailRow
            icon={Clock}
            label={
              (typeof google?.openNow === "boolean"
                ? `Hours · ${google.openNow ? "open now" : "closed now"}`
                : "Hours") + fixed("opening_hours")
            }
          >
            {hours.length > 0 ? (
              <div className={googleHours ? "space-y-0.5 text-sm" : "font-mono text-sm tracking-tight"}>
                {hours.map((line, i) => (
                  <div key={i} className="break-words">
                    {line}
                  </div>
                ))}
              </div>
            ) : (
              <span className="text-slate-400">Not listed</span>
            )}
          </DetailRow>

          <DetailRow
            icon={MapPin}
            label="Where"
            sub={address ? formatCoords(venue.center.lat, venue.center.lng) : undefined}
          >
            {address ? (
              <span className="break-words">{address}</span>
            ) : (
              <span className="font-mono text-sm tracking-tight">
                {formatCoords(venue.center.lat, venue.center.lng)}
              </span>
            )}
          </DetailRow>

          {surface ? (
            <DetailRow icon={Layers} label={`Surface${fixed("surface")}`}>
              {surface}
            </DetailRow>
          ) : null}
          {lit ? (
            <DetailRow icon={Sun} label={`Lights${fixed("lit")}`}>
              {lit}
            </DetailRow>
          ) : null}
          {access ? (
            <DetailRow icon={Lock} label="Access">
              {access}
            </DetailRow>
          ) : null}
          {operator ? (
            <DetailRow icon={Building2} label="Operated by">
              {operator}
            </DetailRow>
          ) : null}
          {phone ? (
            <DetailRow icon={Phone} label="Phone">
              {phoneLink ? (
                <a
                  href={phoneLink}
                  className="underline decoration-dotted underline-offset-2 hover:text-white"
                >
                  {phone}
                </a>
              ) : (
                phone
              )}
            </DetailRow>
          ) : null}
          {websiteHref ? (
            <DetailRow icon={Globe} label={`Website${fixed("website")}`}>
              <a
                href={websiteHref}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all text-primary underline-offset-2 hover:underline"
              >
                {websiteHref.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
              </a>
            </DetailRow>
          ) : null}
        </div>
      </DetailSection>

      {tagsToShow.length > 0 ? (
        <DetailSection title="Amenities" id="venue-amenities-heading">
          <div className="flex flex-wrap gap-1.5">
            {tagsToShow.map((a) => (
              <Pill key={a.key}>
                <span className="text-primary/90">{a.icon}</span>
                {a.label}
              </Pill>
            ))}
          </div>
        </DetailSection>
      ) : null}
    </div>
  );
}
