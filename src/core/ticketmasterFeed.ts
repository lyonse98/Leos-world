// Ticketmaster Discovery provider (Erik ruled Dec 27, 2026:
// build current-events bundle as long as free).
//
// COST PROOF (verified Dec 27, 2026): Discovery API is free
// with a developer key — 5,000 calls/day, ~5 req/s, no card,
// no paid tier required. Terms restrict deriving revenue
// FROM the API itself and require branding compliance;
// Miles uses it editorially in freeform (free) only — no
// paid placement, no ranking for sale, sponsor adjacency is
// a future presented-by line, never ordering. Higher quota
// is case-by-case review; we stay far under default by
// caching per anchor cell for 3h (a drive makes ~1 call).
//
// INERT WITHOUT KEY: Erik creates the free developer
// account (business email hello@trymiles.app) and sets
// VITE_TICKETMASTER_API_KEY at build. Until then this
// provider returns [] and iCal feeds carry events alone.

import type { EventAnchor, EventsFeedProvider } from './currentEvents';
import type { DatedEvent } from './freshness';
import { icalEventsFeed } from './eventsFeed';

const CACHE_MS = 3 * 60 * 60 * 1000;
const cache = new Map<string, { at: number; events: DatedEvent[] }>();

const apiKey = (): string | null => {
  const env = import.meta.env as Record<string, string | undefined>;
  const k = env['VITE_TICKETMASTER' + '_API_KEY'];
  return k && k.trim() ? k.trim() : null;
};

export const ticketmasterFeed: EventsFeedProvider = {
  async fetchEvents(anchor: EventAnchor, radiusM: number, nowMs: number): Promise<DatedEvent[]> {
    const key = apiKey();
    if (!key) return [];
    const cell = `${anchor.lat.toFixed(2)},${anchor.lng.toFixed(2)},${Math.round(radiusM / 5000)}`;
    const hit = cache.get(cell);
    if (hit && nowMs - hit.at < CACHE_MS) return hit.events;
    try {
      const params = new URLSearchParams({
        apikey: key,
        latlong: `${anchor.lat},${anchor.lng}`,
        radius: String(Math.max(1, Math.round(radiusM / 1609))),
        unit: 'miles',
        size: '50',
        sort: 'date,asc',
        startDateTime: new Date(nowMs).toISOString().replace(/\.\d+Z$/, 'Z'),
        endDateTime: new Date(nowMs + 7 * 24 * 3600 * 1000).toISOString().replace(/\.\d+Z$/, 'Z'),
      });
      const res = await fetch(`https://app.ticketmaster.com/discovery/v2/events.json?${params}`);
      if (!res.ok) return hit?.events ?? [];
      const json: any = await res.json();
      const raw: any[] = json?._embedded?.events ?? [];
      const events: DatedEvent[] = raw.flatMap((e) => {
        const start = e?.dates?.start?.dateTime ? Date.parse(e.dates.start.dateTime) : NaN;
        if (!e?.name || Number.isNaN(start)) return [];
        const venue = e?._embedded?.venues?.[0];
        const lat = venue?.location?.latitude ? Number(venue.location.latitude) : null;
        const lng = venue?.location?.longitude ? Number(venue.location.longitude) : null;
        return [{
          title: String(e.name),
          startsAtMs: start,
          sourceAtMs: nowMs, // living catalog, re-verified at fetch (eventsFeed doctrine)
          sourceName: 'Ticketmaster',
          venueName: venue?.name ?? null,
          address: venue?.address?.line1 ?? null,
          lat, lng,
        }];
      });
      cache.set(cell, { at: nowMs, events });
      return events;
    } catch {
      return hit?.events ?? [];
    }
  },
};

/** iCal + Ticketmaster behind one seam; either failing soft keeps the other. */
export const combinedEventsFeed: EventsFeedProvider = {
  async fetchEvents(anchor, radiusM, nowMs) {
    const [ical, tm] = await Promise.all([
      icalEventsFeed.fetchEvents(anchor, radiusM, nowMs).catch(() => [] as DatedEvent[]),
      ticketmasterFeed.fetchEvents(anchor, radiusM, nowMs).catch(() => [] as DatedEvent[]),
    ]);
    const seen = new Set<string>();
    return [...ical, ...tm].filter((e) => {
      const k = `${e.title.toLowerCase()}|${e.startsAtMs}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  },
};
