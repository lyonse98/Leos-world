// Discovery and fact packs for the fresh shell.
//
// Candidates come from Google Places (New), the historic registry
// dataset, and the curated major-places table. A live story's fact
// pack (spec S7) assembles identity + coordinates + Places data +
// Wikipedia / Wikidata / registry facts + local context; specific
// claims in a generated story must trace to this pack.

import registryData from '../data/sd-historic-registry.json';
import { MAJOR_PLACES } from '../content/majorPlaces';
import { isTier1HouseException } from '../data/tier1HouseExceptions';
import { activePartners, partnerForPlaceName, PARTNERS, type Partner } from '../data/partners';
import { ROUTE_TAGS } from '../data/routeTags';
import { matchInputs } from './profile';
import { profileScoreBoost, profileWeightMap, type ProfileTopicWeight } from './profileRank';
import { DATE_FREEFORM_BOOST_MAX, monthDayOf, placeKeysWithDateOn } from './onThisDay';
import { houseImportanceFor } from '../data/houseImportance';
import { isHousePlaceName } from './houseClass';
import { findNamedArea } from '../services/namedAreas';
import { calculateDistance } from '../utils/geo';
import {
  hoursEvidenceFromWire,
  type PlaceHoursEvidence,
  type PlacesOpeningHoursWire,
  type PlacesSecondaryHoursWire,
} from './placesHours';

export interface GeoPoint {
  lat: number;
  lng: number;
}

export interface RegistryRecord {
  name: string;
  lat: number;
  lng: number;
  address: string | null;
  registers: string[];
  designatedYear: number | null;
  significance: string | null;
  architect: string | null;
  coordQuality: string;
}

const REGISTRY = registryData as RegistryRecord[];

export interface Candidate {
  name: string;
  lat: number;
  lng: number;
  source: 'places' | 'registry' | 'major' | 'library';
  types: string[];
  rating: number | null;
  userRatings: number | null;
  address: string | null;
  tier1: boolean;
  /**
   * Partner class (v16.2): the id of the ACTIVE partner whose
   * site this candidate is, when the driver is inside that
   * partner's serve radius — set by applyPartnerBoost, the
   * partner road to Tier-1. Null everywhere else, and null
   * everywhere while the partner registry is dormant.
   */
  partnerId: string | null;
  /** Selection score (higher = serve sooner). */
  score: number;
  registry: RegistryRecord | null;
  distanceM: number;
  /**
   * Hours evidence (Dec 3, 2026, placesHours.ts): populated
   * only when the search asked for it (the lookup seat's
   * open-now build — searchNearbyWithKeyWalk's includeHours).
   * Discovery's own searches never ask, so their candidates
   * carry none and their field mask is unchanged.
   */
  hours?: PlaceHoursEvidence | null;
  /** Dec 31, 2026 compelling-first: unified compellingness score
   * (library storyShape/quality vs live popularity estimate,
   * distance/heading/heard priced in). Set by tour merge. */
  compelling?: number;
  libraryAngle?: string;
}

/**
 * The configured Google keys for freeform discovery's Places
 * calls, in the App's order (Places, Maps, Gemini), deduped
 * with blanks dropped — the list the key walk below tries,
 * per call. The bundle's keys carry DIFFERENT API-restriction
 * lists (Nov 3, 2026, probe-verified), so no single key can
 * be "the" Places key: the key named Places may be
 * restriction-blocked for a call another key answers. This
 * module previously took the first configured key only, so a
 * restriction-blocked first key silently emptied freeform
 * discovery on every drive — the same failure the v16.2
 * audit fix closed in currentEvents.ts, closed here as the
 * Slice 9 rider (Nov 17, 2026) under the identical discipline.
 */
const placesKeys = (): string[] => {
  const raw = [
    import.meta.env.VITE_GOOGLE_PLACES_API_KEY as string | undefined,
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined,
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined,
  ];
  return [...new Set(raw.map(k => (typeof k === 'string' ? k.trim() : '')).filter(k => k.length > 0))];
};

/** The maps retry backoff (routeMode's discipline): one retry pass, after this pause. */
const PLACES_RETRY_DELAY_MS = 1200;

const placesSleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

export const STORY_TYPES = [
  'tourist_attraction',
  'museum',
  'park',
  'church',
  'zoo',
  'aquarium',
  'stadium',
  'library',
  'university',
  'cemetery',
  'art_gallery',
  'performing_arts_theater',
  'marina',
  'lighthouse',
];

