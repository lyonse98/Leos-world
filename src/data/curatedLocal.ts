// Curated local list (Erik approved Dec 30, 2026; queued after
// Places suggestions went live Dec 27).
//
// DOCTRINE — why this module annotates and never selects:
// Ask Miles carries no ranking, scoring, or sponsored picks,
// and Google Places ordering is untouched (Erik, Dec 2 + Dec 27,
// 2026: "leave the grading to Google Places"). A curated list
// that reordered the pool would be Miles-side grading by
// another name. So curation here is EDITORIAL ANNOTATION ONLY:
// when the Places pool's own survivor happens to be a place on
// this list, Miles may say so — "one of my local picks" plus a
// one-line editorial note — as the spoken reason. Selection,
// caps, freshness gates, and open-now verification all remain
// exactly the suggestion channel's existing machinery. A
// curated place that Places cannot verify open right now is
// never spoken, however beloved.
//
// WHAT BELONGS HERE: the class Places ordering under-surfaces —
// small venues, farmers markets, parish/community spots,
// beloved food institutions. Every entry is sourced (a URL
// verifying it operates) and dated (verifiedOn); entries older
// than the freshness horizon below stop annotating until
// re-verified — the monthly story scan re-checks this list.
// No entry may be paid, sponsored, or partner-boosted; a
// partner institution belongs in partners.ts, never here.
//
// MATCHING: by normalized name + proximity (<= 400 m), because
// Places placeIds are not stable editorial identifiers we can
// author against. Name alone is too loose (chains), proximity
// alone is too loose (neighbors); both together are a match.

export type CuratedKind = 'food' | 'drink' | 'do';

export interface CuratedLocalPick {
  /** Stable editorial id (kebab-case). */
  id: string;
  /** Name as Places is expected to report it (matching normalizes). */
  name: string;
  neighborhood: string;
  /** Corridor/destination tag for scan prioritization. */
  corridor: string;
  kind: CuratedKind;
  lat: number;
  lng: number;
  /** One evergreen editorial line — why locals love it. Spoken verbatim. */
  note: string;
  /** Source verifying the place operates. */
  sourceUrl: string;
  /** ISO date the source was checked. */
  verifiedOn: string;
  /** Recurring schedule for markets/events, when applicable. */
  schedule?: string;
}

/** Entries not re-verified within this window stop annotating. */
export const CURATED_FRESHNESS_DAYS = 180;

const MATCH_RADIUS_M = 400;

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function distanceM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

