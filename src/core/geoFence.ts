// ---------------------------------------------------------------------------
// Geo-fence (Dec 2, 2026) — Erik's directive, verbatim: "all stories
// need to be tagged san diego so especially silence fillers and what
// not are not being told when i visit other cities".
//
// Every library row now carries a home region (story-tags.csv's
// `region` column → src/data/storyRegions.ts; today every row is
// 'san-diego'). This module decides, from the driver's own ground,
// whether home-region content may serve:
//
//   verdict 'inside'  → the driver is in the home region; the
//                       fence is open and serving is unchanged.
//   verdict 'outside' → the driver is confidently somewhere else;
//                       home-tagged rows do not serve in ANY lane
//                       (freeform candidates, corridor families,
//                       welcome shelf rows, the filler pools, and
//                       San Diego-flavored commentary clips). Live
//                       generation is untouched — it generates for
//                       where the driver actually is.
//   verdict 'unknown' → nothing resolved; FAIL OPEN. The fence
//                       exists to stop wrong-city content, never
//                       to manufacture silence, so an unresolved
//                       driver is served exactly as before.
//
// THE OUTSIDE TEST, in order (first hit decides):
//   1. The app's resolved city (facts.reverseArea) names a San
//      Diego community (SAN_DIEGO_CITIES) → inside. The area
//      resolution is the app's own word for where the driver is.
//   2. The position falls inside the San Diego County outline
//      (the filler-region map's polygons — resolveFillerRegion
//      non-null) → inside. Ground truth beats a stray geocoder
//      label for unincorporated ground.
//   3. A city resolved and it is NOT a San Diego community, with
//      no county-polygon claim → outside. A confident "Los
//      Angeles" (or "Temecula", or "Tijuana") is a confident
//      somewhere-else, even inside the radius fallback below.
//   4. No city resolved: the radius fallback — within
//      SAN_DIEGO_REGION_RADIUS_M of the San Diego center →
//      inside, beyond it → outside. The radius is sized to the
//      county itself (downtown to Borrego Springs ≈ 96 km), so
//      thin resolution anywhere in the county still reads
//      inside, while any real other city (Los Angeles ≈ 180 km)
//      reads outside.
//   5. No city and no position → unknown (fail open).
//
// A row is fenced only when the verdict is 'outside' AND the
// row's tag positively names the home region. An unregistered
// row (regionForStory → null: a runtime-promoted gap story
// ahead of the next regen) is never fenced — the fence bars
// what it can place, and stays open on what it cannot.
// ---------------------------------------------------------------------------

import { resolveFillerRegion } from '../data/fillerRegions';
import { HOME_REGION, regionForStory } from '../data/storyRegions';
import { calculateDistance } from '../utils/geo';

export type GeoFenceVerdict = 'inside' | 'outside' | 'unknown';

/** Downtown San Diego — the home region's anchor for the radius fallback. */
export const SAN_DIEGO_CENTER = { lat: 32.7157, lng: -117.1611 } as const;

/**
 * Radius fallback reach, sized to the county: the farthest
 * county ground from the center (Borrego Springs) is ≈96 km, so
 * 100 km keeps every in-county fix "inside" when the geocoder
 * says nothing, while Los Angeles (≈180 km) and Phoenix read
 * outside on distance alone.
 */
export const SAN_DIEGO_REGION_RADIUS_M = 100_000;

/**
 * The communities the area resolution may name for home ground:
 * San Diego County's incorporated cities, plus the county itself
 * (reverseArea falls back to the county name where no city/town
 * resolves). Matched case-insensitively against the resolved
 * city string.
 */
export const SAN_DIEGO_CITIES: ReadonlySet<string> = new Set([
  'san diego',
  'san diego county',
  'carlsbad',
  'chula vista',
  'coronado',
  'del mar',
  'el cajon',
  'encinitas',
  'escondido',
  'imperial beach',
  'la mesa',
  'lemon grove',
  'national city',
  'oceanside',
  'poway',
  'san marcos',
  'santee',
  'solana beach',
  'vista',
]);

export interface GeoFenceInput {
  lat: number | null;
  lng: number | null;
  /** The app's resolved city for the driver's ground (facts.AreaContext.city). */
  city: string | null;
}

/** The fence's verdict for one position/area reading — see the header for the test. */
export function geoFenceVerdict(input: GeoFenceInput): GeoFenceVerdict {
  const city = (input.city ?? '').trim().toLowerCase();
  if (city && SAN_DIEGO_CITIES.has(city)) return 'inside';
  const hasPosition =
    typeof input.lat === 'number' &&
    typeof input.lng === 'number' &&
    Number.isFinite(input.lat) &&
    Number.isFinite(input.lng);
  if (hasPosition && resolveFillerRegion(input.lat as number, input.lng as number) !== null) {
    return 'inside';
  }
  if (city) return 'outside';
  if (hasPosition) {
    return calculateDistance(
      input.lat as number,
      input.lng as number,
      SAN_DIEGO_CENTER.lat,
      SAN_DIEGO_CENTER.lng,
    ) <= SAN_DIEGO_REGION_RADIUS_M
      ? 'inside'
      : 'outside';
  }
  return 'unknown';
}

/**
 * True when this library row is fenced off under a verdict: the
 * driver is confidently outside (verdict 'outside') and the row
 * is positively tagged with the home region. Any other verdict,
 * and any untagged row, serves — the fail-open direction.
 */
export function rowFencedByGeoFence(
  placeKey: string,
  angle: string,
  verdict: GeoFenceVerdict,
): boolean {
  if (verdict !== 'outside') return false;
  return regionForStory(placeKey, angle) === HOME_REGION;
}