/**
 * The Ask Miles seat's OWN nearby type set (Dec 3, 2026 —
 * Erik: "Build the 4 fixes + wire profile & shelf in", fix 2
 * of the Dec 2 seat audit). The seat's near call borrowed
 * STORY_TYPES from freeform story discovery, and that fence —
 * fourteen story-worthy types, ZERO food or drink — starved
 * Places of the very candidates the most common suggestion
 * asks are about: "tacos near here" could only ever be
 * answered with museums and parks. The seat now asks with its
 * own set: the story types (things to see and do) plus the
 * food / drink / going-out types a recommendation question is
 * actually about. STORY_TYPES itself is untouched — freeform
 * discovery depends on its exact shape, and the harness pins
 * it byte-identical. (Places caps searchNearby includedTypes
 * at 50; this set is 48.)
 */
export const SEAT_NEAR_TYPES: readonly string[] = [
  ...STORY_TYPES,
  'restaurant',
  'cafe',
  'coffee_shop',
  'bar',
  'pub',
  'wine_bar',
  'night_club',
  'bakery',
  'bagel_shop',
  'dessert_shop',
  'ice_cream_shop',
  'juice_bar',
  'tea_house',
  'fast_food_restaurant',
  'meal_takeaway',
  'sandwich_shop',
  'breakfast_restaurant',
  'brunch_restaurant',
  'hamburger_restaurant',
  'pizza_restaurant',
  'mexican_restaurant',
  'seafood_restaurant',
  'italian_restaurant',
  'japanese_restaurant',
  'chinese_restaurant',
  'american_restaurant',
  'sushi_restaurant',
  'ramen_restaurant',
  'steak_house',
  'thai_restaurant',
  'indian_restaurant',
  'korean_restaurant',
  'vietnamese_restaurant',
  'mediterranean_restaurant',
];

interface PlacesResult {
  id?: string;
  displayName?: { text?: string };
  location?: { latitude?: number; longitude?: number };
  rating?: number;
  userRatingCount?: number;
  types?: string[];
  formattedAddress?: string;
  regularOpeningHours?: PlacesOpeningHoursWire;
  currentOpeningHours?: PlacesOpeningHoursWire;
  currentSecondaryOpeningHours?: PlacesSecondaryHoursWire[];
  regularSecondaryOpeningHours?: PlacesSecondaryHoursWire[];
  utcOffsetMinutes?: number;
}

/**
 * ONE pass of the searchNearby key walk: every configured
 * key in order until one ANSWERS. A key that answers — even
 * with zero places — is definitive: the service itself
 * judged the query, so later keys are not tried for it. A
 * non-OK response (a 403 restriction block above all), an
 * unparseable body, or a transport failure moves to the
 * next key, never fails the call. Returns null when no key
 * answered. This is routeMode's geocodePass discipline,
 * carried to freeform discovery (Slice 9 rider, Nov 17,
 * 2026 — the module previously took a single key and
 * returned [] on its first error).
 */
