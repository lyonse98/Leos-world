// House / architecture classification (field fix F1, Nov 12,
// 2026 — Erik's ruling from the Nov 12 route drive: "architecture
// and house stories should be very low on priority and score").
//
// The Nov 12 episode chained FOUR registry spec houses as thread
// members behind Salk Institute — individually fine tellings that
// together read as a real-estate tour. The class Erik named is
// the RESIDENCE as a story subject: registry/spec houses and
// landmark_building rows whose subject is a home. Detection is
// mechanical, from the signals a unit actually carries — its
// place name and its topic tags:
//
//   - a residence word in the place name (spec house, house,
//     cottage, residence, mansion, bungalow, villa), with the
//     compound exclusions that are NOT residences (playhouse,
//     lighthouse, courthouse, firehouse, boathouse, …) and the
//     "House of …" institutional form (House of Pacific
//     Relations is a museum complex, not a home);
//   - OR the Architecture topic tag (architecture-primary by
//     the shelf's own tagging, whatever the angle).
//
// A bare landmark_building angle does NOT classify: the
// California Building and the Hotel del Coronado are buildings
// whose subjects are institutions, not residences, and they
// keep their standing. Demotion is ORDERING ONLY, everywhere
// it applies — a house story still seats when it is the
// destination, the portal, or the only candidate; it simply
// sorts to the bottom of every competition it enters.
//
// Portal-or-nothing (Erik's ruling, Nov 14, 2026) now stands
// ABOVE this demotion at every serve decision: a house may
// take a slot only as a portal into a stronger story that
// plays immediately after it (housePortal.ts). The demotion
// remains what it always was — the ordering backstop inside
// every competition a house is still licensed to enter.
//
// Dec 13, 2026 (the Point Loma church run — five registry
// houses, 41.7% of sounded time): ordering alone failed in a
// house-saturated pool, because the bottom of the ordering
// is still what fills the queue, and churn kept re-dealing
// houses. In DRIVE mode a non-exception house now also
// stands in the register demotion class (tour.ts — the old
// house exclusion from that class is gone), a house seat
// requires the stronger pool in reach to be tried first, and
// house commits are capped per rolling window, dropped
// commits included. Tier-1 house exceptions keep their
// standing in every one of those rules. The classifier here
// is unchanged; isDemotableHouse names the class the drive
// rules govern.

const NON_RESIDENCE_COMPOUNDS = [
  'playhouse',
  'lighthouse',
  'courthouse',
  'firehouse',
  'boathouse',
  'greenhouse',
  'warehouse',
  'schoolhouse',
  'clubhouse',
  'powerhouse',
  'alehouse',
  'brewhouse',
  'roadhouse',
  'treehouse',
  'dollhouse',
  'birdhouse',
  'doghouse',
  'outhouse',
  'bathhouse',
  'smokehouse',
  'icehouse',
  'jailhouse',
  'poorhouse',
  'workhouse',
  'storehouse',
  'gatehouse',
  'watchhouse',
  'roundhouse',
  'enginehouse',
  'pumphouse',
  'henhouse',
  'dovehouse',
];

const RESIDENCE_WORDS =
  /\bspec houses?\b|\bhouses?\b|\bcottages?\b|\bresidences?\b|\bmansions?\b|\bbungalows?\b|\bvillas?\b/;
// Plural consistency (Nov 15, 2026): every word above already
// carried its plural except house/residence — so the class's
// own headline case, "A.H. Sweet Residences" (the
// National-Register house whose Tier-1 serve motivated the
// portal ruling), classified as NOT a house, and the Lillie
// and James North Houses with it. Those three registry
// records are the entire measured widening; the compound
// exclusions above run first, so playhouses/warehouses and
// their plurals stay excluded exactly as before.

/** True when a place name names a residence (see the header for the exact class). */
export function isHousePlaceName(name: string): boolean {
  const n = name.toLowerCase();
  if (/\bhouse of\b/.test(n)) return false;
  for (const c of NON_RESIDENCE_COMPOUNDS) {
    if (n.includes(c)) return false;
  }
  return RESIDENCE_WORDS.test(n);
}

/** The unit-level classifier: name signal, or the Architecture topic tag. */
export function isHouseStory(u: { placeName: string; topics: readonly string[] }): boolean {
  return isHousePlaceName(u.placeName) || u.topics.includes('Architecture');
}

/** Sort term: houses rank 1 (below everything else in their competition), all else 0. */
export function houseRank(u: { placeName: string; topics: readonly string[] }): number {
  return isHouseStory(u) ? 1 : 0;
}

/** Fetch-order variant: the index carries place KEYS (slugs), not names — same words, dashes for spaces. */
export function houseRankForPlaceKey(placeKey: string, topics: readonly string[]): number {
  return isHousePlaceName(placeKey.replace(/[-_]+/g, ' ')) || topics.includes('Architecture') ? 1 : 0;
}

/**
 * A house the drive-mode demotion rules govern: house-class
 * and NOT a Tier-1 house exception. The exception judgment
 * itself lives with its list (data/tier1HouseExceptions.ts);
 * callers pass it in, judged on either name the place carries.
 */
export function isDemotableHouse(
  u: { placeName: string; topics: readonly string[] },
  tier1HouseException: boolean,
): boolean {
  return !tier1HouseException && isHouseStory(u);
}
