// GENERATED — do not hand-edit. Built by
// scripts/route-mode/build-story-dates.mjs from the
// library's key-dates seed (70 entries) resolved against the
// custody export of record (shelf-export-2026-12-05-wave-h5-close.json):
// 16 tellings keyed over 15 distinct dates;
// 54 seed entries excluded by the §13 state gate
// (their tellings are text-state — the tours hold no telling
// to prefer, and the pre-render fence forbids minting one).
// The App joins library rows to this map at runtime — no DB
// change, no per-serve fetch: the date rides the app bundle
// exactly like the memorial set and the route tags.

/**
 * The On This Day date index (Dec 5, 2026): one HISTORICAL
 * layer — anniversaries and dated happenings from the
 * record, keyed to the exact telling each dated entry
 * names. A date in this index is a claim: every entry
 * traces 1:1 to a gated key-dates entry AND to the audio
 * telling it dates. No prose-mined dates (a date string
 * appearing incidentally in another telling's text is not
 * that telling's date), no live events, no feed. Dates
 * whose subjects fall under the D4 exclusion do not exist
 * here at all — the generator aborts rather than key one.
 * A telling absent from this map simply has no keyed date
 * — the safe direction: most days are thin, and a thin
 * date degrades silently to the standing composition.
 */
export interface StoryDate {
  /** Month of the happening, 1–12. */
  month: number;
  /** Day of the month. */
  day: number;
  /** The year it happened (the anniversary's root). */
  year: number;
  /** The seed's one-line record of the happening. */
  label: string;
}

/** place_key + '|' + angle → the telling's keyed date. */
export const STORY_DATES: Record<string, StoryDate> = {
  "seaworld san diego|landmark_origin": { month: 3, day: 21, year: 1964, label: "SeaWorld opens on the Mission Bay mudflat" },
  "petco park|landmark_people": { month: 4, day: 8, year: 2004, label: "The first game is played at Petco Park" },
  "balboa park|landmark_origin": { month: 5, day: 26, year: 1868, label: "The city's trustees set aside 1,400 acres as a public park" },
  "ocean beach|landmark_origin": { month: 5, day: 28, year: 1887, label: "Carlson and Higgins file the subdivision map that founds Ocean Beach" },
  "old town san diego state historic park|landmark_origin": { month: 5, day: 29, year: 1851, label: "The San Diego Herald — the town's first newspaper — prints its first issue on the plaza" },
  "dog beach and south mission beach|landmark_origin": { month: 5, day: 30, year: 1972, label: "Ordinance 10843 makes Dog Beach official" },
  "ocean beach cottages|landmark_origin": { month: 6, day: 2, year: 1999, label: "The cottage district's application is filed with the state" },
  "ocean beach pier|landmark_origin": { month: 7, day: 2, year: 1966, label: "The Ocean Beach Pier is dedicated" },
  "crystal pier|landmark_origin": { month: 7, day: 4, year: 1927, label: "Pickering's Pleasure Pier opens over the Pacific Beach surf" },
  "wonderland park|landmark_origin": { month: 7, day: 4, year: 1913, label: "Wonderland opens at the foot of Voltaire — a third of the city comes" },
  "ob rag|landmark_origin": { month: 9, day: 17, year: 1970, label: "The first OB People's Rag comes off the mimeograph" },
  "whaley house museum|landmark_legends": { month: 9, day: 18, year: 1852, label: "Yankee Jim is hanged on the Old Town lot where the Whaley House will rise" },
  "cabrillo national monument|landmark_origin": { month: 9, day: 28, year: 1542, label: "Cabrillo sails into the bay he names San Miguel" },
  "san diego zoo|landmark_origin": { month: 10, day: 2, year: 1916, label: "The Zoological Society of San Diego is organized" },
  "star of india|landmark_origin": { month: 11, day: 14, year: 1863, label: "The Euterpe — the future Star of India — is launched on the Isle of Man" },
  "hotel del coronado|landmark_legends": { month: 11, day: 29, year: 1892, label: "Kate Morgan is found dead on the Del's beach steps" },
};

/** The keyed date for one telling, or null when it carries none. */
export function dateFor(placeKey: string, angle: string): StoryDate | null {
  return STORY_DATES[`${placeKey}|${angle}`] ?? null;
}