async function searchNearbyPass(
  center: GeoPoint,
  radiusM: number,
  keys: string[],
  fetchFn: typeof fetch,
  includedTypes: readonly string[] = STORY_TYPES,
  opts: { includeHours?: boolean } = {},
): Promise<Candidate[] | null> {
  // The hours fields ride the mask ONLY when the caller asks
  // (Dec 3, 2026): they are Atmosphere-tier fields, and
  // freeform discovery — this walk's original caller — must
  // not pay for evidence it never reads. The seat asks.
  const fieldMask =
    'places.displayName,places.location,places.rating,places.userRatingCount,places.types,places.formattedAddress' +
    (opts.includeHours
      ? ',places.regularOpeningHours,places.currentOpeningHours,places.currentSecondaryOpeningHours,places.regularSecondaryOpeningHours,places.utcOffsetMinutes'
      : '');
  for (const key of keys) {
    let res: Response;
    try {
      res = await fetchFn('https://places.googleapis.com/v1/places:searchNearby', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask': fieldMask,
        },
        body: JSON.stringify({
          includedTypes,
          maxResultCount: 20,
          rankPreference: 'POPULARITY',
          locationRestriction: {
            circle: {
              center: { latitude: center.lat, longitude: center.lng },
              radius: radiusM,
            },
          },
        }),
      });
    } catch {
      continue; // transport failure → the next key
    }
    if (!res.ok) continue; // blocked / failed key → the next key
    let parsed: { places?: PlacesResult[] };
    try {
      parsed = (await res.json()) as { places?: PlacesResult[] };
    } catch {
      continue; // an unparseable body is not an answer
    }
    const out: Candidate[] = [];
    for (const p of parsed.places ?? []) {
      const name = p.displayName?.text;
      const lat = p.location?.latitude;
      const lng = p.location?.longitude;
      if (!name || lat === undefined || lng === undefined) continue;
      out.push({
        name,
        lat,
        lng,
        source: 'places',
        types: p.types ?? [],
        rating: p.rating ?? null,
        userRatings: p.userRatingCount ?? null,
        address: p.formattedAddress ?? null,
        tier1: false,
        partnerId: null,
        score: 0,
        registry: null,
        distanceM: calculateDistance(center.lat, center.lng, lat, lng),
        ...(opts.includeHours
          ? {
              hours: hoursEvidenceFromWire({
                regular: p.regularOpeningHours ?? null,
                current: p.currentOpeningHours ?? null,
                secondary: [
                  ...(p.currentSecondaryOpeningHours ?? []),
                  ...(p.regularSecondaryOpeningHours ?? []),
                ],
                utcOffsetMinutes: p.utcOffsetMinutes ?? null,
                nowMs: Date.now(),
              }),
            }
          : {}),
      });
    }
    return out;
  }
  return null;
}

/**
 * Freeform discovery's Places call under the key-walk
 * discipline: one pass over every configured key; when no
 * key answers, ONE retry pass after the 1.2 s maps backoff;
 * fail-soft to [] — never an exception, and never again a
 * silent single-key empty.
 */
export async function searchNearbyWithKeyWalk(
  center: GeoPoint,
  radiusM: number,
  keys: string[],
  fetchFn: typeof fetch = fetch,
  opts: {
    sleep?: (ms: number) => Promise<void>;
    /**
     * The caller's type fence (Dec 3, 2026): defaults to
     * STORY_TYPES, so every standing caller is byte-identical;
     * the Ask Miles seat passes SEAT_NEAR_TYPES, its own set.
     */
    includedTypes?: readonly string[];
    /**
     * Hours evidence on the mask (Dec 3, 2026, QA
     * improvements): Atmosphere-tier fields the seat reads
     * for open-now truthfulness; standing callers never ask.
     */
    includeHours?: boolean;
  } = {},
): Promise<Candidate[]> {
  if (keys.length === 0) return [];
  const sleep = opts.sleep ?? placesSleep;
  const includedTypes = opts.includedTypes ?? STORY_TYPES;
  const passOpts = { includeHours: opts.includeHours === true };
  const first = await searchNearbyPass(center, radiusM, keys, fetchFn, includedTypes, passOpts);
  if (first !== null) return first;
  await sleep(PLACES_RETRY_DELAY_MS);
  const second = await searchNearbyPass(center, radiusM, keys, fetchFn, includedTypes, passOpts);
  return second ?? [];
}

async function searchNearby(center: GeoPoint, radiusM: number): Promise<Candidate[]> {
  return searchNearbyWithKeyWalk(center, radiusM, placesKeys());
}

/** Registry records near a point. Selection-eligible = verified coords only; the rest are facts-only. */
export function registryNear(center: GeoPoint, radiusM: number): RegistryRecord[] {
  return REGISTRY.filter(r => calculateDistance(center.lat, center.lng, r.lat, r.lng) <= radiusM);
}

function isNational(rec: RegistryRecord): boolean {
  return rec.registers.includes('national');
}

/**
 * Does this registry record confer Tier-1 on the candidate it
 * folds onto? A national listing does — UNLESS the candidate is
 * a house (Erik's ruling, Nov 15, 2026): a registered residence
 * is a residence however it is listed, and the Nov 14 field
 * evidence was National-Register houses riding the Tier-1
 * pending lane and displacement protection like landmark
 * stories. The score boost is untouched (a national house still
 * out-scores a local one); only the tier privilege goes.
 *
 * For a house, the curated exception list is the ONLY road to
 * Tier-1, whatever its register: the Nov 15 tour-importance
 * audits judged houses on story, people and portal value, not
 * on register class — and nine of the 24 exceptions are
 * local-register houses the audits promoted (the Whaley House
 * among them: a National Historic Landmark in reality, carried
 * as local-only by this dataset). The exception is judged on
 * either name the candidate carries (the Places display name or
 * the registry's own), the same two-dialect rule the portal
 * gate judges a place by.
 */