export const CURATED_LOCAL_PICKS: readonly CuratedLocalPick[] = [
  {"id": "pannikin-coffee-tea", "name": "Pannikin Coffee & Tea", "neighborhood": "Leucadia, Encinitas", "corridor": "I-5 north county", "kind": "drink", "lat": 33.0583, "lng": -117.2997, "note": "House-roasted coffee and baked goods in the old Encinitas train depot on the 101, a long-running north-county morning ritual.", "sourceUrl": "https://pannikincoffeeco.com/locations/encinitas/", "verifiedOn": "2026-12-30"},
  {"id": "belly-up-tavern", "name": "Belly Up Tavern", "neighborhood": "Solana Beach", "corridor": "I-5 north county", "kind": "do", "lat": 32.992, "lng": -117.271, "note": "Intimate Cedros Avenue live-music room where locals catch touring roots, reggae, and rock acts up close.", "sourceUrl": "https://northcountychronicle.com/articles/arts-entertainment/arts-entertainment-calendar-dec-10-30-2026/", "verifiedOn": "2026-12-30"},
  {"id": "oceanside-sunset-market", "name": "Oceanside Sunset Market", "neighborhood": "Downtown Oceanside", "corridor": "I-5 north county", "kind": "do", "lat": 33.195, "lng": -117.379, "note": "Five blocks of Pier View Way turn into a weekly food, music, and makers street fair that anchors downtown Oceanside life.", "sourceUrl": "https://www.mainstreetoceanside.com/sunset-market/MARKETPLACE/MARKETPLACE.html", "verifiedOn": "2026-12-30", "schedule": "Thursdays 5-9pm year-round"},
  {"id": "mission-san-luis-rey-parish", "name": "Mission San Luis Rey Parish", "neighborhood": "Oceanside", "corridor": "I-5 north county", "kind": "do", "lat": 33.2324, "lng": -117.3194, "note": "Active Franciscan parish at the largest California mission, with historic church, museum, cemetery, and bilingual community life.", "sourceUrl": "https://sanluisreyparish.org/latest-news-december-2-2026/", "verifiedOn": "2026-12-30"},
  {"id": "leucadia-farmers-market", "name": "Leucadia Farmers Market", "neighborhood": "Leucadia, Encinitas", "corridor": "I-5 north county", "kind": "food", "lat": 33.051, "lng": -117.265, "note": "Sunday produce and specialty-food market now at Oak Crest Middle School after its June 2026 move.", "sourceUrl": "https://lajollamom.com/farmers-markets-in-san-diego/", "verifiedOn": "2026-12-30", "schedule": "Sundays 10am-2pm year-round"},
  {"id": "el-pescador-fish-market", "name": "El Pescador Fish Market", "neighborhood": "La Jolla Village", "corridor": "La Jolla", "kind": "food", "lat": 32.8398, "lng": -117.2763, "note": "Pick fish from the case and have it grilled to order; a casual Pearl Street institution for fish sandwiches and plates.", "sourceUrl": "https://lajolla.travel/best/seafood", "verifiedOn": "2026-12-30"},
  {"id": "la-jolla-open-aire-market", "name": "La Jolla Open Aire Market", "neighborhood": "La Jolla Village", "corridor": "La Jolla", "kind": "food", "lat": 32.842, "lng": -117.272, "note": "Sunday market by La Jolla Elementary with produce, prepared food, artisans, and live music; proceeds support the school.", "sourceUrl": "https://www.sandiego.org/things-to-do/shopping/farmers-markets", "verifiedOn": "2026-12-30", "schedule": "Sundays 9am-1pm year-round"},
  {"id": "warwick-s", "name": "Warwick's", "neighborhood": "La Jolla Village", "corridor": "La Jolla", "kind": "do", "lat": 32.8453, "lng": -117.2744, "note": "Family-owned Girard Avenue bookstore with deep stationery and gift sections and a steady author-events calendar.", "sourceUrl": "https://lajolla.travel/ask/shopping-in-la-jolla-village", "verifiedOn": "2026-12-30"},
  {"id": "kono-s-cafe", "name": "Kono's Cafe", "neighborhood": "Pacific Beach", "corridor": "OB/PB", "kind": "food", "lat": 32.7964, "lng": -117.2566, "note": "Crystal Pier breakfast counter serving generous burritos and plates with a front-row Pacific view since 1991.", "sourceUrl": "https://sandiego.tips/tips/best-breakfast-san-diego-map", "verifiedOn": "2026-12-30"},
  {"id": "hodad-s", "name": "Hodad's", "neighborhood": "Ocean Beach", "corridor": "OB/PB", "kind": "food", "lat": 32.7471, "lng": -117.2512, "note": "License-plate-covered Newport Avenue burger joint, family-run since 1969, known for towering burgers and shakes.", "sourceUrl": "https://www.sandiegovacay.com/listings/hodads-ocean-beach", "verifiedOn": "2026-12-30"},
  {"id": "ocean-beach-certified-farmers-market", "name": "Ocean Beach Certified Farmers Market", "neighborhood": "Ocean Beach", "corridor": "OB/PB", "kind": "food", "lat": 32.749, "lng": -117.247, "note": "Evening Newport Avenue market mixing farm stands, hot food, and OB's freewheeling street-fair energy.", "sourceUrl": "https://www.sandiego.gov/events/calendar", "verifiedOn": "2026-12-30", "schedule": "Wednesdays 4-8pm year-round"},
  {"id": "filippi-s-pizza-grotto", "name": "Filippi's Pizza Grotto", "neighborhood": "Little Italy", "corridor": "downtown/Gaslamp", "kind": "food", "lat": 32.7237, "lng": -117.1683, "note": "Walk through the Italian market on India Street to red-sauce dining rooms that have fed families since 1950.", "sourceUrl": "https://www.sandiegovacay.com/listings/filippis-pizza-grotto-little-italy", "verifiedOn": "2026-12-30"},
  {"id": "little-italy-mercato", "name": "Little Italy Mercato", "neighborhood": "Little Italy", "corridor": "downtown/Gaslamp", "kind": "food", "lat": 32.722, "lng": -117.169, "note": "West Date Street fills with farms, bakers, seafood, and makers; Saturday is a downtown weekly ritual.", "sourceUrl": "https://www.littleitalysd.com/do/little-italy-mercato-every-saturday", "verifiedOn": "2026-12-30", "schedule": "Saturdays 8am-2pm and Wednesdays 9:30am-1:30pm year-round"},
  {"id": "the-casbah", "name": "The Casbah", "neighborhood": "Middletown", "corridor": "downtown/Gaslamp", "kind": "do", "lat": 32.7285, "lng": -117.1745, "note": "Small Kettner Boulevard club where San Diego indie, punk, and touring acts play to a close-standing room.", "sourceUrl": "https://northcountychronicle.com/articles/arts-entertainment/arts-entertainment-calendar-dec-10-30-2026/", "verifiedOn": "2026-12-30"},
  {"id": "panama-66", "name": "Panama 66", "neighborhood": "Balboa Park", "corridor": "Balboa", "kind": "food", "lat": 32.7316, "lng": -117.1499, "note": "Open-air sculpture-garden patio at the San Diego Museum of Art for burgers, salads, and local beer between museums.", "sourceUrl": "https://balboapark.org/attractions-experiences/panama-66-at-the-san-diego-museum-of-art-balboa-park/", "verifiedOn": "2026-12-30"},
  {"id": "spreckels-organ-pavilion", "name": "Spreckels Organ Pavilion", "neighborhood": "Balboa Park", "corridor": "Balboa", "kind": "do", "lat": 32.7289, "lng": -117.1505, "note": "Free outdoor organ concerts under the colonnade, a civic tradition locals build Sunday park days around.", "sourceUrl": "https://sandiego.tips/tips/spreckels-organ-free-sunday-concert-balboa-park-time-parking", "verifiedOn": "2026-12-30", "schedule": "Sundays 2-3pm year-round, free"},
  {"id": "tribute-pizza", "name": "Tribute Pizza", "neighborhood": "North Park", "corridor": "North Park", "kind": "food", "lat": 32.7473, "lng": -117.1281, "note": "Wood-fired pies in the historic North Park post office, with inventive toppings and a neighborhood dining-room feel.", "sourceUrl": "https://www.tributepizza.com/", "verifiedOn": "2026-12-30"},
  {"id": "north-park-thursday-farmers-market", "name": "North Park Thursday Farmers Market", "neighborhood": "North Park", "corridor": "North Park", "kind": "food", "lat": 32.747, "lng": -117.131, "note": "Thursday-afternoon market behind the North Park Theatre with organic produce, hot food, EBT, and Market Match.", "sourceUrl": "https://www.sandiego.gov/events/calendar", "verifiedOn": "2026-12-30", "schedule": "Thursdays 3-7:30pm year-round"},
  {"id": "las-cuatro-milpas", "name": "Las Cuatro Milpas", "neighborhood": "Barrio Logan", "corridor": "Barrio Logan", "kind": "food", "lat": 32.699, "lng": -117.142, "note": "Estudillo family institution since 1933 for rolled tacos, tamales, and handmade flour tortillas; reopened 2026 at Mercado del Barrio, 1985 National Ave.", "sourceUrl": "https://www.hellosandiego.com/articles/las-cuatro-milpas", "verifiedOn": "2026-12-30"},
  {"id": "chicano-park-museum-and-cultural-center", "name": "Chicano Park Museum and Cultural Center", "neighborhood": "Barrio Logan", "corridor": "Barrio Logan", "kind": "do", "lat": 32.7002, "lng": -117.1441, "note": "Community museum beside Chicano Park's pillar murals preserving Barrio Logan history, art, and organizing stories.", "sourceUrl": "https://chicanoparkmuseum.org/visit/", "verifiedOn": "2026-12-30", "schedule": "Museum Thursday-Sunday 10am-4pm"},
  {"id": "aqui-es-texcoco", "name": "Aqui es Texcoco", "neighborhood": "Chula Vista", "corridor": "Chula Vista/South Bay", "kind": "food", "lat": 32.6303, "lng": -117.0901, "note": "Broadway spot for Texcoco-style lamb barbacoa, consome, and quesatacos, especially as a weekend family breakfast.", "sourceUrl": "https://www.aquiestexcoco.com/", "verifiedOn": "2026-12-30"},
  {"id": "chula-vista-farmers-market", "name": "Chula Vista Farmers Market", "neighborhood": "Downtown Chula Vista", "corridor": "Chula Vista/South Bay", "kind": "food", "lat": 32.6405, "lng": -117.0845, "note": "Sunday Park Way market beside Memorial Park and Third Avenue shops, a South Bay weekly gathering.", "sourceUrl": "https://www.hellosandiego.com/articles/chula-vista-farmers-market", "verifiedOn": "2026-12-30", "schedule": "Sundays 10am-2pm year-round"},
  {"id": "mission-basilica-san-diego-de-alcala", "name": "Mission Basilica San Diego de Alcala", "neighborhood": "Mission Valley", "corridor": "I-8", "kind": "do", "lat": 32.7845, "lng": -117.1063, "note": "California's first mission and an active parish in Mission Valley, with gardens, museum, and daily Mass life.", "sourceUrl": "https://www.churchestovisit.com/united-states/mission-san-diego-de-alcala/", "verifiedOn": "2026-12-30"},
  {"id": "phil-s-bbq", "name": "Phil's BBQ", "neighborhood": "Point Loma / Midway District", "corridor": "I-8", "kind": "food", "lat": 32.752, "lng": -117.212, "note": "Sports Arena Boulevard flagship for mesquite-grilled ribs and sandwiches; lines are part of the local ritual.", "sourceUrl": "https://philsbbq.com/san-diego-point-loma-phil-s-bbq-locations", "verifiedOn": "2026-12-30"},
  {"id": "poway-farmers-market", "name": "Poway Farmers Market", "neighborhood": "Old Poway Park, Poway", "corridor": "I-15", "kind": "food", "lat": 32.964, "lng": -117.037, "note": "Saturday Midland Road market beside Old Poway Park's heritage railroad, museum, and artisan stalls.", "sourceUrl": "https://bottrellteam.com/blog/old-poway-park-from-halloween-to-christmas-how-to-plan-the-seasons-saturdays", "verifiedOn": "2026-12-30", "schedule": "Saturdays 8am-1pm year-round"},
  {"id": "peterson-s-donut-corner", "name": "Peterson's Donut Corner", "neighborhood": "Escondido", "corridor": "I-15", "kind": "food", "lat": 33.1129, "lng": -117.0792, "note": "Since 1981, oversized pillows, fritters, and cake donuts fried from the early morning for Escondido regulars.", "sourceUrl": "https://yupup.com/directory/ca/escondido/peterson-s-donut-corner", "verifiedOn": "2026-12-30"},
  {"id": "julian-pie-company", "name": "Julian Pie Company", "neighborhood": "Julian", "corridor": "East County", "kind": "food", "lat": 33.0789, "lng": -116.6031, "note": "Main Street apple-pie stop that anchors Julian day trips, with Dutch apple and berry-crumb slices and cinnamon ice cream.", "sourceUrl": "https://www.julianpie.com/", "verifiedOn": "2026-12-30"},
  {"id": "la-mesa-village-farmers-market", "name": "La Mesa Village Farmers Market", "neighborhood": "La Mesa Village", "corridor": "East County", "kind": "food", "lat": 32.7654, "lng": -117.018, "note": "Friday-evening La Mesa Boulevard market pairing farm and artisan vendors with the Village's small shops and live music.", "sourceUrl": "https://www.lamesavillageassociation.org/la-mesa-village-farmers-market", "verifiedOn": "2026-12-30", "schedule": "Fridays 3-7pm Oct-Apr, 3-7:30pm May-Sep"},
];

/**
 * The curated entry for a pool candidate, or null. Pure.
 * Stale entries (past the freshness horizon) never match.
 */
export function curatedPickFor(
  candidate: { name: string; lat: number; lng: number },
  nowMs: number,
  picks: readonly CuratedLocalPick[] = CURATED_LOCAL_PICKS,
): CuratedLocalPick | null {
  const name = normalizeName(candidate.name);
  for (const pick of picks) {
    const ageDays = (nowMs - Date.parse(pick.verifiedOn)) / 86400000;
    if (!Number.isFinite(ageDays) || ageDays > CURATED_FRESHNESS_DAYS) continue;
    const pickName = normalizeName(pick.name);
    if (name !== pickName && !name.startsWith(pickName) && !pickName.startsWith(name)) continue;
    if (distanceM(candidate.lat, candidate.lng, pick.lat, pick.lng) <= MATCH_RADIUS_M) return pick;
  }
  return null;
}