function registryConfersTier1(candidateName: string, rec: RegistryRecord): boolean {
  const house = isHousePlaceName(candidateName) || isHousePlaceName(rec.name);
  if (house) return isTier1HouseException(candidateName) || isTier1HouseException(rec.name);
  return isNational(rec);
}

const REGISTRY_BOOST_CAP = 25;

/**
 * Merge Places + registry + major candidates around a center, fold
 * duplicates (same ground within 150 m or same name), and score.
 * Registry significance boost is capped for local-only records and
 * uncapped for national/both (the registry doctrine).
 */
export async function discoverCandidates(center: GeoPoint, radiusM: number): Promise<Candidate[]> {
  const places = await searchNearby(center, radiusM);
  const byGround = new Map<string, Candidate>();
  const groundKey = (c: Candidate) => c.name.toLowerCase().trim();

  for (const p of places) byGround.set(groundKey(p), p);

  for (const rec of registryNear(center, radiusM)) {
    if (rec.coordQuality !== 'verified') continue; // facts-only, never selection-eligible
    const dist = calculateDistance(center.lat, center.lng, rec.lat, rec.lng);
    const national = isNational(rec);
    const boost = national ? 45 : REGISTRY_BOOST_CAP;
    const existingKey = [...byGround.keys()].find(k => {
      const c = byGround.get(k) as Candidate;
      return k === rec.name.toLowerCase().trim() || calculateDistance(c.lat, c.lng, rec.lat, rec.lng) <= 150;
    });
    if (existingKey) {
      const c = byGround.get(existingKey) as Candidate;
      c.registry = rec;
      c.score += boost;
      if (registryConfersTier1(c.name, rec)) c.tier1 = true;
    } else {
      byGround.set(rec.name.toLowerCase().trim(), {
        name: rec.name,
        lat: rec.lat,
        lng: rec.lng,
        source: 'registry',
        types: ['historic_site'],
        rating: null,
        userRatings: null,
        address: rec.address,
        tier1: registryConfersTier1(rec.name, rec),
        partnerId: null,
        score: 20 + boost,
        registry: rec,
        distanceM: dist,
      });
    }
  }

  for (const major of MAJOR_PLACES) {
    const dist = calculateDistance(center.lat, center.lng, major.lat, major.lng);
    if (dist > Math.max(radiusM, 1500)) continue;
    const existingKey = [...byGround.keys()].find(k => {
      const c = byGround.get(k) as Candidate;
      return k === major.name.toLowerCase().trim() || calculateDistance(c.lat, c.lng, major.lat, major.lng) <= 150;
    });
    if (existingKey) {
      const c = byGround.get(existingKey) as Candidate;
      c.name = major.name; // the name people actually use wins
      c.score += major.historicalScore / 4;
      if (major.tier1) c.tier1 = true;
    } else {
      byGround.set(major.name.toLowerCase().trim(), {
        name: major.name,
        lat: major.lat,
        lng: major.lng,
        source: 'major',
        types: major.types,
        rating: null,
        userRatings: null,
        address: null,
        tier1: major.tier1,
        partnerId: null,
        score: 30 + major.historicalScore / 4,
        registry: null,
        distanceM: dist,
      });
    }
  }

  const out = [...byGround.values()];
  for (const c of out) {
    const popularity = c.rating !== null ? (c.rating - 3.5) * 20 + Math.min(20, Math.log10((c.userRatings ?? 0) + 1) * 8) : 0;
    c.score += popularity - c.distanceM / 90;
  }
  applyHouseDemotion(out);
  applyPartnerBoost(out);
  applyProfileBoost(out);
  applyDateBoost(out);
  out.sort((a, b) => b.score - a.score);
  return out;
}

/**
 * House demotion in freeform discovery (field fix F1, Nov 12,
 * 2026 — the same Erik ruling the route composer applies):
 * a residence-subject candidate (a registry spec house, a
 * named cottage/mansion/residence) loses points — enough to
 * sink it below the landmarks, majors and ordinary places it
 * competes with in the serve cycle's ordering, registry boost
 * included. Ordering only, as a backstop: the serve cycle's
 * portal-or-nothing gate (Nov 14, 2026) decides whether a house
 * may serve at all. Nothing here ever removes a candidate —
 * the serve cycle falls through the ordered list, so a sunk
 * house still serves when it is the only licensed story in
 * range.
 *
 * Since Nov 15, 2026 the penalty is graduated by the
 * tour-importance audits (houseImportance.ts), because the
 * flat F1 penalty could not tell houses apart: in a dense pool
 * every house took the same −50, so dead-weight houses ordered
 * among themselves by distance alone and surfaced exactly as
 * often as solid ones (the Day-10 Alice Lee Residence serve —
 * audit DEAD WEIGHT, style prose, anonymous owner). Now:
 *   SOLID audited houses       −30 (closer to ordinary places)
 *   unaudited houses           −50 (the flat F1 penalty, exact)
 *   DEAD WEIGHT audited houses −70 (last resort among houses)
 * The 20-point steps are sized against the distance term
 * (−1 point per 90 m): a step is worth ~1.8 km of distance,
 * more than the serve radius spans, so in a pool the
 * importance class — not a few hundred metres — decides
 * house-vs-house order, while distance still orders within a
 * class. Tier-1 exception houses are untouched by the
 * graduation: their F1 −50 stands exactly as the tier build
 * left it (their privilege is the tier lane, not score). A
 * PROMOTE-class record without an exception grant (none exist
 * by construction — all 24 PROMOTEs are exceptions) would take
 * the SOLID step rather than sink unaudited.
 */
export const HOUSE_SCORE_PENALTY = 50;
export const HOUSE_SCORE_PENALTY_SOLID = 30;
export const HOUSE_SCORE_PENALTY_DEAD = 70;

function houseScorePenalty(c: Candidate): number {
  if (isTier1HouseException(c.name) || (c.registry && isTier1HouseException(c.registry.name))) {
    return HOUSE_SCORE_PENALTY;
  }
  const imp = houseImportanceFor(c.name) ?? (c.registry ? houseImportanceFor(c.registry.name) : null);
  if (!imp) return HOUSE_SCORE_PENALTY;
  return imp.verdict === 'DEAD WEIGHT' ? HOUSE_SCORE_PENALTY_DEAD : HOUSE_SCORE_PENALTY_SOLID;
}

export function applyHouseDemotion(candidates: Candidate[]): void {
  for (const c of candidates) {
    if (isHousePlaceName(c.name)) c.score -= houseScorePenalty(c);
  }
}

/**
 * Partner class in freeform discovery (v16.2 Slice 1, Nov 16,
 * 2026): a candidate that IS an ACTIVE partner's site — judged
 * on either name it carries, the Places display name or the
 * registry's own, the same two-dialect rule as the Tier-1
 * house exceptions — and whose ground lies inside the
 * partner's serve radius (the candidate's distanceM is the
 * driver's distance to the site itself) earns Tier-1 and
 * carries the partner's id. This is the partner's road to the
 * Tier-1 lane: the approved telling of their own property wins
 * its serve class near their site (tour.ts additionally
 * prefers the frozen set's exact telling for the place).
 *
 * Like the house-exception road, the boost touches the TIER
 * only, never the score: the partner's ground orders among
 * ordinary candidates exactly as it did, house demotion
 * included. And while the registry holds no active partner —
 * today it holds one dormant prospect — this function is a
 * no-op on every candidate, by construction.
 */
export function applyPartnerBoost(candidates: Candidate[], list: readonly Partner[] = PARTNERS): void {
  const partners = activePartners(list);
  if (partners.length === 0) return;
  for (const c of candidates) {
    const partner = partnerForPlaceName(c.name, partners) ?? (c.registry ? partnerForPlaceName(c.registry.name, partners) : null);
    if (!partner) continue;
    if (c.distanceM > partner.serveRadiusM) continue;
    c.tier1 = true;
    c.partnerId = partner.id;
  }
}

// ------------------------------------------------------------ profile signal

/**
 * The shelf's topic tags indexed by place. routeTags.ts is
 * keyed place_key|angle (one entry per telling); a discovery
 * candidate is a PLACE, so its topic set is the union over
 * its tellings. Built once, lazily.
 */
let placeTopicsCache: Map<string, string[]> | null = null;
function placeTopicsIndex(): Map<string, string[]> {
  if (placeTopicsCache) return placeTopicsCache;
  const sets = new Map<string, Set<string>>();
  for (const [key, entry] of Object.entries(ROUTE_TAGS)) {
    const cut = key.lastIndexOf('|');
    if (cut < 0) continue;
    const place = key.slice(0, cut);
    let set = sets.get(place);
    if (!set) {
      set = new Set();
      sets.set(place, set);
    }
    for (const t of entry.topics) set.add(t);
  }
  placeTopicsCache = new Map([...sets].map(([k, v]) => [k, [...v]]));
  return placeTopicsCache;
}

/**
 * The library writer's place-key dialect (backend.ts's
 * normalizePlaceKey rule, restated so discovery stays free of
 * the backend module): trimmed, lowercase, periods and
 * apostrophes removed, whitespace collapsed. routeTags keys
 * are written in this dialect.
 */
const writerPlaceKey = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/\s+/g, ' ');

/**
 * The story topics the shelf carries for a candidate's place,
 * judged on either name the candidate carries (the Places
 * display name or the registry's own — the two-dialect rule
 * the partner boost judges by), each read in both key
 * dialects. A place with no tagged tellings has no topics and
 * can earn no profile boost.
 */
export function candidateTopics(c: Candidate): string[] {
  const index = placeTopicsIndex();
  const out = new Set<string>();
  for (const name of [c.name, c.registry?.name]) {
    if (!name) continue;
    for (const key of [writerPlaceKey(name), name.toLowerCase().trim()]) {
      for (const t of index.get(key) ?? []) out.add(t);
    }
  }
  return [...out];
}

/**
 * Profile signal in freeform discovery (v16.2 Slice 3, Nov 16,
 * 2026): the caller's story-topic affinities — declared at
 * weight 1, inferred at their aged confidence, exactly as
 * profile.ts's matchInputs resolved them — add a small,
 * capped score boost to candidates whose shelf tellings carry
 * a matched topic. The cap (profileRank.ts) is under half the
 * smallest structural step in this score (the 20-point
 * house-importance graduation), so the boost swaps near-tied
 * candidates within their class and can never promote one
 * across a class boundary; the tier flag, the house demotion
 * and every downstream gate are untouched. With no topics —
 * no profile, an empty profile, or a paused one — the
 * function returns before touching a single score, so
 * discovery is arithmetically the pre-slice discovery.
 */
export function applyProfileBoost(
  candidates: Candidate[],
  topics: readonly ProfileTopicWeight[] = matchInputs().topics,
): void {
  if (topics.length === 0) return;
  const weights = profileWeightMap(topics);
  for (const c of candidates) {
    const boost = profileScoreBoost(candidateTopics(c), weights);
    if (boost > 0) c.score += boost;
  }
}

/**
 * On This Day in freeform discovery (Dec 5, 2026): the
 * pool-preference touch — a candidate whose place holds a
 * telling keyed to TODAY's anniversary earns a small,
 * capped score boost (DATE_FREEFORM_BOOST_MAX, sized under
 * the profile boost's discipline: under half the smallest
 * structural step, so it swaps near-ties within a class and
 * never promotes across one). This is also the opening
 * rotation's seasoning: discovery runs from the tour's
 * first cycle, so a dated place near the car stands
 * earlier in the first ranking the tour serves from —
 * subordinate to the forced first intro, which it never
 * touches. On a day with nothing keyed (most days) the
 * dated set is empty, the function returns before touching
 * a score, and discovery is arithmetically today's.
 */
export function applyDateBoost(
  candidates: Candidate[],
  today: { month: number; day: number } = monthDayOf(Date.now()),
): void {
  const dated = placeKeysWithDateOn(today.month, today.day);
  if (dated.size === 0) return;
  for (const c of candidates) {
    for (const name of [c.name, c.registry?.name]) {
      if (!name) continue;
      if (dated.has(writerPlaceKey(name)) || dated.has(name.toLowerCase().trim())) {
        c.score += DATE_FREEFORM_BOOST_MAX;
        break;
      }
    }
  }
}

// ------------------------------------------------------------ place context

export interface AreaContext {
  neighborhood: string | null;
  city: string | null;
  road: string | null;
}

export async function reverseArea(lat: number, lng: number): Promise<AreaContext> {
  const named = findNamedArea(lat, lng);
  try {
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
      { headers: { Accept: 'application/json' } },
    );
    if (!res.ok) return { neighborhood: named?.name ?? null, city: null, road: null };
    const parsed = (await res.json()) as {
      address?: Record<string, string>;
    };
    const a = parsed.address ?? {};
    return {
      neighborhood:
        named?.name ??
        a.neighbourhood ??
        a.suburb ??
        a.city_district ??
        a.quarter ??
        null,
      city: a.city ?? a.town ?? a.village ?? a.county ?? null,
      road: a.road ?? null,
    };
  } catch {
    return { neighborhood: named?.name ?? null, city: null, road: null };
  }
}

// ------------------------------------------------------------ fact pack (S7)

async function wikipediaExtract(title: string): Promise<string | null> {
  try {
    const res = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&redirects=1&format=json&origin=*&titles=${encodeURIComponent(title)}`,
    );
    if (!res.ok) return null;
    const parsed = (await res.json()) as {
      query?: { pages?: Record<string, { extract?: string }> };
    };
    const pages = parsed.query?.pages ?? {};
    const first = Object.values(pages)[0];
    const extract = first?.extract?.trim();
    return extract ? extract.slice(0, 1600) : null;
  } catch {
    return null;
  }
}

async function wikidataSummary(name: string): Promise<string | null> {
  try {
    const search = await fetch(
      `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(name)}&language=en&format=json&origin=*&limit=1`,
    );
    if (!search.ok) return null;
    const parsed = (await search.json()) as {
      search?: { description?: string }[];
    };
    return parsed.search?.[0]?.description ?? null;
  } catch {
    return null;
  }
}

export interface FactPack {
  name: string;
  lat: number;
  lng: number;
  types: string[];
  rating: number | null;
  address: string | null;
  neighborhood: string | null;
  city: string | null;
  wikipedia: string | null;
  wikidata: string | null;
  registryFacts: string[];
  nearbyNames: string[];
}

export async function buildFactPack(
  candidate: Candidate,
  area: AreaContext,
  nearby: Candidate[],
): Promise<FactPack> {
  const [wiki, wd] = await Promise.all([
    wikipediaExtract(candidate.name),
    wikidataSummary(candidate.name),
  ]);
  const registryFacts: string[] = [];
  const rec = candidate.registry ?? registryNear(candidate, 200)[0] ?? null;
  if (rec) {
    if (rec.significance) registryFacts.push(`Historic register entry: ${rec.name} — ${rec.significance}.`);
    if (rec.designatedYear) registryFacts.push(`Designated ${rec.designatedYear}.`);
    if (rec.architect) registryFacts.push(`Architect: ${rec.architect}.`);
    if (rec.address) registryFacts.push(`Address on record: ${rec.address}.`);
  }
  return {
    name: candidate.name,
    lat: candidate.lat,
    lng: candidate.lng,
    types: candidate.types,
    rating: candidate.rating,
    address: candidate.address,
    neighborhood: area.neighborhood,
    city: area.city,
    wikipedia: wiki,
    wikidata: wd,
    registryFacts,
    nearbyNames: nearby.filter(c => c.name !== candidate.name).slice(0, 5).map(c => c.name),
  };
}

/** Render a fact pack as prompt text (the honesty contract's input). */
export function factPackText(pack: FactPack): string {
  const lines: string[] = [
    `PLACE: ${pack.name}`,
    `Coordinates: ${pack.lat.toFixed(5)}, ${pack.lng.toFixed(5)}`,
  ];
  if (pack.types.length) lines.push(`Types: ${pack.types.join(', ')}`);
  if (pack.rating !== null) lines.push(`Visitor rating: ${pack.rating} / 5`);
  if (pack.address) lines.push(`Address: ${pack.address}`);
  if (pack.neighborhood) lines.push(`Neighborhood: ${pack.neighborhood}`);
  if (pack.city) lines.push(`City: ${pack.city}`);
  for (const fact of pack.registryFacts) lines.push(`Registry fact: ${fact}`);
  if (pack.wikidata) lines.push(`Wikidata description: ${pack.wikidata}`);
  if (pack.wikipedia) lines.push(`Wikipedia extract:\n${pack.wikipedia}`);
  if (pack.nearbyNames.length) lines.push(`Also nearby: ${pack.nearbyNames.join('; ')}`);
  return lines.join('\n');
}
