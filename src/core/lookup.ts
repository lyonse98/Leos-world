// ---------------------------------------------------------------------------
// The lookup seat — "Ask Miles" (Dec 2, 2026).
//
// Erik's scenario, verbatim: "when im walking through a place,
// not using miles, see something cool, want to know more about
// it but use gemini or google or chatgpt or whatever. miles
// could replace it with a better tourist specific search engine
// that sits outside of driving and outside of passenger/walking.
// so you can just search without the full tour". His build
// order: "lets buikd the idea as youre recomendjng, bascially a
// third option along driving and passenger/walking" — the spec's
// recommendations adopted wholesale (lookup-seat-spec-2026-12-02
// §11: the name, photos processed-never-stored, the abroad
// naming exception, 25 lookups/day/device, condensed answers
// don't spend the telling, the tester-gate posture, the
// deflection line as drafted).
//
// Erik's two amendments on top of the spec:
//   1. ANSWER FORMS. Every lookup returns TEXT immediately, and
//      every answer carries a TEXT + LINK + AUDIO form beside
//      it: the text renders the moment it exists, a link points
//      at the place, and the audio is rendered on demand (or
//      automatically under the remembered audio preference) —
//      a quick search never waits on audio rendering. Audio is
//      never a rendering prerequisite. THE AUDIO GATE (Erik,
//      Dec 2, 2026: "ensure audio is only rendered if the box
//      is checked to hear audio, or else we are wasting
//      money"): synthesis happens ONLY under a checked box —
//      the box is unchecked by default, and a Listen tap behind
//      an unchecked box IS the user checking it (the UI flips
//      the preference, visibly, before any render). Behind an
//      unchecked box an answer is text (+ link) only and zero
//      synthesis is spent, on every form.
//   2. TOUR HANDOFF. The text return carries the start-tour
//      door; on yes, the seat ASKS the mode (walking /
//      passenger / driving) and starts a FREEFORM tour from
//      the lookup's location through the ordinary start path,
//      so the declared mode governs the tour's gates exactly
//      as a normal start's does.
//
// THE BOUNDED INTERVIEW (Dec 2, 2026 — Erik's approval:
// "Build the bounded interview") extends the confirm-first
// posture without widening it: when a pointing question
// yields two or three plausible shelf places, the seat asks
// with CANDIDATE CHIPS instead of guessing between them
// (one candidate keeps the single confirm); and when a photo
// identification fails, the seat asks ONE descriptive round
// — a fixed set of category chips — whose answer constrains
// a single second vision attempt before the honest shrug
// stands. The bounds are the design: chips spend no live
// calls, the proximity path asks at most once per lookup,
// the photo path at most twice (the category round and the
// retry it arms), a dismissed or denied candidate is never
// re-offered this session, and a clarification retry is the
// SAME lookup for the daily cap (one lookup, one cap unit).
// A question that NAMES its subject never triggers the
// interview — identity match answers directly, as before.
//
// THE SEAT FIXES + THE PROFILE/SHELF WIRING (Dec 3, 2026 —
// Erik's ruling, verbatim: "Build the 4 fixes + wire profile
// & shelf in", on the Dec 2 seat audit's fix list, under the
// final QA shape in ask-miles-qa-final-changes-2026-12-02.md:
// Google Places supplies the candidates and does the GRADING
// — its ratings, its order; Miles invents no grade, no
// composite score, no tripwire — and Miles' engine + the
// on-device profile shape SELECTION among the candidates and
// the PRESENTATION):
//   1. Suggestion-shaped asks GROUND. The near-shape regex
//      alone let the family fall through to ungrounded model
//      memory ("where should we eat", the seat's own starter
//      chip "Where do locals actually go?") — the one path
//      where invented names and grades were possible.
//      isSuggestionShapedQuestion is the wider net, and a
//      suggestion ask is never answered from memory: with a
//      fix it takes the Places-near path; with an empty pool
//      it says so plainly; with no fix it asks for one.
//   2. The seat's near call carries its OWN Places type set
//      (SEAT_NEAR_TYPES in facts.ts — food/drink included);
//      the shared STORY_TYPES fence is untouched.
//   3. Quality claims are FENCED to Places' evidence, twice:
//      the briefing (LOOKUP_RULES) binds the composition's
//      quality language to the returned ratings, and a
//      post-composition check (unsupportedQualityClaim)
//      refuses a composed answer whose numbers or superlatives
//      the evidence doesn't carry — the mechanical list,
//      true by construction, serves instead.
//   4. Google is NAMED wherever its numbers appear — the
//      facts forms, the fallback list, and the briefing the
//      spoken prose is composed under alike.
//   5/6. The wiring: the seat reads the on-device profile's
//      DECLARED tastes (matchInputs — paused reads empty) and
//      lets them steer which candidate is the pick and how
//      the answer frames it — never the grades, never the
//      shown numbers, never the order Places returned. Shelf
//      places within range join the near pool: a candidate
//      Miles holds a story about can be the pick, and the
//      answer carries its story door (the seat's own
//      more-door, its subject seated for askMore).
//
// This module is the seat's engine: a no-tour, no-mode session
// (context + follow-up thread) over injectable seams, in the
// codebase's discipline — production deps wire the real
// backend / Gemini lanes / Places / geo-fence; the harness
// drives fakes. The seat constructs no Tour, declares no mode,
// and reads no declared mode: the in-tour gates stay exactly
// as they are, and this surface has its own availability rule
// (unlocked app, no tour running — enforced by where its door
// lives: the landing).
//
// ANSWERING ORDER (spec §3, strict): the shelf first (identity
// match by name, then proximity — ≤150 m confident, 150–500 m
// confirm-first), then Places grounding, then the existing QA
// lane live in persona. The geo-fence (§6) is inherited
// wholesale from geoFence.ts: abroad, the shelf is closed to
// deictic/proximity questions, while a question that NAMES a
// San Diego place still answers from the shelf (the naming
// exception Erik adopted). Photos are processed, never stored:
// the image arrives in memory, is identified, and is gone with
// the session — nothing in this module writes it anywhere.
// ---------------------------------------------------------------------------

import {
  fetchLibraryIndex,
  fetchLibraryRow,
  placeKeyOf,
  normalizePlaceKey,
  bucketUrl,
  recordHeard,
  deviceKey,
  insertLookupQaLogRow,
  type LibraryIndexEntry,
  type LibraryRow,
} from './backend';
import { generateAnswerText, generateVisionText, synthesizeSpeech, ttsQuotaTripped } from './gemini';
import { geoFenceVerdict, type GeoFenceVerdict } from './geoFence';
import {
  candidateTopics,
  searchNearbyWithKeyWalk,
  SEAT_NEAR_TYPES,
  type Candidate,
} from './facts';
import { matchInputs, OPTION_LABELS } from './profile';
import {
  createSpendGovernor,
  LIVE_SPEND_POLICY,
  SPEND_SURFACE_LOOKUP_ANSWER,
  SPEND_SURFACE_LOOKUP_PLACES,
  SPEND_SURFACE_LOOKUP_TTS,
  SPEND_SURFACE_LOOKUP_VISION,
  type SpendLedgerStore,
} from './liveSpend';
import {
  areaLabelFor,
  buildLookupQaRecord,
  clarificationFromAnswer,
  createLookupQaLogger,
  type LookupQaAnswerSource,
  type LookupQaSessionRecord,
} from './lookupQaLog';
import { shortCutTwinIdFor } from '../data/shortCuts';
import type { SeatContextCarry, TourMode } from './routeMode';
import { taleIdForRow, type ToldTaleCarry } from './taleLockout';
import { calculateDistance, estimateSpeechDurationS } from '../utils/geo';

// ------------------------------------------------------------ constants (the spec's numbers, named once)

/** Beta soft cap (spec §8 / Open Question 7, adopted): lookups per device per local day. */
export const LOOKUP_DAILY_CAP = 25;

/** Proximity bands (spec §3): at or under this, the nearest shelf place answers directly. */
export const LOOKUP_CONFIDENT_RADIUS_M = 150;
/** At or under this (and beyond the confident band), the seat confirms before asserting. */
export const LOOKUP_CONFIRM_RADIUS_M = 500;
/** A primary telling at or under this spoken length may play as-is for an open "what's this?" (spec §3 a/b). */
export const LOOKUP_AUDIO_MAX_SEC = 90;
/** A new fix farther than this from the session's anchor ends subject inheritance (spec §3). */
export const LOOKUP_REANCHOR_M = 500;
/** The near path's reach (Dec 3, 2026): Places candidates and in-range shelf places are gathered within this radius. */
export const LOOKUP_NEAR_RADIUS_M = 1200;
/** How many shelf-only places (no Places row) may join the near pool — the library's own ground, nearest first. */
export const LOOKUP_NEAR_SHELF_MAX = 4;

/** The scope fence's deflection (spec §4, adopted as drafted). */
export const LOOKUP_DEFLECTION =
  "That one's outside my beat — I do places. Ask me about anything around you, anything you're looking at, or where the locals actually go, and I'm your man.";

/** The cap answer: plain, in character, and the tours are pointed at — never a meter. */
export const LOOKUP_CAPPED_TEXT =
  "That's today's twenty-five lookups — the lookup desk reopens tomorrow. The tours, as ever, don't close.";

/** The monthly-cap / quota degrade line for a question with no shelf to fall back on. */
export const LOOKUP_RESTING_TEXT =
  "My live answers are resting just now — ask me about a place I know from the library, or take the tour and I'll tell you everything I have.";

/** The honest shrug (spec §2): a photo Miles couldn't make out — served once the interview's round is spent. */
export const LOOKUP_SHRUG_TEXT =
  "I couldn't make that one out from the photo — tell me its name, or type what you're looking at, and I'll take it from there.";

/**
 * The near path's honest empty (Dec 3, 2026, fix 1): a
 * suggestion-shaped ask with a fix, but Places returned
 * nothing and no shelf place stands in range. The seat says
 * so — it does not compose candidates from memory, which is
 * the defect this build closes.
 */
export const LOOKUP_NO_NEARBY_TEXT =
  "Nothing on my radar right around here — no listings, and none of my library places within a short walk. Move a little and ask again, or ask me about a place by name and I'll tell you what I know.";

/**
 * A suggestion-shaped ask with no fix at all (Dec 3, 2026,
 * fix 1): "around here" has no referent, and the seat will
 * not invent one — it asks for the ground it needs.
 */
export const LOOKUP_NO_FIX_TEXT =
  "I need to know where you're standing to look around you — let the app see your location, or name the neighborhood and I'll work from that.";

/** The bounded interview's chip ceiling: at most this many candidates are ever offered at once. */
export const LOOKUP_CHIP_MAX = 3;

/**
 * The photo path's one descriptive round: the category chips
 * a failed identification offers before the shrug. The set is
 * drawn from what the shelf's places actually are — San
 * Diego's photographable stock is towers, museums, houses and
 * churches (building); the Cabrillo monument and its kin
 * (statue); the Hillcrest and neon signs (sign); Chicano
 * Park's pillars (mural); and the cliffs, lagoons and pines
 * (nature) — with an honest "something else" so the set never
 * forces a wrong constraint. `hint` is the phrase the second
 * vision attempt is briefed with; 'other' briefs none.
 */
export type LookupPhotoCategory = 'building' | 'statue' | 'sign' | 'mural' | 'nature' | 'other';
export const LOOKUP_PHOTO_CATEGORIES: readonly {
  id: LookupPhotoCategory;
  label: string;
  hint: string | null;
}[] = [
  { id: 'building', label: 'A building', hint: 'a building' },
  { id: 'statue', label: 'A statue or monument', hint: 'a statue or monument' },
  { id: 'sign', label: 'A sign', hint: 'a sign' },
  { id: 'mural', label: 'A mural', hint: 'a mural or large painted wall' },
  { id: 'nature', label: 'Something natural', hint: 'a natural feature (a tree, rock, cliff, water, or landform)' },
  { id: 'other', label: 'Something else', hint: null },
];

/** The category ask that stands between a failed identification and the shrug. */
export const LOOKUP_CLARIFY_TEXT =
  "I couldn't quite make that one out from the photo — what kind of thing is it?";

// ------------------------------------------------------------ types

export type LookupInputKind = 'photo' | 'voice' | 'text';
export type LookupPath =
  | 'shelf-audio'
  | 'shelf-condensed'
  | 'places'
  | 'live'
  | 'deflected'
  | 'capped'
  | 'confirm'
  | 'chips'
  | 'clarify'
  | 'failed';
export type GpsQuality = 'strong' | 'weak' | 'absent';

/** A transient photo: base64 payload + MIME type, in memory only (spec §7). */
export interface LookupImage {
  data: string;
  mimeType: string;
}

/** The hard facts Places grounds for one identified place (spec §3 Step 2). */
export interface LookupPlaceFacts {
  name: string;
  address: string | null;
  rating: number | null;
  userRatings: number | null;
  openNow: boolean | null;
  summary: string | null;
  mapsUrl: string | null;
  lat: number;
  lng: number;
}

/** One nearby candidate for "what's near / what's on" grounding. */
export interface LookupNearbyPlace {
  name: string;
  types: string[];
  rating: number | null;
  /** Google's review count beside the rating — part of Places' evidence, shown as Google's. */
  userRatings: number | null;
  address: string | null;
  distanceM: number;
  /**
   * Miles holds a story about this place (Dec 3, 2026, the
   * shelf wiring): the candidate — whether Places returned it
   * or the shelf itself supplied it — is one of the library's
   * own places, so it can be the pick and carry its story door.
   */
  shelfKnown?: boolean;
}

/**
 * The profile's declared tastes, as the seat reads them
 * (Dec 3, 2026, the profile wiring): the closed vocabularies
 * of profile.ts — cuisines, drinks, activities, and the
 * declared story topics. Selection and framing consume these;
 * nothing else about the profile reaches the seat, and a
 * paused profile reads as all-empty (matchInputs' rule).
 */
export interface LookupProfileInterests {
  cuisines: string[];
  drinks: string[];
  activities: string[];
  storyTopics: string[];
}

export const EMPTY_PROFILE_INTERESTS: LookupProfileInterests = {
  cuisines: [],
  drinks: [],
  activities: [],
  storyTopics: [],
};

/**
 * How an answer's audio is obtained (Amendment 1): a shelf
 * plan plays the telling's rendered audio at its bucket URL;
 * a synth plan renders the answer text through the TTS lane
 * on demand — and only under the checked audio box (Erik's
 * gate, Dec 2, 2026; see renderAudio). Neither is touched
 * while the answer is composed — the text return never waits
 * on either.
 */
export type LookupAudioPlan =
  | {
      kind: 'shelf';
      url: string;
      placeName: string;
      storyText: string;
      lat: number | null;
      lng: number | null;
    }
  | { kind: 'synth'; text: string };

/** One candidate of the bounded interview's chip ask: a plausible shelf place, offered for a tap. */
export interface LookupChipCandidate {
  placeKey: string;
  placeName: string;
}

export interface LookupAnswer {
  id: number;
  question: string;
  text: string;
  path: LookupPath;
  /** The source posture, in one quiet word (spec §3); null where no source stands behind the text. */
  sourceLabel: 'From the library' | 'Live answer' | null;
  placeName: string | null;
  /** The link of the TEXT + LINK + AUDIO form: the place on Maps, when a place stands behind the answer. */
  placeLink: string | null;
  followupIndex: number;
  shelfHit: boolean;
  audio: LookupAudioPlan | null;
  /** The start-tour door (Amendment 2 / spec §5), already judged against every showing rule. */
  showTourDoor: boolean;
  /** The "more about this place" door (spec §5), likewise judged. */
  showMoreDoor: boolean;
  /** When path is 'confirm': the place the seat is asking about. */
  confirmPlaceName: string | null;
  /** When path is 'chips': the plausible places on offer (nearest first, at most LOOKUP_CHIP_MAX). */
  chipCandidates: LookupChipCandidate[] | null;
  /** When path is 'clarify': the photo categories on offer for the descriptive round. */
  clarifyCategories: LookupPhotoCategory[] | null;
}

export interface LookupAskInput {
  kind: LookupInputKind;
  /** The question text; '' for a photo-only ask ("what is this?"). */
  text: string;
  image?: LookupImage | null;
  position: { lat: number; lng: number; accuracyM: number | null } | null;
  area: { neighborhood: string | null; city: string | null } | null;
}

/** The seat's seams. Production wires the real modules; the harness wires fakes. */
export interface LookupDeps {
  fetchLibraryIndex(): Promise<LibraryIndexEntry[]>;
  fetchLibraryRow(placeKey: string, angle: string): Promise<LibraryRow | null>;
  generateAnswer(prompt: string): Promise<string>;
  generateVision(prompt: string, image: LookupImage): Promise<string>;
  synthesize(text: string): Promise<Blob>;
  ttsQuotaTripped(): boolean;
  searchPlaceFacts(query: string): Promise<LookupPlaceFacts | null>;
  searchNearby(center: { lat: number; lng: number }, radiusM: number): Promise<LookupNearbyPlace[]>;
  /**
   * The on-device profile's declared tastes (Dec 3, 2026).
   * Optional — an unwired seat selects exactly as it did
   * before the profile existed (Places' own first candidate,
   * then shelf knowledge). Read per near ask, never stored.
   */
  profileInterests?: () => LookupProfileInterests;
  /** Charge one live call against the shared spend ledger; false = the monthly cap stands. */
  beginSpend(surface: string): boolean;
  emit(type: string, payload: Record<string, unknown>): void;
  /**
   * The QA quality log's sink (Dec 2, 2026): one record per
   * settled lookup, filed at the answer-settle point.
   * Optional — an unwired seat behaves exactly as it did
   * before the log existed. Never throws into the session:
   * the session also guards the call.
   */
  logQa?: (record: LookupQaSessionRecord) => void;
  /** The heard ledger, for a full existing-audio playback only (spec §3). */
  recordHeard(placeName: string, storyText: string | null, lat: number | null, lng: number | null): void;
  /** Raw-string store for the daily-cap ledger (liveSpend's store shape). */
  dayStore: SpendLedgerStore;
  /** Raw-string store for the remembered audio preference. */
  prefStore: SpendLedgerStore;
  now(): number;
  audioUrlFor(audioPath: string): string;
}

// ------------------------------------------------------------ pure helpers (the fixture surface)

/** GPS quality from the fix the seat was handed (spec §2's three states). */
export function gpsQualityOf(
  position: { lat: number; lng: number; accuracyM: number | null } | null,
): GpsQuality {
  if (!position) return 'absent';
  if (typeof position.accuracyM === 'number' && position.accuracyM <= 50) return 'strong';
  return 'weak';
}

const FACTS_SHAPED_RE =
  /\b(what time|when does|when is|hours?|open|closed?|address|phone|website|rating|rated|reviews?|how much|cost|price|tickets?)\b/i;
const NEAR_SHAPED_RE =
  /\b(near|nearby|around here|worth seeing|what'?s on|things to do|close by|in the area|to see|to do)\b/i;
const OPEN_TELL_RE =
  /\b(what'?s this|what is this|what is that|tell me about|what am i looking at|this place|that place)\b/i;

/** Facts-shaped: the question asks for a hard fact Places holds (hours, address, rating…). */
export function isFactsShapedQuestion(q: string): boolean {
  return FACTS_SHAPED_RE.test(q);
}

/** Near-shaped: the question asks what is around, not about one subject. */
export function isNearShapedQuestion(q: string): boolean {
  return NEAR_SHAPED_RE.test(q);
}

/**
 * The wider net (Dec 3, 2026, fix 1): SUGGESTION-shaped asks —
 * the family that asks Miles to recommend, point at, or find
 * a place to eat / drink / go, as opposed to asking ABOUT one
 * subject. The Dec 2 audit found the near regex alone let
 * this family fall through to ungrounded model memory —
 * "where should we eat", "best tacos around", and the seat's
 * own starter chip "Where do locals actually go?" among them
 * — the one path where invented names and quality grades
 * were possible. The class is the fix, not the two strings:
 * recommendation framing, locals framing, hunger, food/drink
 * seeking, and quality-word + range-word pairings all count.
 * The patterns are kept deliberately off the follow-up
 * fragments ("what about tickets?" is anaphora, not a
 * suggestion) and off subject questions ("tell me about…"
 * names its subject and identity match answers it first).
 */
const SUGGESTION_RES: readonly RegExp[] = [
  // "where should we eat", "where can I get coffee", "where do people go"
  /\bwhere (should|can|could|do|does) (we|i|one|you|people|locals?|the locals)\b/i,
  // "where do locals actually go?" — where + locals, the starter chip's own shape
  /\bwhere\b[^.?!]{0,48}\blocals?\b/i,
  // "locals love / locals go / locals eat" without the where
  /\blocals?\b[^.?!]{0,32}\b(go|eat|drink|hang|gather|get|like|love|swear)\b/i,
  // recommendation verbs, outright
  /\b(recommend|recommendations?|suggestions?|suggest)\b/i,
  // "looking for a…", "searching for…"
  /\b(looking|searching) for\b/i,
  // "somewhere to eat", "a place to drink", "anywhere to sit"
  /\b(somewhere|anywhere|someplace|any place|a place|places) to (eat|drink|grab|sit|hang|go|try|stay)\b/i,
  // "i'm hungry", "we're thirsty"
  /\b(i'?m|i am|we'?re|we are|im) (hungry|thirsty|starving|peckish)\b/i,
  // "grab some tacos", "find me a coffee", "get lunch"
  /\b(grab|get|find|fetch)\b[^.?!]{0,24}\b(tacos?|taqueria|pizza|burgers?|sushi|ramen|pho|coffee|espresso|food|lunch|dinner|breakfast|brunch|beer|drinks?|ice cream|dessert|bbq|barbecue|seafood)\b/i,
  // "best … around", "good … near me", "top … here" — a quality word reaching for a range
  /\b(best|good|great|top|decent|solid)\b[^.?!]{0,40}\b(near|around|here|nearby|in town)\b/i,
  // a food/drink noun reaching for a range or a verdict — "tacos nearby", "best tacos", "good coffee here"
  // ('open' is deliberately NOT a trailing word: "is this bar open?" points at a subject and asks its
  // fact — proximity and the facts supplement own it, exactly as before this net existed.)
  /\b(tacos?|taqueria|pizza|pizzeria|burgers?|sushi|ramen|coffee|espresso|cafe|cafes|bakery|bakeries|restaurant|restaurants|bar|bars|brewery|breweries|brunch|breakfast|lunch|dinner|ice cream|dessert|food|seafood|bbq|barbecue)\b[^.?!]{0,24}\b(near|around|here|nearby|best|good)\b/i,
  // "any tacos near here", "any good places around"
  /\bany\b[^.?!]{0,24}\b(tacos?|pizza|burgers?|sushi|ramen|coffee|food|places?|spots?|restaurants?|cafes?|bars?)\b[^.?!]{0,16}\b(near|around|here|nearby|open)\b/i,
];

/**
 * Suggestion-shaped: the question asks for a recommendation
 * or a pointer — Places' field of candidates is its ground,
 * never the model's memory. Near-shaped is the original
 * subset and stays suggestion-shaped by construction.
 */
export function isSuggestionShapedQuestion(q: string): boolean {
  if (isNearShapedQuestion(q)) return true;
  return SUGGESTION_RES.some(re => re.test(q));
}

/** Open tell: "what's this / tell me about it" — the question the existing audio may answer as-is. */
export function isOpenTellQuestion(q: string): boolean {
  const t = q.trim();
  return t === '' || OPEN_TELL_RE.test(t);
}

const PROPER_PHRASE_RE = /[A-Z][a-z]+(?:\s+(?:of|the|de|la|di)\s+|\s+)[A-Z][a-z]+/;

/**
 * True when the text carries a proper-name phrase (two
 * capitalized words, connectors allowed) — the shape of a
 * question NAMING a place, as opposed to pointing at one.
 * "Tell me about the Griffith Observatory" names; "what's
 * this?" points. (A shelf-named place is matched by identity
 * before this is ever consulted.)
 */
export function namesUnlistedPlace(text: string): boolean {
  return PROPER_PHRASE_RE.test(text);
}

/**
 * Contextual questions are the ones proximity may answer:
 * they point (this / that / it / here), ask the open tell, or
 * say nothing at all (a photo alone). A question that names
 * some other place is never proximity-matched to whatever
 * happens to be near — it goes to the live path with its own
 * words as its subject.
 */
export function isContextualQuestion(q: string): boolean {
  const t = q.trim();
  if (t === '') return true;
  if (namesUnlistedPlace(t)) return false;
  return /\b(this|that|it|here)\b/i.test(t) || isOpenTellQuestion(t);
}

const ANAPHORIC_PRONOUN_RE = /\b(it|its|they|them|their|theirs)\b/i;
const CONTINUATION_OPENER_RE = /^(and|but|so|what about|how about)\b/i;

/**
 * Anaphoric follow-ups: questions that refer BACK to a
 * standing subject instead of resolving on their own — a
 * third-person pronoun ("how old is it?", "tell me its
 * story") or a continuation fragment that opens by leaning
 * on what came before ("and is it open late?", "what about
 * tickets?"). Demonstratives are deliberately NOT anaphora
 * here: "what's this?" points at whatever stands in front of
 * the walker now, and pointing resolves by proximity, never
 * by inheritance. An empty text is a photo/deictic ask,
 * never a fragment.
 */
export function isAnaphoricFollowup(q: string): boolean {
  const t = q.trim();
  if (t === '') return false;
  return ANAPHORIC_PRONOUN_RE.test(t) || CONTINUATION_OPENER_RE.test(t);
}

/** True when a generated answer IS the fence's deflection (the answering call classifies as it answers, spec §4). */
export function isDeflectionText(text: string): boolean {
  const norm = (s: string) => s.replace(/[’‘]/g, "'").trim().toLowerCase();
  return norm(text).startsWith(norm(LOOKUP_DEFLECTION).slice(0, 40));
}

export interface ShelfPlace {
  placeKey: string;
  placeName: string;
  rows: LibraryIndexEntry[];
}

/** The index grouped by place: one shelf place per place_key, rows in index order. */
export function groupShelfPlaces(index: LibraryIndexEntry[]): Map<string, ShelfPlace> {
  const out = new Map<string, ShelfPlace>();
  for (const row of index) {
    const existing = out.get(row.place_key);
    if (existing) existing.rows.push(row);
    else out.set(row.place_key, { placeKey: row.place_key, placeName: row.place_name, rows: [row] });
  }
  return out;
}

/**
 * The place a text NAMES, if any: the longest shelf place_name
 * appearing in the text (case-insensitive), or null. Identity
 * matching is by the shelf's own display names — the dialect a
 * walker (or a vision identification) actually speaks.
 */
export function findNamedPlaceKey(index: LibraryIndexEntry[], text: string): string | null {
  const hay = ` ${text.toLowerCase().replace(/[^a-z0-9' ]+/g, ' ')} `;
  let best: { key: string; len: number } | null = null;
  const seen = new Set<string>();
  for (const row of index) {
    if (seen.has(row.place_key)) continue;
    seen.add(row.place_key);
    const name = row.place_name.toLowerCase().trim();
    if (name.length < 4) continue;
    if (hay.includes(` ${name} `) || hay.includes(` ${name},`) || hay.trim() === name) {
      if (!best || name.length > best.len) best = { key: row.place_key, len: name.length };
    }
  }
  return best?.key ?? null;
}

/** A name (from vision or a typed subject) resolved to a shelf place_key, exact-key dialects first. */
export function placeKeyForName(index: LibraryIndexEntry[], name: string): string | null {
  const byKey = new Map(index.map(r => [r.place_key, r.place_key]));
  for (const dialect of [placeKeyOf(name), normalizePlaceKey(name)]) {
    const hit = byKey.get(dialect);
    if (hit) return hit;
  }
  return findNamedPlaceKey(index, name);
}

const SHORT_CUT_SUFFIX = ' (short cut)';
const isIntroAngle = (angle: string) => angle.startsWith('neighborhood_intro');
const isFillerAngle = (angle: string) => angle === 'filler' || angle === 'filler_hosted';
const baseAngleOf = (angle: string) =>
  angle.endsWith(SHORT_CUT_SUFFIX) ? angle.slice(0, -SHORT_CUT_SUFFIX.length) : angle;

function angleRank(angle: string): number {
  if (angle === 'story') return 0;
  if (angle.startsWith('landmark')) return 1;
  if (isIntroAngle(angle)) return 4;
  if (angle.startsWith('corridor')) return 3;
  return 2;
}

/**
 * The place's primary telling for lookup purposes: a full
 * story row, never a short cut (a version, reached through
 * its base), never a filler; a neighborhood's intro is its
 * telling and stands as the fallback when nothing else is
 * held. Deterministic: rank, then angle name.
 */
export function primaryShelfRow(place: ShelfPlace): LibraryIndexEntry | null {
  const full = place.rows.filter(r => !r.angle.endsWith(SHORT_CUT_SUFFIX) && !isFillerAngle(r.angle));
  const pool = full.length > 0 ? full : place.rows;
  if (pool.length === 0) return null;
  return [...pool].sort((a, b) => angleRank(a.angle) - angleRank(b.angle) || a.angle.localeCompare(b.angle))[0];
}

/** A second telling's row (the "more" depth), or null when the used angle is the place's only base angle. */
export function nextShelfRow(place: ShelfPlace, usedAngle: string): LibraryIndexEntry | null {
  const usedBase = baseAngleOf(usedAngle);
  const others = place.rows.filter(
    r => !r.angle.endsWith(SHORT_CUT_SUFFIX) && !isFillerAngle(r.angle) && baseAngleOf(r.angle) !== usedBase,
  );
  if (others.length === 0) return null;
  return [...others].sort((a, b) => angleRank(a.angle) - angleRank(b.angle) || a.angle.localeCompare(b.angle))[0];
}

/** True when the shelf holds depth for the place beyond the used telling (the "more" door's test, spec §5). */
export function shelfHasDepth(place: ShelfPlace, usedAngle: string): boolean {
  return nextShelfRow(place, usedAngle) !== null;
}

/** The one-line facts supplement a condensed answer may carry (spec §3: sources continue, never blend silently). */
export function composeFactsLine(facts: LookupPlaceFacts): string {
  const bits: string[] = [];
  if (facts.address) bits.push(facts.address);
  if (facts.openNow === true) bits.push('open now');
  if (facts.openNow === false) bits.push('closed right now');
  if (facts.rating !== null) {
    // Fix 4 (Dec 3, 2026): the numbers are Google's and wear
    // Google's name wherever they appear.
    bits.push(
      facts.userRatings !== null
        ? `rated ${facts.rating} on Google, from ${facts.userRatings.toLocaleString('en-US')} reviews`
        : `rated ${facts.rating} on Google`,
    );
  }
  if (bits.length === 0) return '';
  return `From the listing: ${bits.join(' · ')}.`;
}

/** A Places facts answer rendered as text (spec §3 Step 2: short, plain, no pretend telling). */
export function composeFactsText(facts: LookupPlaceFacts): string {
  const sentences: string[] = [facts.name + '.'];
  if (facts.address) sentences.push(facts.address + '.');
  if (facts.rating !== null) {
    sentences.push(
      facts.userRatings !== null
        ? `Rated ${facts.rating} on Google, from ${facts.userRatings.toLocaleString('en-US')} reviews.`
        : `Rated ${facts.rating} on Google.`,
    );
  }
  if (facts.openNow === true) sentences.push('Open now.');
  if (facts.openNow === false) sentences.push('Closed right now.');
  if (facts.summary) sentences.push(facts.summary);
  return sentences.join(' ');
}

/** The place link of the audio form: the place's own Maps URI when Places gave one, else a Maps search for its name. */
export function mapsLinkFor(name: string, mapsUrl: string | null): string {
  if (mapsUrl) return mapsUrl;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name)}`;
}

/**
 * The handoff's mode mapping (Amendment 2): the seat asks
 * walking / passenger / driving; the tour's declared mode is
 * the standing two-value gate — walking and passenger are the
 * one Passenger/Walking declaration, exactly as the landing's
 * own mode box declares them.
 */
export type LookupModeChoice = 'walking' | 'passenger' | 'driving';
export function lookupChoiceToDeclaredMode(choice: LookupModeChoice): TourMode {
  return choice === 'driving' ? 'driving' : 'passenger';
}

// ------------------------------------------------------------ the daily-cap ledger + audio preference
// The liveSpend pattern at seat scale: a raw-string store, a
// validated document, fail-soft everywhere. The day is the
// device's local day; a new day simply reads as zero.

export const LOOKUP_DAY_STORE_KEY = 'leo_lookup_day_count';
export const LOOKUP_AUDIO_PREF_KEY = 'leo_lookup_audio_pref';

function localDayKey(nowMs: number): string {
  const d = new Date(nowMs);
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function localStore(key: string): SpendLedgerStore {
  return {
    read() {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    write(value: string) {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* storage unavailable — the seat degrades, never dies */
      }
    },
    clear() {
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}

export const localLookupDayStore: SpendLedgerStore = localStore(LOOKUP_DAY_STORE_KEY);
export const localLookupPrefStore: SpendLedgerStore = localStore(LOOKUP_AUDIO_PREF_KEY);

/** Lookups served today (the cap counts served asks; a capped ask serves nothing and counts nothing). */
export function lookupUsesToday(store: SpendLedgerStore, nowMs: number): number {
  try {
    const raw = store.read();
    if (!raw) return 0;
    const doc = JSON.parse(raw) as { day?: unknown; count?: unknown };
    if (doc.day !== localDayKey(nowMs)) return 0;
    return typeof doc.count === 'number' && Number.isFinite(doc.count) && doc.count > 0
      ? Math.floor(doc.count)
      : 0;
  } catch {
    return 0;
  }
}

export function recordLookupUse(store: SpendLedgerStore, nowMs: number): number {
  const next = lookupUsesToday(store, nowMs) + 1;
  try {
    store.write(JSON.stringify({ day: localDayKey(nowMs), count: next }));
  } catch {
    /* a ledger write is never a failure */
  }
  return next;
}

export type LookupAudioPreference = 'audio' | 'text';

/**
 * The remembered answer-form preference — the seat's audio
 * box. Erik's gate (Dec 2, 2026) supersedes the spec's
 * audio-on-by-default posture: the box is CHECKED only when
 * the device has stored 'audio', which happens two ways — the
 * Hear-answers toggle, or a Listen tap (the tap IS the user
 * checking the box; lookupUi flips it before rendering).
 * Default is 'text' (unchecked): a fresh device renders no
 * audio until its owner asks for sound, and a stored 'text'
 * (the toggle's quiet) stands until the box is checked again.
 */
export function lookupAudioPreference(store: SpendLedgerStore): LookupAudioPreference {
  try {
    return store.read() === 'audio' ? 'audio' : 'text';
  } catch {
    return 'text';
  }
}

export function setLookupAudioPreference(store: SpendLedgerStore, pref: LookupAudioPreference): void {
  try {
    store.write(pref);
  } catch {
    /* ignore */
  }
}

// ------------------------------------------------------------ prompts

const VISION_IDENTIFY_PROMPT =
  'Identify the place or thing in this photo for a tourist standing in front of it. ' +
  'Reply with ONLY a JSON object: {"name": "<the place\'s name, or null>", "what": "<five to ten words: what it is>", "confidence": "high" or "low"}. ' +
  'Use "low" unless you are sure which specific place this is. No other text.';

interface VisionIdentification {
  name: string | null;
  what: string | null;
  confidence: 'high' | 'low';
}

/** Parse a vision identification defensively: anything unparseable is "not identified" (spec §2 failure honesty). */
export function parseVisionIdentification(raw: string): VisionIdentification | null {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const doc = JSON.parse(raw.slice(start, end + 1)) as {
      name?: unknown;
      what?: unknown;
      confidence?: unknown;
    };
    return {
      name: typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : null,
      what: typeof doc.what === 'string' && doc.what.trim() ? doc.what.trim() : null,
      confidence: doc.confidence === 'high' ? 'high' : 'low',
    };
  } catch {
    return null;
  }
}

/**
 * The interview's second vision attempt, briefed with the
 * walker's category tap and where they stand (the first
 * attempt gets neither — it is the unaided look). The reply
 * shape is the first attempt's, and the surety bar is the
 * same: a constrained guess is still a guess.
 */
export function visionRetryPrompt(category: LookupPhotoCategory, areaLine: string): string {
  const entry = LOOKUP_PHOTO_CATEGORIES.find(c => c.id === category);
  const lines = [VISION_IDENTIFY_PROMPT];
  if (entry?.hint) lines.push(`The walker, looking at it, says it is ${entry.hint}.`);
  lines.push(areaLine);
  lines.push('Weigh the category and the place together; keep "low" unless you are sure which specific place it is.');
  return lines.join(' ');
}

/** The chip ask's text: the candidates named in the open, nearest first — the text form carries the whole question. */
export function chipsQuestionText(names: string[]): string {
  const list =
    names.length === 2
      ? `${names[0]} or ${names[1]}`
      : `${names.slice(0, -1).join(', ')}, or ${names[names.length - 1]}`;
  return `A few of my places stand near here — which one are you looking at: ${list}?`;
}

function areaLineOf(area: { neighborhood: string | null; city: string | null } | null): string {
  if (area?.neighborhood) {
    return `The walker is in ${area.neighborhood}${area.city ? `, ${area.city}` : ''}.`;
  }
  if (area?.city) return `The walker is in ${area.city}.`;
  return 'The walker is out walking; their exact neighborhood is unresolved.';
}

const LOOKUP_RULES = `LOOKUP RULES (this surface only — they sit on top of your standing instructions):
- You are answering a person standing somewhere, phone in hand — not telling a tour story. Target about 110 to 160 words of spoken prose, no lists.
- Facts come only from the sources given below when sources are given; your own memory may frame and connect but may not originate a date, a name, a number, or a quote. When no sources are given and you are not sure of a fact, say you don't know it and offer the nearest true thing you do know.
- Ratings and review counts are GOOGLE's grading and Google's only: state them exactly as given, never invent or round one, and name Google when you state one ("rated 4.6 on Google"). Miles invents no grade of his own — no score, no ranking beyond the order the listing itself returned.
- Quality praise must ride that evidence: call a place the best, top-rated, a favorite, or the pick of the bunch only when it is the highest-rated place in the given list. A place may be recommended for a NON-quality reason — nearest, open now, it fits the walker's tastes, Miles holds its story — and then the reason is what you say, never a grade the evidence doesn't carry.
- Scope: places and being somewhere — what a thing is, its story, what's near, where locals go, what's on. If the question is not about a place or being somewhere, reply with EXACTLY this line and nothing else: "${LOOKUP_DEFLECTION}"`;

function livePrompt(args: {
  question: string;
  areaLine: string;
  subjectName: string | null;
  facts: LookupPlaceFacts | null;
  nearby: LookupNearbyPlace[];
  /** The door carry's told-tale briefing (Dec 3, 2026); empty for every non-door session. */
  toldTalesLine?: string;
  /** The profile briefing (Dec 3, 2026): the walker's declared tastes, framing only; empty with no profile. */
  profileLine?: string;
  /** The pick briefing (Dec 3, 2026): the seat's chosen candidate and its non-quality reason; empty off the near path. */
  pickLine?: string;
}): string {
  const lines: string[] = [`LOOKUP QUESTION FROM A WALKER: ${args.question}`, '', args.areaLine];
  if (args.subjectName) lines.push(`The question is about: ${args.subjectName}.`);
  if (args.toldTalesLine) lines.push(args.toldTalesLine);
  if (args.profileLine) lines.push(args.profileLine);
  if (args.facts) {
    const f = args.facts;
    lines.push(
      `PLACE FACTS (from the listing — a source you may use): ${f.name}${f.address ? `, ${f.address}` : ''}` +
        `${f.rating !== null ? `, rated ${f.rating} on Google` : ''}` +
        `${f.openNow === true ? ', open now' : f.openNow === false ? ', closed right now' : ''}` +
        `${f.summary ? `. ${f.summary}` : ''}`,
    );
  }
  if (args.nearby.length > 0) {
    lines.push('NEARBY PLACES (a source you may use — the listing’s own order, Google’s ratings):');
    for (const p of args.nearby.slice(0, 6)) {
      lines.push(
        `- ${p.name}${p.types.length ? ` (${p.types[0].replace(/_/g, ' ')})` : ''}` +
          `${p.rating !== null
            ? `, rated ${p.rating} on Google${p.userRatings != null ? ` from ${p.userRatings.toLocaleString('en-US')} reviews` : ''}`
            : ''}, ${Math.round(p.distanceM)} m away` +
          `${p.shelfKnown ? ' — Miles holds a story about this place' : ''}`,
      );
    }
  }
  if (args.pickLine) lines.push(args.pickLine);
  lines.push('', LOOKUP_RULES);
  return lines.join('\n');
}

function condensedPrompt(args: {
  question: string;
  areaLine: string;
  row: LibraryRow;
  /** The salvage's acknowledgment instruction (Dec 3, 2026); set only when the tour already told this row's tale and the shelf holds no untold alternate. */
  toldTaleNote?: string;
}): string {
  const q = args.question.trim() === '' ? "What's this? Tell me about this place." : args.question;
  const lines = [
    `LOOKUP QUESTION FROM A WALKER: ${q}`,
    '',
    args.areaLine,
    `Below is Miles's researched library story of ${args.row.place_name} — it is your ONLY factual source for this answer. Compose a lookup-length answer: about 110 to 160 words of spoken prose, no lists, that answers the walker's question from the story. Compress and reorder freely; add no fact, date, name, number, or quote the story does not contain. If the story does not cover the question, say plainly in one sentence that the library doesn't say, and stop.`,
  ];
  if (args.toldTaleNote) lines.push('', args.toldTaleNote);
  lines.push('', 'LIBRARY STORY:', args.row.story_text);
  return lines.join('\n');
}

/**
 * The salvage's acknowledgment instruction (Dec 3, 2026): the
 * condensed answer's row carries a tale the tour already told
 * and the shelf holds no untold telling of the place — the
 * answer acknowledges the overlap briefly instead of
 * re-telling, and answers only what the question asks beyond
 * the telling.
 */
const TOLD_TALE_ACK_NOTE =
  'THE TOUR ALREADY TOLD THIS STORY: the tour this walker just came from already told the story below, in full, minutes ago. Do NOT retell it. Open by briefly acknowledging that they just heard this story on the tour, then answer only what the question asks beyond the telling — a detail or facet the story supports. If the question asks for the telling itself (an open "tell me about this place"), acknowledge the overlap, give a one-sentence essence of the story, and stop.';

// ------------------------------------------------------------ the near pool: selection + the claim fence (Dec 3, 2026)

/**
 * One row of the near pool: a Places candidate in Google's
 * order, or one of the library's own places in range. The
 * two kinds are never merged into one ranking — Places' rows
 * keep Places' order and Places' numbers exactly; shelf rows
 * carry no rating at all (Miles does not grade), only the
 * knowledge that a story stands behind the name.
 */
export interface NearCandidate extends LookupNearbyPlace {
  /** The shelf place this candidate is, when Miles holds its story. */
  shelfPlace: ShelfPlace | null;
  /** True when the shelf itself supplied the row (Places returned no row for it). */
  fromShelf: boolean;
}

const QUALITY_PRAISE_RE =
  /\b(best|top[-\s]rated|highest[-\s]rated|finest|greatest|number one|pick of the bunch|most popular|most loved|beloved|favorites?|favourites?)\b|#\s?1\b/i;

/**
 * Fix 3's enforcement half (the briefing in LOOKUP_RULES is
 * the other): a composed near answer's quality language is
 * checked against Places' returned evidence, and anything
 * the evidence doesn't carry is a violation — the caller
 * serves the mechanical list instead. Two rules, both
 * mechanical:
 *   (1) every stated rating ("rated 4.6", "4.6 stars",
 *       "4.6/5") must be one of the returned ratings — an
 *       invented or rounded number is Miles grading, which
 *       Erik's rule forbids;
 *   (2) a sentence carrying quality praise (best, top-rated,
 *       favorite, beloved…) that NAMES a candidate may name
 *       only a top-rated one — praising the 3.9 as the
 *       favorite while the 4.8 stands in the same list is
 *       exactly the contradiction the audit flagged.
 * Non-quality praise (nearest, open now, fits your tastes,
 * Miles knows its story) is selection, not grading, and is
 * not this function's business. Returns the violation, or
 * null when the text rides the evidence.
 */
export function unsupportedQualityClaim(
  text: string,
  evidence: readonly { name: string; rating: number | null }[],
): string | null {
  const ratings = evidence.map(e => e.rating).filter((r): r is number => r !== null);
  const stated: number[] = [];
  for (const m of text.matchAll(/\brated\s+(\d+(?:\.\d+)?)/gi)) stated.push(Number.parseFloat(m[1]));
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(?:\/\s*5\b|stars?\b)/gi)) {
    stated.push(Number.parseFloat(m[1]));
  }
  for (const n of stated) {
    if (!ratings.some(r => Math.abs(r - n) <= 0.05)) {
      return `stated rating ${n} is not among the returned ratings`;
    }
  }
  if (ratings.length > 0) {
    const top = Math.max(...ratings);
    for (const sentence of text.split(/[.!?]+\s+/)) {
      if (!QUALITY_PRAISE_RE.test(sentence)) continue;
      const low = sentence.toLowerCase();
      for (const e of evidence) {
        if (e.rating === null || e.rating >= top - 1e-9) continue;
        if (low.includes(e.name.toLowerCase())) {
          return `quality praise names ${e.name} (rated ${e.rating}) over the list's top rating ${top}`;
        }
      }
    }
  }
  return null;
}

interface InterestMatch {
  types: readonly string[];
  words: readonly string[];
}

/** Declared cuisine → the Places types and name-words that answer to it. Matching is selection, never grading. */
const CUISINE_INTEREST_MATCH: Record<string, InterestMatch> = {
  'tacos-mexican': { types: ['mexican_restaurant'], words: ['taco', 'taqueria', 'mexican', 'burrito'] },
  seafood: { types: ['seafood_restaurant'], words: ['seafood', 'fish', 'oyster', 'crab', 'lobster'] },
  bbq: { types: ['barbecue_restaurant'], words: ['bbq', 'barbecue', 'smokehouse', 'smoked'] },
  italian: { types: ['italian_restaurant', 'pizza_restaurant'], words: ['italian', 'pasta', 'pizza', 'trattoria'] },
  asian: {
    types: ['japanese_restaurant', 'sushi_restaurant', 'ramen_restaurant', 'chinese_restaurant', 'thai_restaurant', 'korean_restaurant', 'vietnamese_restaurant'],
    words: ['sushi', 'ramen', 'pho', 'thai', 'asian', 'noodle'],
  },
  'coffee-bakery': { types: ['cafe', 'coffee_shop', 'bakery'], words: ['coffee', 'cafe', 'bakery', 'espresso', 'roasters'] },
};

/** Declared drinks → matches. 'no-alcohol' maps to null on purpose: an abstention steers toward nothing. */
const DRINK_INTEREST_MATCH: Record<string, InterestMatch | null> = {
  coffee: { types: ['cafe', 'coffee_shop'], words: ['coffee', 'espresso', 'cafe'] },
  beer: { types: ['bar', 'pub'], words: ['brewing', 'brewery', 'taproom', 'beer'] },
  wine: { types: ['wine_bar', 'bar'], words: ['wine', 'vineyard'] },
  cocktails: { types: ['bar'], words: ['cocktail', 'distillery', 'speakeasy'] },
  'no-alcohol': null,
};

/** Declared activities → matches, for the see-and-do side of the near pool. */
const ACTIVITY_INTEREST_MATCH: Record<string, InterestMatch> = {
  'live-music': { types: ['night_club', 'performing_arts_theater', 'bar'], words: ['music', 'concert', 'jazz'] },
  'history-museums': { types: ['museum', 'tourist_attraction', 'library'], words: ['museum', 'historic', 'history'] },
  'outdoors-views': { types: ['park', 'tourist_attraction', 'marina', 'lighthouse'], words: ['park', 'garden', 'beach', 'view'] },
  sports: { types: ['stadium'], words: ['stadium', 'ballpark', 'sports'] },
  markets: { types: [], words: ['market', 'farmers'] },
  nightlife: { types: ['night_club', 'bar'], words: ['nightclub', 'club'] },
  'weird-local-lore': { types: [], words: [] },
};

/**
 * Every type any interest matcher keys on, plus the generic
 * food types. A name-WORD match ("thai", "taco", "museum")
 * only counts for a candidate Places itself categorized
 * somewhere in this universe — an uncategorized candidate's
 * name is not evidence of its category: the Wat Thai Buddhist
 * Temple is not a Thai restaurant, however its name reads.
 * Type matches need no such guard; the type IS the category.
 */
const MATCHABLE_TYPES: ReadonlySet<string> = new Set([
  ...Object.values(CUISINE_INTEREST_MATCH).flatMap(m => [...m.types]),
  ...Object.values(DRINK_INTEREST_MATCH).flatMap(m => (m ? [...m.types] : [])),
  ...Object.values(ACTIVITY_INTEREST_MATCH).flatMap(m => [...m.types]),
  'restaurant',
  'food',
]);

function candidateMatchesInterest(c: LookupNearbyPlace, m: InterestMatch): boolean {
  if (m.types.some(t => c.types.includes(t))) return true;
  if (!c.types.some(t => MATCHABLE_TYPES.has(t))) return false;
  const name = c.name.toLowerCase();
  return m.words.some(w => name.includes(w));
}

/**
 * The declared interest a candidate answers to, if any —
 * cuisines, then drinks, then activities, then (for a
 * shelf-known candidate) the declared story topics against
 * the shelf's own topic tags for the place. Returns the
 * interest id ('story-topic' for the topic road), or null.
 */
export function interestMatchedBy(
  candidate: LookupNearbyPlace,
  interests: LookupProfileInterests,
): string | null {
  for (const id of interests.cuisines) {
    const m = CUISINE_INTEREST_MATCH[id];
    if (m && candidateMatchesInterest(candidate, m)) return id;
  }
  for (const id of interests.drinks) {
    const m = DRINK_INTEREST_MATCH[id];
    if (m && candidateMatchesInterest(candidate, m)) return id;
  }
  for (const id of interests.activities) {
    const m = ACTIVITY_INTEREST_MATCH[id];
    if (m && candidateMatchesInterest(candidate, m)) return id;
  }
  if (candidate.shelfKnown && interests.storyTopics.length > 0) {
    // The shelf's topic tags for the place, read by name the
    // way facts.ts's discovery reads them (its two-dialect
    // rule); the minimal candidate carries the name alone.
    const topics = candidateTopics({ name: candidate.name, registry: null } as unknown as Candidate);
    if (topics.some(t => interests.storyTopics.includes(t))) return 'story-topic';
  }
  return null;
}

export interface NearPick {
  candidate: NearCandidate;
  /** Why this one leads: a declared taste, Miles' shelf knowledge, or Places' own first result. Never a grade. */
  reason: 'profile' | 'shelf' | 'places-first';
  interest: string | null;
}

/**
 * The food/drink signal in a question's own words — the
 * union of every cuisine/drink matcher's types and words.
 * A shelf pick must answer the question that was asked:
 * Erik's field pair is the standing proof (the temple was
 * the session's subject; "taco places around here" is not
 * about the temple, and leading the tacos answer with the
 * temple because Miles holds its story would glue the two
 * together again). So on a food/drink ask, shelf knowledge
 * only picks a candidate that itself reads as food/drink;
 * on a general ask (worth seeing, things to do, locals),
 * any shelf place in range is pertinent by construction.
 */
const FOOD_SIGNAL_RE =
  /\b(tacos?|taqueria|pizza|burgers?|sushi|ramen|pho|coffee|espresso|cafe|bakery|restaurant|bar|beer|wine|cocktails?|food|eat|eats|eating|hungry|breakfast|brunch|lunch|dinner|dessert|ice cream|bbq|barbecue|seafood|drinks?|thirsty)\b/i;
const FOOD_INTEREST_MATCH: InterestMatch = {
  types: [
    ...new Set([
      ...Object.values(CUISINE_INTEREST_MATCH).flatMap(m => [...m.types]),
      ...Object.values(DRINK_INTEREST_MATCH).flatMap(m => (m ? [...m.types] : [])),
      // The generic food types: a candidate Places files as a
      // restaurant, full stop, answers a food ask.
      'restaurant',
      'food',
    ]),
  ],
  words: [
    ...new Set([
      ...Object.values(CUISINE_INTEREST_MATCH).flatMap(m => [...m.words]),
      ...Object.values(DRINK_INTEREST_MATCH).flatMap(m => (m ? [...m.words] : [])),
    ]),
  ],
};

/**
 * The pick (Dec 3, 2026): which candidate the answer leads
 * with, chosen by rule order — never by a computed score.
 * The pool is walked in its presented order (Places' order
 * for Places' rows): the first candidate a declared taste
 * answers to wins; failing that, the first place Miles holds
 * a story about THAT ANSWERS THE ASK (the food-signal rule
 * above); failing that, Places' own first candidate. The
 * grades never move: every candidate keeps its returned
 * rating and its returned order, in the prompt and in the
 * answer alike — the pick changes who is NAMED first, and
 * the reason given is always a non-quality one.
 */
export function chooseNearPick(
  pool: readonly NearCandidate[],
  interests: LookupProfileInterests,
  question = '',
): NearPick | null {
  if (pool.length === 0) return null;
  for (const c of pool) {
    const interest = interestMatchedBy(c, interests);
    if (interest) return { candidate: c, reason: 'profile', interest };
  }
  const foodAsk = FOOD_SIGNAL_RE.test(question);
  const shelf = pool.find(
    c => c.shelfKnown && (!foodAsk || candidateMatchesInterest(c, FOOD_INTEREST_MATCH)),
  );
  if (shelf) return { candidate: shelf, reason: 'shelf', interest: null };
  return { candidate: pool[0], reason: 'places-first', interest: null };
}

/** The profile briefing: declared tastes as framing — what they are into, in the profile's own plain labels. */
function profileBriefLine(interests: LookupProfileInterests): string {
  const label = (id: string) => OPTION_LABELS[id] ?? id;
  const bits: string[] = [];
  if (interests.cuisines.length) bits.push(`into ${interests.cuisines.map(label).join(', ')}`);
  if (interests.drinks.length) bits.push(`drinks: ${interests.drinks.map(label).join(', ')}`);
  if (interests.activities.length) bits.push(`into ${interests.activities.map(label).join(', ')}`);
  if (interests.storyTopics.length) bits.push(`story topics they favor: ${interests.storyTopics.join(', ')}`);
  if (bits.length === 0) return '';
  return `THE WALKER'S DECLARED TASTES (their on-device profile — use them to choose and to frame, never as facts and never as grades): ${bits.join('; ')}.`;
}

/** The pick briefing: the seat's chosen candidate and its non-quality reason, in the open. */
function pickBriefLine(pick: NearPick): string {
  const reason =
    pick.reason === 'profile'
      ? pick.interest === 'story-topic'
        ? 'its story matches the topics they favor'
        : `it fits what they're into (${OPTION_LABELS[pick.interest ?? ''] ?? pick.interest})`
      : pick.reason === 'shelf'
        ? 'Miles holds its story'
        : 'it is the listing’s own first result here';
  return `LEAD WITH THIS PICK: ${pick.candidate.name} — ${reason}. Open the answer with it; the other places may follow as alternatives, in the listing’s order.`;
}

/**
 * The presented set the composition is briefed with: Places'
 * rows in Google's order (the standing six), then the
 * shelf's own rows by distance — and the pick always stands
 * in it, appended if the slices left it out, so the answer
 * never leads with a place its briefing never showed.
 */
function presentNearPool(pool: readonly NearCandidate[], pick: NearPick | null): NearCandidate[] {
  const presented = [
    ...pool.filter(c => !c.fromShelf).slice(0, 6),
    ...pool.filter(c => c.fromShelf).slice(0, 3),
  ];
  if (pick && !presented.includes(pick.candidate)) presented.push(pick.candidate);
  return presented;
}

// ------------------------------------------------------------ the session

/**
 * What the QA log needs about the ask being settled, captured
 * when the ask begins (the answer itself doesn't carry its
 * input kind, its area, or its fence verdict). The session
 * refreshes this per public entry point — ask, askMore, and
 * the confirmation's second half each begin their own settle.
 */
interface LookupSettleCtx {
  inputKind: LookupInputKind;
  areaLabel: string | null;
  fenceVerdict: GeoFenceVerdict;
  /** Set where the path alone misnames the outcome (the vision shrug files path 'failed'). */
  sourceOverride: LookupQaAnswerSource | null;
  /** Set in answerFromShelf when a Places facts line supplements the answer. */
  factsSupplementUsed: boolean;
}

interface PendingConfirm {
  placeKey: string;
  placeName: string;
  input: LookupAskInput;
  followupIndex: number;
  startedAt: number;
}

interface PendingChips {
  candidates: ShelfPlace[];
  /** How many shelf places were plausible in all (the truncation's denominator). */
  plausible: number;
  input: LookupAskInput;
  followupIndex: number;
  startedAt: number;
}

interface PendingPhotoClarify {
  input: LookupAskInput;
  followupIndex: number;
  startedAt: number;
}

interface SubjectResolution {
  place: ShelfPlace | null;
  /** The subject was NAMED (by the question or a photo) — the abroad naming exception's key. */
  identity: boolean;
  /** A vision identification failed honestly; the ask gets the couldn't-make-it-out answer. */
  visionFailed: boolean;
  /**
   * A vision attempt RAN and came back without a confident
   * name (low confidence, no name, unparseable): the bounded
   * interview's descriptive round is offered before the
   * shrug. Distinct from visionFailed, which is reserved for
   * an attempt that never ran (spend denied) or threw — a
   * lane that is down gets the shrug at once, not a question
   * it cannot follow up.
   */
  visionUnidentified?: boolean;
  /** Two or more plausible proximity candidates: the ask returns the chip question, not an answer. */
  chipPlaces?: ShelfPlace[];
  /** How many shelf places were plausible in all (the chip offer's truncation denominator). */
  chipPlausible?: number;
  /** A place named (by vision) that is NOT on the shelf: the live path's subject. */
  namedPlaceName?: string;
  /** A proximity candidate in the confirm-first band: the ask returns the confirmation, not an answer. */
  confirmPlace?: ShelfPlace;
}

/** The session's internal answer: the public answer plus the door-judging fields. */
type LookupAnswerDraft = LookupAnswer & {
  usedAngle?: string;
  place?: ShelfPlace | null;
  /**
   * The near path's story door (Dec 3, 2026): the pick is a
   * place Miles holds a story about — produceAnswer seats it
   * as the session's subject and applyDoors hangs the
   * more-door on the answer, so the door opens the story
   * through the seat's own askMore.
   */
  storyDoorPlace?: ShelfPlace | null;
};

/**
 * One lookup session (spec §3): a lookup context + a thread of
 * questions, ephemeral by construction. The identified place
 * is the session's subject, but inheritance is earned, not
 * default (the Dec 2, 2026 fix): a question that resolves
 * independently — a photo, a name, its own proximity read, a
 * suggestion-shaped ask on the Places-near path — takes its
 * own subject and replaces the carried one; only a genuinely
 * anaphoric follow-up (a pronoun or fragment with no
 * resolution of its own) inherits, and never across a
 * material move from the session's anchor.
 */
export class LookupSession {
  private deps: LookupDeps;
  private indexPromise: Promise<LibraryIndexEntry[]> | null = null;
  private indexCache: LibraryIndexEntry[] = [];
  private placesCache: Map<string, ShelfPlace> | null = null;
  private subject: ShelfPlace | null = null;
  private anchor: { lat: number; lng: number } | null = null;
  /**
   * The seat door's carry (Dec 3, 2026): set only by
   * seedFromTour, only for a session opened from inside a
   * tour, and dead when the session closes. The told tales
   * are the salvage from the retired in-tour Q&A engine —
   * briefing for this session's answers, never a lockout:
   * the session's own resolution and inheritance rules above
   * govern as they always have.
   */
  private tourToldTales: ToldTaleCarry[] = [];
  private tourToldTaleIds = new Set<string>();
  private lastInput: LookupAskInput | null = null;
  /** Places the walker has denied or dismissed this session: never proximity-offered again. */
  private rejectedProximityKeys = new Set<string>();
  private pendingConfirm: PendingConfirm | null = null;
  private pendingChips: PendingChips | null = null;
  private pendingPhotoClarify: PendingPhotoClarify | null = null;
  private settleCtx: LookupSettleCtx | null = null;
  private qaPendingClarify: { kind: string; offered: string[] } | null = null;
  private qaClarifyRounds = 0;
  private askCount = 0;
  private answerSeq = 0;
  private tourDoorShown = false;
  private tourDoorDismissed = false;
  private moreDoorShown = false;

  constructor(deps: LookupDeps) {
    this.deps = deps;
  }

  /** Pre-load the shelf index (the seat warms it on open; ask() loads it lazily regardless). */
  warm(): void {
    void this.loadIndex();
  }

  /**
   * Seed this session from a tour (Dec 3, 2026): the seat
   * door's context carry, applied once, when the seat opens
   * from inside a tour. The anchor place becomes the
   * session's initial subject — a starting HYPOTHESIS under
   * the standing inheritance rules (resolveSubject snapshots
   * and clears the subject on every ask; a question that
   * resolves independently replaces it, exactly as a subject
   * earned by an answer is replaced). The anchor point is the
   * place's own coordinates, so the material-move rule judges
   * the walker's distance from the place the tour just told
   * about. The told-tale list is held for the session's
   * briefings (the salvage). Returns the seeded place's name,
   * or null when the carry named no shelf place.
   */
  async seedFromTour(carry: SeatContextCarry): Promise<string | null> {
    this.tourToldTales = carry.toldTales ?? [];
    this.tourToldTaleIds = new Set(this.tourToldTales.map(t => t.taleId));
    const places = await this.loadPlaces();
    let place: ShelfPlace | null = null;
    if (carry.placeKey && places.get(carry.placeKey)) {
      place = places.get(carry.placeKey) as ShelfPlace;
    } else if (carry.placeName) {
      const key = placeKeyForName(this.indexCache, carry.placeName);
      if (key && places.get(key)) place = places.get(key) as ShelfPlace;
    }
    if (place) {
      this.subject = place;
      const primary = primaryShelfRow(place);
      if (primary) this.anchor = { lat: primary.lat, lng: primary.lng };
    }
    this.deps.emit('lookup_seeded_from_tour', {
      place_key: place?.placeKey ?? null,
      told_tales: this.tourToldTales.length,
    });
    return place?.placeName ?? null;
  }

  /**
   * The told-tale briefing for live answers, in the in-tour
   * engine's own form (labels carry their signature terms):
   * the same sentence the Tour briefs its live generation
   * with. Empty unless this session was seeded from a tour
   * that had told tales — a non-door session's prompts are
   * byte-identical to before the door existed.
   */
  private tourToldTalesLine(): string {
    if (this.tourToldTales.length === 0) return '';
    const list = this.tourToldTales.slice(0, 12).map(t => t.label).join('; ');
    return `Tales already told this tour — do not retell any of these, under any place's name or framing: ${list}. If the place you are telling is known for one of these tales, tell a DIFFERENT story about the place instead.`;
  }

  private loadIndex(): Promise<LibraryIndexEntry[]> {
    if (!this.indexPromise) {
      this.indexPromise = this.deps.fetchLibraryIndex().catch(() => []);
    }
    return this.indexPromise;
  }

  private async loadPlaces(): Promise<Map<string, ShelfPlace>> {
    if (!this.placesCache) {
      this.indexCache = await this.loadIndex();
      this.placesCache = groupShelfPlaces(this.indexCache);
    }
    return this.placesCache;
  }

  /** Ask one question. The text return is the whole contract — audio is rendered separately, on demand. */
  async ask(input: LookupAskInput): Promise<LookupAnswer> {
    const startedAt = this.deps.now();
    const followupIndex = this.askCount;
    this.askCount += 1;
    this.lastInput = input;
    const verdict = geoFenceVerdict({
      lat: input.position?.lat ?? null,
      lng: input.position?.lng ?? null,
      city: input.area?.city ?? null,
    });
    const gps = gpsQualityOf(input.position);
    this.beginSettleCtx(input, verdict);

    // The daily cap is judged before any spend (spec §8): a
    // capped ask serves the cap line and counts nothing.
    if (lookupUsesToday(this.deps.dayStore, startedAt) >= LOOKUP_DAILY_CAP) {
      this.deps.emit('lookup_asked', {
        input_kind: input.kind,
        fence_verdict: verdict,
        gps_quality: gps,
        capped: true,
      });
      const answer = this.makeAnswer(input, followupIndex, {
        text: LOOKUP_CAPPED_TEXT,
        path: 'capped',
        sourceLabel: null,
        placeName: null,
        placeLink: null,
        shelfHit: false,
        audio: { kind: 'synth', text: LOOKUP_CAPPED_TEXT },
      });
      this.fileAnswered(answer, startedAt);
      return answer;
    }
    this.deps.emit('lookup_asked', {
      input_kind: input.kind,
      fence_verdict: verdict,
      gps_quality: gps,
      capped: false,
    });
    recordLookupUse(this.deps.dayStore, startedAt);

    // A fresh question supersedes a pending interview ask:
    // the chips and the category question belong to the ask
    // that raised them, and a walker who types instead has
    // answered by moving on.
    this.pendingChips = null;
    this.pendingPhotoClarify = null;

    const resolution = await this.resolveSubject(input, verdict);
    if (resolution.visionFailed) {
      if (this.settleCtx) this.settleCtx.sourceOverride = 'shrug';
      const answer = this.makeAnswer(input, followupIndex, {
        text: LOOKUP_SHRUG_TEXT,
        path: 'failed',
        sourceLabel: null,
        placeName: null,
        placeLink: null,
        shelfHit: false,
        audio: null,
      });
      this.fileAnswered(answer, startedAt);
      return answer;
    }
    if (resolution.chipPlaces && resolution.chipPlaces.length >= 2) {
      const offered = resolution.chipPlaces;
      this.pendingChips = {
        candidates: offered,
        plausible: resolution.chipPlausible ?? offered.length,
        input,
        followupIndex,
        startedAt,
      };
      this.deps.emit('lookup_chips_offered', {
        offered: offered.length,
        plausible: resolution.chipPlausible ?? offered.length,
        truncated: (resolution.chipPlausible ?? offered.length) > offered.length,
        gps_quality: gps,
        fence_verdict: verdict,
      });
      const answer = this.makeAnswer(input, followupIndex, {
        text: chipsQuestionText(offered.map(p => p.placeName)),
        path: 'chips',
        sourceLabel: null,
        placeName: null,
        placeLink: null,
        shelfHit: false,
        audio: null,
        chipCandidates: offered.map(p => ({ placeKey: p.placeKey, placeName: p.placeName })),
      });
      this.fileQaRecord(answer, startedAt);
      return answer;
    }
    if (resolution.visionUnidentified) {
      this.pendingPhotoClarify = { input, followupIndex, startedAt };
      this.deps.emit('lookup_clarify_asked', { kind: 'photo_category', round: 1 });
      const answer = this.makeAnswer(input, followupIndex, {
        text: LOOKUP_CLARIFY_TEXT,
        path: 'clarify',
        sourceLabel: null,
        placeName: null,
        placeLink: null,
        shelfHit: false,
        audio: null,
        clarifyCategories: LOOKUP_PHOTO_CATEGORIES.map(c => c.id),
      });
      this.fileQaRecord(answer, startedAt);
      return answer;
    }
    if (resolution.confirmPlace) {
      this.pendingConfirm = {
        placeKey: resolution.confirmPlace.placeKey,
        placeName: resolution.confirmPlace.placeName,
        input,
        followupIndex,
        startedAt,
      };
      const answer = this.makeAnswer(input, followupIndex, {
        text: `Are you looking at ${resolution.confirmPlace.placeName}?`,
        path: 'confirm',
        sourceLabel: null,
        placeName: resolution.confirmPlace.placeName,
        placeLink: null,
        shelfHit: false,
        audio: null,
        confirmPlaceName: resolution.confirmPlace.placeName,
      });
      this.fileQaRecord(answer, startedAt);
      return answer;
    }
    return this.produceAnswer(resolution, input, followupIndex, startedAt, verdict);
  }

  /**
   * The confirm-first posture's second half (spec §2/§3): a
   * confirmed place answers as the session's subject; a denied
   * one is never proximity-offered again this session, and the
   * question proceeds with no shelf assertion.
   */
  async resolveConfirmation(accepted: boolean): Promise<LookupAnswer | null> {
    const pending = this.pendingConfirm;
    if (!pending) return null;
    this.pendingConfirm = null;
    this.beginSettleCtx(
      pending.input,
      geoFenceVerdict({
        lat: pending.input.position?.lat ?? null,
        lng: pending.input.position?.lng ?? null,
        city: pending.input.area?.city ?? null,
      }),
    );
    if (!accepted) {
      this.rejectedProximityKeys.add(pending.placeKey);
      return this.produceAnswer(
        { place: null, identity: false, visionFailed: false },
        pending.input,
        pending.followupIndex,
        pending.startedAt,
        geoFenceVerdict({
          lat: pending.input.position?.lat ?? null,
          lng: pending.input.position?.lng ?? null,
          city: pending.input.area?.city ?? null,
        }),
      );
    }
    const places = await this.loadPlaces();
    const place = places.get(pending.placeKey) ?? null;
    return this.produceAnswer(
      { place, identity: false, visionFailed: false },
      pending.input,
      pending.followupIndex,
      pending.startedAt,
      geoFenceVerdict({
        lat: pending.input.position?.lat ?? null,
        lng: pending.input.position?.lng ?? null,
        city: pending.input.area?.city ?? null,
      }),
    );
  }

  /**
   * The chip ask's second half: a picked candidate resolves
   * the subject and the normal answering order proceeds;
   * "none of these" strikes EVERY offered candidate for the
   * session (the denied-place rule, extended to the set) and
   * the question proceeds with no shelf assertion. Either
   * way this is the same lookup — no new cap unit, exactly
   * as the confirmation's resolution is.
   */
  async resolveChip(placeKey: string | null): Promise<LookupAnswer | null> {
    const pending = this.pendingChips;
    if (!pending) return null;
    this.pendingChips = null;
    const verdict = geoFenceVerdict({
      lat: pending.input.position?.lat ?? null,
      lng: pending.input.position?.lng ?? null,
      city: pending.input.area?.city ?? null,
    });
    this.beginSettleCtx(pending.input, verdict);
    if (placeKey === null) {
      for (const candidate of pending.candidates) this.rejectedProximityKeys.add(candidate.placeKey);
      this.deps.emit('lookup_chips_dismissed', { offered: pending.candidates.length });
      return this.produceAnswer(
        { place: null, identity: false, visionFailed: false },
        pending.input,
        pending.followupIndex,
        pending.startedAt,
        verdict,
      );
    }
    const picked = pending.candidates.find(c => c.placeKey === placeKey) ?? null;
    if (!picked) return null;
    this.deps.emit('lookup_chip_picked', { place_name: picked.placeName });
    return this.produceAnswer(
      { place: picked, identity: false, visionFailed: false },
      pending.input,
      pending.followupIndex,
      pending.startedAt,
      verdict,
    );
  }

  /**
   * The descriptive round's second half: the category tap
   * arms ONE more vision attempt, briefed with the category
   * and the walker's area. Identified, the ask proceeds as a
   * photo identification always has; anything else — a low
   * read, an unparseable reply, a throw, a standing cap —
   * lands on the honest shrug, and the round does not repeat:
   * the photo path's two rounds (this question, and the retry
   * it armed) are spent. The retry is part of the SAME
   * lookup for the daily cap (no new cap unit is recorded);
   * its vision call charges the shared monthly ledger like
   * any vision call, because it is one.
   */
  async resolvePhotoCategory(category: LookupPhotoCategory): Promise<LookupAnswer | null> {
    const pending = this.pendingPhotoClarify;
    if (!pending || !pending.input.image) return null;
    this.pendingPhotoClarify = null;
    this.beginSettleCtx(
      pending.input,
      geoFenceVerdict({
        lat: pending.input.position?.lat ?? null,
        lng: pending.input.position?.lng ?? null,
        city: pending.input.area?.city ?? null,
      }),
    );
    this.deps.emit('lookup_clarify_answered', { category });
    const shrug = (): LookupAnswer => {
      // The honest shrug files path 'failed'; the QA log names
      // the outcome, as at ask()'s vision-failure branch.
      if (this.settleCtx) this.settleCtx.sourceOverride = 'shrug';
      const answer = this.makeAnswer(pending.input, pending.followupIndex, {
        text: LOOKUP_SHRUG_TEXT,
        path: 'failed',
        sourceLabel: null,
        placeName: null,
        placeLink: null,
        shelfHit: false,
        audio: null,
      });
      this.fileAnswered(answer, pending.startedAt);
      return answer;
    };
    if (!this.deps.beginSpend(SPEND_SURFACE_LOOKUP_VISION)) {
      this.deps.emit('lookup_vision_retry', { outcome: 'cap_denied', category });
      return shrug();
    }
    let identified: VisionIdentification | null = null;
    try {
      const raw = await this.deps.generateVision(
        visionRetryPrompt(category, areaLineOf(pending.input.area)),
        pending.input.image,
      );
      identified = parseVisionIdentification(raw);
    } catch {
      this.deps.emit('lookup_failed', { stage: 'vision-retry', path: 'photo' });
      this.deps.emit('lookup_vision_retry', { outcome: 'failed', category });
      return shrug();
    }
    if (!identified || identified.confidence !== 'high' || !identified.name) {
      this.deps.emit('lookup_vision_retry', { outcome: 'failed', category });
      return shrug();
    }
    this.deps.emit('lookup_vision_retry', { outcome: 'identified', category });
    const places = await this.loadPlaces();
    const key = placeKeyForName(this.indexCache, identified.name);
    const verdict = geoFenceVerdict({
      lat: pending.input.position?.lat ?? null,
      lng: pending.input.position?.lng ?? null,
      city: pending.input.area?.city ?? null,
    });
    if (key && places.get(key)) {
      return this.produceAnswer(
        { place: places.get(key) as ShelfPlace, identity: true, visionFailed: false },
        pending.input,
        pending.followupIndex,
        pending.startedAt,
        verdict,
      );
    }
    // Identified but not on the shelf: the live path carries
    // it, with the name as its subject — the first attempt's
    // own rule, unchanged.
    return this.produceAnswer(
      { place: null, identity: true, visionFailed: false, namedPlaceName: identified.name },
      pending.input,
      pending.followupIndex,
      pending.startedAt,
      verdict,
    );
  }

  /** The "more about this place" door's tap: the next telling of the session's place, asked on the walker's behalf. */
  async askMore(): Promise<LookupAnswer | null> {
    if (!this.subject || !this.lastInput) return null;
    const input: LookupAskInput = {
      ...this.lastInput,
      kind: 'text',
      text: `Tell me more about ${this.subject.placeName}.`,
      image: null,
    };
    const startedAt = this.deps.now();
    const followupIndex = this.askCount;
    this.askCount += 1;
    this.lastInput = input;
    const verdict = geoFenceVerdict({
      lat: input.position?.lat ?? null,
      lng: input.position?.lng ?? null,
      city: input.area?.city ?? null,
    });
    this.beginSettleCtx(input, verdict);
    if (lookupUsesToday(this.deps.dayStore, startedAt) >= LOOKUP_DAILY_CAP) {
      const answer = this.makeAnswer(input, followupIndex, {
        text: LOOKUP_CAPPED_TEXT,
        path: 'capped',
        sourceLabel: null,
        placeName: this.subject.placeName,
        placeLink: null,
        shelfHit: false,
        audio: { kind: 'synth', text: LOOKUP_CAPPED_TEXT },
      });
      this.fileAnswered(answer, startedAt);
      return answer;
    }
    recordLookupUse(this.deps.dayStore, startedAt);
    return this.produceAnswer(
      { place: this.subject, identity: true, visionFailed: false },
      input,
      followupIndex,
      startedAt,
      verdict,
      { preferDepth: true },
    );
  }

  // ---------------------------------------------------------- subject resolution

  private async resolveSubject(
    input: LookupAskInput,
    verdict: GeoFenceVerdict,
  ): Promise<SubjectResolution> {
    const places = await this.loadPlaces();
    const index = this.indexCache;

    // Subject inheritance, as FIXED Dec 2, 2026 — Erik's field
    // report, verbatim: "because i asked one question and then
    // tried a sepafate question in same char and thiugjt they
    // were related so it couldnt nake sense if it". The
    // carried subject is a hypothesis the next question must
    // earn, not a default it falls under: snapshot it and
    // clear it here, and the ONLY road back to it inside this
    // function is the anaphoric branch below. A question that
    // resolves independently — a photo, a name, its own
    // proximity resolution, its own Places grounding — takes
    // its own subject: replaced, not consulted. produceAnswer
    // re-seats the subject only when an answer stands behind
    // a place.
    const carried = this.subject;
    this.subject = null;

    // A photo names the subject first (spec §2): identification
    // feeds the shelf match; a confident name is an identity.
    if (input.image) {
      if (!this.deps.beginSpend(SPEND_SURFACE_LOOKUP_VISION)) {
        return { place: null, identity: false, visionFailed: true };
      }
      let identified: VisionIdentification | null = null;
      try {
        const raw = await this.deps.generateVision(VISION_IDENTIFY_PROMPT, input.image);
        identified = parseVisionIdentification(raw);
      } catch {
        this.deps.emit('lookup_failed', { stage: 'vision', path: 'photo' });
        return { place: null, identity: false, visionFailed: true };
      }
      if (!identified || identified.confidence !== 'high' || !identified.name) {
        // The attempt ran and couldn't name it: the bounded
        // interview's descriptive round stands between this
        // and the shrug (ask() offers it; resolvePhotoCategory
        // spends it). A spend denial or a throw above never
        // reaches here — those keep visionFailed and shrug
        // at once.
        return { place: null, identity: false, visionFailed: false, visionUnidentified: true };
      }
      const key = placeKeyForName(index, identified.name);
      if (key && places.get(key)) {
        return { place: places.get(key) as ShelfPlace, identity: true, visionFailed: false };
      }
      // Identified but not on the shelf: the live path carries
      // it, with the name as its subject.
      return { place: null, identity: true, visionFailed: false, namedPlaceName: identified.name };
    }

    // A name in the question is an identity match (spec §3 rule 1).
    const namedKey = input.text.trim() ? findNamedPlaceKey(index, input.text) : null;
    if (namedKey && places.get(namedKey)) {
      return { place: places.get(namedKey) as ShelfPlace, identity: true, visionFailed: false };
    }

    // A material move from the session's anchor ends any
    // inheritance (spec §3); it does not end a fresh
    // resolution, which reads the new position on its own.
    const moved =
      this.anchor !== null &&
      input.position !== null &&
      calculateDistance(this.anchor.lat, this.anchor.lng, input.position.lat, input.position.lng) >
        LOOKUP_REANCHOR_M;

    // A suggestion-shaped ask resolves on its own Places-near
    // path, never against the carried subject. This is Erik's
    // pair: the temple was the subject; "taco places open
    // right now around here?" is not about the temple, and
    // gluing the two together is the defect being fixed. The
    // predicate is the Dec 3, 2026 wider net (fix 1): the
    // whole suggestion family resolves independently, not
    // just the near-shaped subset.
    if (isSuggestionShapedQuestion(input.text)) {
      return { place: null, identity: false, visionFailed: false };
    }

    // A genuinely anaphoric follow-up inherits: a pronoun or
    // fragment carrying no resolution of its own ("how old is
    // it?", "and is it open late?", "what about tickets?") is
    // about the standing subject by construction.
    if (carried && !moved && isAnaphoricFollowup(input.text)) {
      return { place: carried, identity: false, visionFailed: false };
    }

    // Proximity: the shelf places standing within the
    // confirm radius of the fix, nearest first (spec §2/§3),
    // and only for a contextual question — one that points
    // rather than names. Nothing here asserts under an absent
    // fix. Denied and dismissed places are struck before the
    // counting starts: they are never offered again, in a
    // confirmation or in a chip set. A pointing question
    // resolves FRESH — what the walker is looking at now beats
    // what they were looking at a question ago; when the fresh
    // read is unsure, the confirm/chips machinery below is the
    // safety net, not sticky inheritance.
    if (input.position && isContextualQuestion(input.text)) {
      const gps = gpsQualityOf(input.position);
      const plausible: { place: ShelfPlace; distanceM: number }[] = [];
      for (const place of places.values()) {
        if (this.rejectedProximityKeys.has(place.placeKey)) continue;
        const primary = primaryShelfRow(place);
        if (!primary) continue;
        const d = calculateDistance(input.position.lat, input.position.lng, primary.lat, primary.lng);
        if (d <= LOOKUP_CONFIRM_RADIUS_M) plausible.push({ place, distanceM: d });
      }
      plausible.sort((a, b) => a.distanceM - b.distanceM);
      // Abroad, proximity never touches the shelf (spec §6):
      // a deictic question there goes to the live path.
      if (plausible.length > 0 && verdict !== 'outside') {
        const nearest = plausible[0];
        const confident = gps === 'strong' && nearest.distanceM <= LOOKUP_CONFIDENT_RADIUS_M;
        if (confident) return { place: nearest.place, identity: false, visionFailed: false };
        // The bounded interview: two or more plausible places
        // are a chip question, not a guess between them; one
        // keeps the single confirmation it has always had.
        if (plausible.length >= 2) {
          return {
            place: null,
            identity: false,
            visionFailed: false,
            chipPlaces: plausible.slice(0, LOOKUP_CHIP_MAX).map(c => c.place),
            chipPlausible: plausible.length,
          };
        }
        return { place: null, identity: false, visionFailed: false, confirmPlace: nearest.place };
      }
    }

    // No fix to resolve against: a pointing question with a
    // standing subject and no material move has nothing
    // fresher to prefer, and inherits. (With no subject at
    // all, the "show me, or tell me its name" posture governs
    // — the live path carries the unresolved-area line.)
    if (
      !input.position &&
      carried &&
      !moved &&
      !namesUnlistedPlace(input.text) &&
      isContextualQuestion(input.text)
    ) {
      return { place: carried, identity: false, visionFailed: false };
    }
    return { place: null, identity: false, visionFailed: false };
  }

  // ---------------------------------------------------------- answering

  private async produceAnswer(
    resolution: SubjectResolution,
    input: LookupAskInput,
    followupIndex: number,
    startedAt: number,
    verdict: GeoFenceVerdict,
    opts: { preferDepth?: boolean } = {},
  ): Promise<LookupAnswer> {
    const place = resolution.place;
    // The fence (spec §6): the shelf speaks when the verdict is
    // not 'outside', or — abroad — when the place was NAMED
    // (the naming exception). A deictic subject abroad never
    // reaches the shelf.
    const shelfAllowed = place !== null && (verdict !== 'outside' || resolution.identity);
    let answer: LookupAnswerDraft | null = null;
    // A suggestion-shaped question is grounded in Places
    // (spec §3 Step 2), never condensed from one place's
    // story — even when a subject stands.
    if (place && shelfAllowed && !isSuggestionShapedQuestion(input.text)) {
      answer = await this.answerFromShelf(place, input, followupIndex, opts.preferDepth === true);
    }
    if (!answer) {
      answer = await this.answerLive(place, resolution.namedPlaceName ?? null, input, followupIndex);
    }
    // Session bookkeeping: a real answer with a subject seats
    // the subject and the anchor for follow-ups.
    const real = answer.path === 'shelf-audio' || answer.path === 'shelf-condensed' || answer.path === 'places' || answer.path === 'live';
    if (real && place) this.subject = place;
    // The near path's story door (Dec 3, 2026): the pick was
    // a shelf place — it seats as the subject too, so the
    // more-door's askMore tells its story.
    if (real && answer.storyDoorPlace) this.subject = answer.storyDoorPlace;
    if (input.position) this.anchor = { lat: input.position.lat, lng: input.position.lng };
    this.applyDoors(answer, place, verdict, followupIndex);
    this.fileAnswered(answer, startedAt);
    return answer;
  }

  private async answerFromShelf(
    place: ShelfPlace,
    input: LookupAskInput,
    followupIndex: number,
    preferDepth: boolean,
  ): Promise<LookupAnswerDraft | null> {
    const baseRow = primaryShelfRow(place);
    if (!baseRow) return null;
    let chosen = preferDepth ? (nextShelfRow(place, baseRow.angle) ?? baseRow) : baseRow;
    let row = await this.deps.fetchLibraryRow(chosen.place_key, chosen.angle);
    if (!row) return null;
    const question = input.text;
    const openTell = isOpenTellQuestion(question) || (input.image != null && question.trim() === '');

    // THE SALVAGE (Dec 3, 2026): a door-entered session is
    // briefed with the tales the tour already told. When the
    // row this answer would compose from (or play) carries a
    // told tale, the seat does not simply re-tell it: where
    // the shelf holds another telling of the place whose tale
    // was NOT told, the answer composes from that row instead
    // (and the open tell's audio branch below follows the
    // swapped row); where it doesn't, the condensed answer is
    // briefed to acknowledge the overlap briefly rather than
    // repeat the telling (TOLD_TALE_ACK_NOTE), and the
    // existing-audio branch is skipped — the told telling's
    // own audio never replays as the answer. This is a
    // briefing, not a lockout: it consults only the carry,
    // only inside this session, and an unseeded session never
    // reaches it.
    let ackToldTale = false;
    if (this.tourToldTaleIds.size > 0) {
      const rowTale = taleIdForRow(row.place_key, row.angle);
      if (rowTale !== null && this.tourToldTaleIds.has(rowTale)) {
        const alt = this.untoldShelfRow(place, chosen);
        const altRow = alt ? await this.deps.fetchLibraryRow(alt.place_key, alt.angle) : null;
        if (alt && altRow) {
          chosen = alt;
          row = altRow;
          this.deps.emit('lookup_told_tale_avoided', {
            place_key: place.placeKey,
            told_tale: rowTale,
            used_angle: alt.angle,
          });
        } else {
          ackToldTale = true;
        }
      }
    }

    // (a/b) Existing audio for the open tell: a short cut when
    // the place holds one, else the primary telling itself when
    // it is already lookup-length. The full playback spends the
    // telling (spec §3 ledger rule) — settled via audioSettled.
    // Skipped under ackToldTale: that audio IS the told tale.
    if (openTell && !preferDepth && !ackToldTale) {
      const twinId = shortCutTwinIdFor(row.place_key, row.angle);
      if (twinId) {
        const cut = twinId.lastIndexOf('|');
        const twinRow = await this.deps.fetchLibraryRow(twinId.slice(0, cut), twinId.slice(cut + 1));
        if (twinRow) return this.shelfAudioAnswer(place, twinRow, input, followupIndex);
      }
      if (estimateSpeechDurationS(row.story_text) <= LOOKUP_AUDIO_MAX_SEC) {
        return this.shelfAudioAnswer(place, row, input, followupIndex);
      }
    }

    // (c) The condensed answer: the story is the only source.
    // A standing monthly cap degrades to the existing audio
    // (spec §8), as does a generation failure — the seat never
    // answers a shelf place with silence. (Under ackToldTale
    // that degrade can serve the told tale's own audio: the
    // cap corner outranks the salvage — silence is the only
    // alternative, and the seat never serves silence.)
    if (!this.deps.beginSpend(SPEND_SURFACE_LOOKUP_ANSWER)) {
      return this.shelfAudioAnswer(place, row, input, followupIndex);
    }
    let text: string;
    try {
      text = await this.deps.generateAnswer(
        condensedPrompt({
          question,
          areaLine: areaLineOf(input.area),
          row,
          ...(ackToldTale ? { toldTaleNote: TOLD_TALE_ACK_NOTE } : {}),
        }),
      );
    } catch {
      this.deps.emit('lookup_failed', { stage: 'generation', path: 'shelf-condensed' });
      return this.shelfAudioAnswer(place, row, input, followupIndex);
    }
    // A facts-shaped sub-question the story doesn't cover is
    // supplemented from Places, continuing in the same answer
    // under its own label (spec §3) — never silently blended.
    // When the listing was fetched, its own Maps URI is the
    // answer's link.
    let facts: LookupPlaceFacts | null = null;
    if (isFactsShapedQuestion(question)) {
      facts = await this.placesFactsFor(place.placeName);
      const line = facts ? composeFactsLine(facts) : '';
      if (line) {
        text = `${text}\n\n${line}`;
        if (this.settleCtx) this.settleCtx.factsSupplementUsed = true;
      }
    }
    return this.makeAnswer(input, followupIndex, {
      text,
      path: 'shelf-condensed',
      sourceLabel: 'From the library',
      placeName: place.placeName,
      placeLink: mapsLinkFor(place.placeName, facts?.mapsUrl ?? null),
      shelfHit: true,
      audio: { kind: 'synth', text },
      usedAngle: row.angle,
      place,
    });
  }

  /**
   * The salvage's alternate row (Dec 3, 2026): another telling
   * of the place whose tale the tour did NOT tell — a
   * different base angle preferred (another telling, not
   * another cut of the told one), then any other full row;
   * short cuts and fillers never qualify (a short cut is its
   * base's tale by registry construction). Null when the
   * shelf holds nothing untold for the place.
   */
  private untoldShelfRow(place: ShelfPlace, used: LibraryIndexEntry): LibraryIndexEntry | null {
    const pool = place.rows
      .filter(r => !r.angle.endsWith(SHORT_CUT_SUFFIX) && !isFillerAngle(r.angle) && r.angle !== used.angle)
      .sort((a, b) => angleRank(a.angle) - angleRank(b.angle) || a.angle.localeCompare(b.angle));
    const usedBase = baseAngleOf(used.angle);
    const ordered = [
      ...pool.filter(r => baseAngleOf(r.angle) !== usedBase),
      ...pool.filter(r => baseAngleOf(r.angle) === usedBase),
    ];
    for (const candidate of ordered) {
      const tale = taleIdForRow(candidate.place_key, candidate.angle);
      if (tale === null || !this.tourToldTaleIds.has(tale)) return candidate;
    }
    return null;
  }

  private shelfAudioAnswer(
    place: ShelfPlace,
    row: LibraryRow,
    input: LookupAskInput,
    followupIndex: number,
  ): LookupAnswerDraft {
    return this.makeAnswer(input, followupIndex, {
      text: row.story_text,
      path: 'shelf-audio',
      sourceLabel: 'From the library',
      placeName: place.placeName,
      placeLink: mapsLinkFor(place.placeName, null),
      shelfHit: true,
      audio: {
        kind: 'shelf',
        url: this.deps.audioUrlFor(row.audio_path),
        placeName: row.place_name,
        storyText: row.story_text,
        lat: row.lat,
        lng: row.lng,
      },
      usedAngle: row.angle,
      place,
    });
  }

  /**
   * The near pool (Dec 3, 2026): Places' candidates in
   * Google's own order — each annotated where the shelf knows
   * the place — with the library's own in-range places
   * appended after them (nearest first, capped) as candidates
   * in their own right. The two kinds are never merged into
   * one ranking and no score is computed over either: Places'
   * rows keep their order and their numbers exactly as
   * returned; shelf rows carry no rating at all. The shelf
   * half obeys the fence (spec §6): abroad, proximity never
   * touches the shelf, so no shelf place joins the pool —
   * Places still answers for wherever the walker stands.
   * Places is charged under its standing spend surface; the
   * shelf half is the device's own index and charges nothing.
   */
  private async nearPool(input: LookupAskInput, verdict: GeoFenceVerdict): Promise<NearCandidate[]> {
    let places: LookupNearbyPlace[] = [];
    if (this.deps.beginSpend(SPEND_SURFACE_LOOKUP_PLACES)) {
      try {
        places = await this.deps.searchNearby(input.position!, LOOKUP_NEAR_RADIUS_M);
      } catch {
        this.deps.emit('lookup_failed', { stage: 'places', path: 'live' });
      }
    }
    const pool: NearCandidate[] = places.map(p => ({
      ...p,
      userRatings: p.userRatings ?? null,
      shelfKnown: false,
      shelfPlace: null,
      fromShelf: false,
    }));
    if (verdict === 'outside' || !input.position) return pool;
    const shelf = await this.loadPlaces();
    const matched = new Set<string>();
    for (const c of pool) {
      const key = placeKeyForName(this.indexCache, c.name);
      const place = key ? shelf.get(key) : undefined;
      if (place) {
        c.shelfPlace = place;
        c.shelfKnown = true;
        matched.add(place.placeKey);
      }
    }
    const own: NearCandidate[] = [];
    for (const place of shelf.values()) {
      if (matched.has(place.placeKey)) continue;
      // A place the walker has already denied or dismissed
      // this session is never re-offered, in a pool either.
      if (this.rejectedProximityKeys.has(place.placeKey)) continue;
      const primary = primaryShelfRow(place);
      if (!primary) continue;
      const d = calculateDistance(input.position.lat, input.position.lng, primary.lat, primary.lng);
      if (d > LOOKUP_NEAR_RADIUS_M) continue;
      own.push({
        name: place.placeName,
        types: [],
        rating: null,
        userRatings: null,
        address: null,
        distanceM: d,
        shelfKnown: true,
        shelfPlace: place,
        fromShelf: true,
      });
    }
    own.sort((a, b) => a.distanceM - b.distanceM);
    return [...pool, ...own.slice(0, LOOKUP_NEAR_SHELF_MAX)];
  }

  /**
   * Stamp the pick onto a near answer: the pick is the
   * answer's place (its Maps link rides), and a shelf pick
   * carries its story door. The pick's reason is filed as
   * telemetry — scalar only, no grades: the reason is a rule
   * outcome (profile / shelf / places-first), never a score.
   */
  private applyNearPick(answer: LookupAnswerDraft, pick: NearPick): void {
    const c = pick.candidate;
    answer.placeName = c.name;
    answer.placeLink = mapsLinkFor(c.name, null);
    if (c.shelfPlace) answer.storyDoorPlace = c.shelfPlace;
    this.deps.emit('lookup_near_pick', {
      reason: pick.reason,
      interest: pick.interest,
      shelf_known: c.shelfPlace !== null,
      from_shelf: c.fromShelf,
    });
  }

  /**
   * The mechanical near list: Places' own rows in Places'
   * order with Google's numbers named as Google's — true by
   * construction, which is why it is the claim fence's
   * fallback as well as the composition failure's. A
   * shelf-only pool lists the library's own places, graded by
   * nobody, each carrying the one claim Miles can make about
   * his own shelf: he has its story.
   */
  private nearListAnswer(
    pool: NearCandidate[],
    pick: NearPick | null,
    input: LookupAskInput,
    followupIndex: number,
  ): LookupAnswerDraft {
    const placesBits = pool
      .filter(c => !c.fromShelf)
      .slice(0, 5)
      .map(
        p =>
          `${p.name} — ${Math.round(p.distanceM)} m away${p.rating !== null ? `, rated ${p.rating} on Google` : ''}`,
      );
    let text: string;
    if (placesBits.length > 0) {
      text = `Worth a look near you: ${placesBits.join('. ')}.`;
      if (pick?.candidate.fromShelf) {
        text += ` And ${pick.candidate.name} is close by — I've got its story.`;
      }
    } else {
      const shelfBits = pool
        .slice(0, 5)
        .map(p => `${p.name} — ${Math.round(p.distanceM)} m away, and I've got its story`);
      text = `Worth a look near you: ${shelfBits.join('. ')}.`;
    }
    const answer = this.makeAnswer(input, followupIndex, {
      text,
      path: 'places',
      sourceLabel: 'Live answer',
      placeName: null,
      placeLink: null,
      shelfHit: false,
      audio: { kind: 'synth', text },
    });
    if (pick) this.applyNearPick(answer, pick);
    return answer;
  }

  private async answerLive(
    shelfPlace: ShelfPlace | null,
    namedPlaceName: string | null,
    input: LookupAskInput,
    followupIndex: number,
  ): Promise<LookupAnswerDraft> {
    const question = input.text.trim() === '' && input.image ? "What's this? Tell me about this place." : input.text;
    const subjectName = shelfPlace?.placeName ?? namedPlaceName ?? null;
    const areaLine = areaLineOf(input.area);

    // The suggestion desk (Dec 3, 2026 — fixes 1/3/4 + the
    // profile/shelf wiring): "what's near / what's on / where
    // should we eat" is answered from the near pool — Places'
    // candidates in Google's order, graded by Google alone,
    // with the shelf's in-range places standing in the pool
    // and the profile's declared tastes steering the pick and
    // the framing. The events feed's calendar layer joins
    // this path when Erik takes the Ticketmaster step (his
    // Dec 2 bundling) — until then Places carries "what's on".
    // A suggestion ask is NEVER answered from ungrounded
    // memory: no pool and no subject → the honest empty; no
    // fix → the seat asks for the ground it needs.
    if (isSuggestionShapedQuestion(question) && input.position) {
      const verdict = geoFenceVerdict({
        lat: input.position.lat,
        lng: input.position.lng,
        city: input.area?.city ?? null,
      });
      const pool = await this.nearPool(input, verdict);
      if (pool.length > 0) {
        const interests = this.deps.profileInterests
          ? this.deps.profileInterests()
          : EMPTY_PROFILE_INTERESTS;
        const pick = chooseNearPick(pool, interests, question);
        const presented = presentNearPool(pool, pick);
        const composed = await this.composeLive(
          question,
          areaLine,
          subjectName,
          null,
          presented,
          input,
          followupIndex,
          {
            profileLine: profileBriefLine(interests),
            pickLine: pick ? pickBriefLine(pick) : '',
          },
        );
        if (composed && composed.path === 'deflected') return composed;
        if (composed) {
          // Fix 3's enforcement: the composed prose must ride
          // Places' evidence. A violation doesn't edit the
          // prose — the mechanical list, true by construction,
          // serves in its place.
          const violation = unsupportedQualityClaim(composed.text, presented);
          if (!violation) {
            if (pick) this.applyNearPick(composed, pick);
            return composed;
          }
          this.deps.emit('lookup_claim_fenced', { reason: violation });
        }
        return this.nearListAnswer(pool, pick, input, followupIndex);
      }
      if (!subjectName) {
        const text = LOOKUP_NO_NEARBY_TEXT;
        return this.makeAnswer(input, followupIndex, {
          text,
          path: 'places',
          sourceLabel: 'Live answer',
          placeName: null,
          placeLink: null,
          shelfHit: false,
          audio: { kind: 'synth', text },
        });
      }
      // A named subject stands and the pool is empty: its
      // facts and composition below carry the answer, as they
      // always have.
    }
    if (isSuggestionShapedQuestion(question) && !input.position && !subjectName) {
      const text = LOOKUP_NO_FIX_TEXT;
      return this.makeAnswer(input, followupIndex, {
        text,
        path: 'places',
        sourceLabel: 'Live answer',
        placeName: null,
        placeLink: null,
        shelfHit: false,
        audio: { kind: 'synth', text },
      });
    }

    // An identified place off the shelf: Places facts first —
    // a facts-shaped question gets the facts answer outright.
    let facts: LookupPlaceFacts | null = null;
    if (subjectName) facts = await this.placesFactsFor(subjectName);
    if (facts && isFactsShapedQuestion(question)) {
      const text = composeFactsText(facts);
      return this.makeAnswer(input, followupIndex, {
        text,
        path: 'places',
        sourceLabel: 'Live answer',
        placeName: facts.name,
        placeLink: mapsLinkFor(facts.name, facts.mapsUrl),
        shelfHit: false,
        audio: { kind: 'synth', text },
      });
    }

    const composed = await this.composeLive(question, areaLine, subjectName, facts, [], input, followupIndex);
    if (composed) return composed;
    return this.makeAnswer(input, followupIndex, {
      text: LOOKUP_RESTING_TEXT,
      path: 'failed',
      sourceLabel: null,
      placeName: subjectName,
      placeLink: null,
      shelfHit: false,
      audio: null,
    });
  }

  /** One live composition through the QA lane, with the fence's classification read off its output. */
  private async composeLive(
    question: string,
    areaLine: string,
    subjectName: string | null,
    facts: LookupPlaceFacts | null,
    nearby: LookupNearbyPlace[],
    input: LookupAskInput,
    followupIndex: number,
    nearBrief: { profileLine?: string; pickLine?: string } = {},
  ): Promise<LookupAnswerDraft | null> {
    if (!this.deps.beginSpend(SPEND_SURFACE_LOOKUP_ANSWER)) return null;
    let text: string;
    try {
      text = await this.deps.generateAnswer(
        livePrompt({
          question,
          areaLine,
          subjectName,
          facts,
          nearby,
          toldTalesLine: this.tourToldTalesLine(),
          profileLine: nearBrief.profileLine,
          pickLine: nearBrief.pickLine,
        }),
      );
    } catch {
      this.deps.emit('lookup_failed', { stage: 'generation', path: 'live' });
      return null;
    }
    if (isDeflectionText(text)) {
      this.deps.emit('lookup_deflected', { input_kind: input.kind });
      return this.makeAnswer(input, followupIndex, {
        text: LOOKUP_DEFLECTION,
        path: 'deflected',
        sourceLabel: null,
        placeName: null,
        placeLink: null,
        shelfHit: false,
        audio: { kind: 'synth', text: LOOKUP_DEFLECTION },
      });
    }
    return this.makeAnswer(input, followupIndex, {
      text,
      path: 'live',
      sourceLabel: 'Live answer',
      placeName: facts?.name ?? subjectName,
      placeLink: facts ? mapsLinkFor(facts.name, facts.mapsUrl) : subjectName ? mapsLinkFor(subjectName, null) : null,
      shelfHit: false,
      audio: { kind: 'synth', text },
    });
  }

  /** Places facts under the spend gate; any failure is a quiet null (facts are a supplement, never a single point of failure). */
  private async placesFactsFor(name: string): Promise<LookupPlaceFacts | null> {
    if (!this.deps.beginSpend(SPEND_SURFACE_LOOKUP_PLACES)) return null;
    try {
      return await this.deps.searchPlaceFacts(name);
    } catch {
      return null;
    }
  }

  // ---------------------------------------------------------- doors, audio, telemetry

  /**
   * The funnel doors' showing rules (spec §5), judged once, at
   * answer time: real answers only; the tour door needs an
   * inside verdict; neither door shows in rapid follow-up flow
   * (followup_index ≥ 2) or more than once per session. The
   * 'more' door additionally needs unused shelf depth, and a
   * facts-only answer never carries it.
   */
  private applyDoors(
    answer: LookupAnswerDraft,
    place: ShelfPlace | null,
    verdict: GeoFenceVerdict,
    followupIndex: number,
  ): void {
    const real =
      answer.path === 'shelf-audio' || answer.path === 'shelf-condensed' || answer.path === 'places' || answer.path === 'live';
    if (!real || followupIndex >= 2) return;
    if (verdict === 'inside' && !this.tourDoorShown && !this.tourDoorDismissed) {
      answer.showTourDoor = true;
      this.tourDoorShown = true;
      this.deps.emit('lookup_tour_door', { action: 'shown' });
    }
    const shelfAnswer = answer.path === 'shelf-audio' || answer.path === 'shelf-condensed';
    if (
      !this.moreDoorShown &&
      ((shelfAnswer &&
        place &&
        answer.usedAngle &&
        shelfHasDepth(place, answer.usedAngle)) ||
        // The near path's story door (Dec 3, 2026): the pick
        // is a shelf place — the door opens its story (the
        // primary telling, or deeper where depth stands;
        // askMore's own fallback decides). No depth test: the
        // story itself is the door's payload here, not depth
        // beyond an answer already given.
        (answer.storyDoorPlace && (answer.path === 'live' || answer.path === 'places')))
    ) {
      answer.showMoreDoor = true;
      this.moreDoorShown = true;
      this.deps.emit('lookup_more_door', { action: 'shown' });
    }
  }

  /** The UI files the tour door's fate (tapped opens the mode ask; dismissed retires it for the session). */
  noteTourDoor(action: 'tapped' | 'dismissed'): void {
    if (action === 'dismissed') this.tourDoorDismissed = true;
    this.deps.emit('lookup_tour_door', { action });
  }

  /** The UI files the tour the handoff actually started, with its declared mode (the §9 funnel numerator). */
  noteTourStarted(mode: TourMode): void {
    this.deps.emit('lookup_tour_started', { mode });
  }

  /** The UI files the more door's tap (its ask rides askMore). */
  noteMoreDoorTapped(): void {
    this.deps.emit('lookup_more_door', { action: 'tapped' });
  }

  /**
   * Render an answer's audio (Amendment 1): shelf plans are
   * already rendered — the URL is the whole render, no
   * synthesis spent, and its playback keeps the opt-in posture
   * the UI holds. Synth plans go through the TTS lane under
   * two gates, in order: Erik's AUDIO GATE first (Dec 2,
   * 2026) — behind an unchecked box the render is a quiet
   * null and NO spend is booked; the UI's Listen tap checks
   * the box before calling, so a refusal here means a caller
   * skipped the flip, never a user error — then the spend
   * gate. Any failure is a quiet null (the text return already
   * served; audio is never a prerequisite).
   */
  async renderAudio(answer: LookupAnswer): Promise<{ url: string } | { blob: Blob } | null> {
    const plan = answer.audio;
    if (!plan) return null;
    if (plan.kind === 'shelf') return { url: plan.url };
    if (lookupAudioPreference(this.deps.prefStore) !== 'audio') return null;
    if (this.deps.ttsQuotaTripped()) return null;
    if (!this.deps.beginSpend(SPEND_SURFACE_LOOKUP_TTS)) return null;
    try {
      const blob = await this.deps.synthesize(plan.text);
      return { blob };
    } catch {
      this.deps.emit('lookup_failed', { stage: 'tts', path: answer.path });
      return null;
    }
  }

  /**
   * The heard-ledger rule (spec §3): a COMPLETED full
   * existing-audio playback spends the telling; a condensed
   * answer (synth plan) never does. The UI calls this when a
   * shelf plan's playback ends.
   */
  audioSettled(answer: LookupAnswer, completed: boolean): void {
    const plan = answer.audio;
    if (!plan || plan.kind !== 'shelf' || !completed) return;
    this.deps.recordHeard(plan.placeName, plan.storyText, plan.lat, plan.lng);
  }

  private makeAnswer(
    input: LookupAskInput,
    followupIndex: number,
    draft: {
      text: string;
      path: LookupPath;
      sourceLabel: LookupAnswer['sourceLabel'];
      placeName: string | null;
      placeLink: string | null;
      shelfHit: boolean;
      audio: LookupAudioPlan | null;
      confirmPlaceName?: string | null;
      chipCandidates?: LookupChipCandidate[] | null;
      clarifyCategories?: LookupPhotoCategory[] | null;
      usedAngle?: string;
      place?: ShelfPlace | null;
    },
  ): LookupAnswerDraft {
    this.answerSeq += 1;
    return {
      id: this.answerSeq,
      question: input.text,
      text: draft.text,
      path: draft.path,
      sourceLabel: draft.sourceLabel,
      placeName: draft.placeName,
      placeLink: draft.placeLink,
      followupIndex,
      shelfHit: draft.shelfHit,
      audio: draft.audio,
      showTourDoor: false,
      showMoreDoor: false,
      confirmPlaceName: draft.confirmPlaceName ?? null,
      chipCandidates: draft.chipCandidates ?? null,
      clarifyCategories: draft.clarifyCategories ?? null,
      usedAngle: draft.usedAngle,
      place: draft.place ?? null,
    };
  }

  private fileAnswered(answer: LookupAnswerDraft, startedAt: number): void {
    this.deps.emit('lookup_answered', {
      path: answer.path,
      shelf_hit: answer.shelfHit,
      latency_ms: Math.max(0, Math.round(this.deps.now() - startedAt)),
      followup_index: answer.followupIndex,
    });
    this.fileQaRecord(answer, startedAt);
  }

  /** Begin a settle: capture the QA log's context for the ask now resolving. */
  private beginSettleCtx(input: LookupAskInput, verdict: GeoFenceVerdict): void {
    this.settleCtx = {
      inputKind: input.kind,
      areaLabel: areaLabelFor(input.area),
      fenceVerdict: verdict,
      sourceOverride: null,
      factsSupplementUsed: false,
    };
  }

  /**
   * File the QA log's record for a settled answer (Dec 2,
   * 2026): one record per settle, built from the answer and
   * the settle context, handed to the optional seam. A
   * clarification ask (confirm / chips / photo category) is
   * remembered so the answer that follows it files linked to
   * the ask that produced it. Fire-and-forget in full: no
   * seam, no record; a throwing seam, no effect — the log
   * observes the seat and never touches an answer.
   */
  private fileQaRecord(answer: LookupAnswerDraft, startedAt: number): void {
    const log = this.deps.logQa;
    if (!log || !this.settleCtx) return;
    try {
      let clarification = clarificationFromAnswer(answer);
      const isClarifyAsk =
        answer.path === 'confirm' || answer.path === 'chips' || answer.path === 'clarify';
      if (isClarifyAsk) {
        this.qaClarifyRounds += 1;
        const offeredRaw =
          clarification?.offered ?? clarification?.categories ??
          (answer.confirmPlaceName ? [answer.confirmPlaceName] : []);
        const offered = Array.isArray(offeredRaw) ? offeredRaw.map(String) : [];
        clarification = { kind: answer.path, offered, round: this.qaClarifyRounds };
        this.qaPendingClarify = { kind: answer.path, offered };
      } else if (this.qaPendingClarify) {
        clarification = {
          after_clarification: this.qaPendingClarify.kind,
          offered: this.qaPendingClarify.offered,
          picked: answer.placeName,
          outcome_path: answer.path,
        };
        this.qaPendingClarify = null;
      }
      log(
        buildLookupQaRecord({
          questionText: answer.question,
          inputKind: this.settleCtx.inputKind,
          subjectName: answer.placeName,
          placeKey: answer.place?.placeKey ?? null,
          path: answer.path,
          sourceOverride: this.settleCtx.sourceOverride,
          answerText: answer.text,
          factsSupplementUsed: this.settleCtx.factsSupplementUsed,
          clarification,
          areaLabel: this.settleCtx.areaLabel,
          fenceVerdict: this.settleCtx.fenceVerdict,
          latencyMs: Math.max(0, Math.round(this.deps.now() - startedAt)),
          followupIndex: answer.followupIndex,
        }),
      );
    } catch {
      /* the QA log observes the seat; it never breaks it */
    }
  }
}

// ------------------------------------------------------------ production deps

/**
 * The configured Google keys for the seat's Places calls, in
 * the App's order (Places, Maps, Gemini), deduped — the same
 * key-walk discipline facts.ts and currentEvents.ts keep:
 * the keys' API-restriction lists differ per key, so every
 * configured key is tried per call and a 403 moves to the next.
 */
function lookupPlacesKeys(): string[] {
  const raw = [
    import.meta.env.VITE_GOOGLE_PLACES_API_KEY as string | undefined,
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined,
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined,
  ];
  return [...new Set(raw.map(k => (typeof k === 'string' ? k.trim() : '')).filter(k => k.length > 0))];
}

interface PlacesTextResult {
  id?: string;
  displayName?: { text?: string };
  location?: { latitude?: number; longitude?: number };
  formattedAddress?: string;
  rating?: number;
  userRatingCount?: number;
  regularOpeningHours?: { openNow?: boolean };
  editorialSummary?: { text?: string };
  googleMapsUri?: string;
}

/** One Places (New) text search under the key walk: the first key that answers decides. */
async function searchPlaceFactsProd(query: string): Promise<LookupPlaceFacts | null> {
  for (const key of lookupPlacesKeys()) {
    let res: Response;
    try {
      res = await fetch('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': key,
          'X-Goog-FieldMask':
            'places.displayName,places.location,places.formattedAddress,places.rating,places.userRatingCount,places.regularOpeningHours,places.editorialSummary,places.googleMapsUri',
        },
        body: JSON.stringify({ textQuery: query, maxResultCount: 1 }),
      });
    } catch {
      continue;
    }
    if (!res.ok) continue;
    let parsed: { places?: PlacesTextResult[] };
    try {
      parsed = (await res.json()) as { places?: PlacesTextResult[] };
    } catch {
      continue;
    }
    const p = parsed.places?.[0];
    if (!p?.displayName?.text || p.location?.latitude === undefined || p.location?.longitude === undefined) {
      return null; // a key answered with nothing usable — definitive for this query
    }
    return {
      name: p.displayName.text,
      address: p.formattedAddress ?? null,
      rating: p.rating ?? null,
      userRatings: p.userRatingCount ?? null,
      openNow: p.regularOpeningHours?.openNow ?? null,
      summary: p.editorialSummary?.text ?? null,
      mapsUrl: p.googleMapsUri ?? null,
      lat: p.location.latitude,
      lng: p.location.longitude,
    };
  }
  return null;
}

/**
 * Wire the seat to the real modules. `emit` is the caller's
 * analytics path (App files through backend.emitEvent under a
 * lookup session id); the spend governor created here files
 * its live_spend events through the same sink.
 */
export function productionLookupDeps(
  emit: (type: string, payload: Record<string, unknown>) => void,
  sessionId: string,
): LookupDeps {
  const governor = createSpendGovernor({ onEvent: emit });
  return {
    fetchLibraryIndex,
    fetchLibraryRow,
    generateAnswer: (prompt: string) => generateAnswerText(prompt),
    generateVision: (prompt: string, image: LookupImage) =>
      generateVisionText(prompt, image.data, image.mimeType),
    synthesize: (text: string) => synthesizeSpeech(text),
    ttsQuotaTripped,
    searchPlaceFacts: (query: string) => searchPlaceFactsProd(query),
    searchNearby: async (center, radiusM) => {
      // The seat's own type set (Dec 3, 2026, fix 2): the
      // shared STORY_TYPES fence stays exactly as freeform
      // discovery needs it; the seat asks with SEAT_NEAR_TYPES.
      const candidates: Candidate[] = await searchNearbyWithKeyWalk(
        center,
        radiusM,
        lookupPlacesKeys(),
        fetch,
        { includedTypes: SEAT_NEAR_TYPES },
      );
      return candidates.map(c => ({
        name: c.name,
        types: c.types,
        rating: c.rating,
        userRatings: c.userRatings,
        address: c.address,
        distanceM: c.distanceM,
      }));
    },
    // The profile wiring (Dec 3, 2026): the declared tastes
    // only, read through matchInputs — the profile module's
    // own ranking read, which returns empty while paused.
    // Story topics ride declared-only: inference may rank
    // stories elsewhere in the app, but the seat's selection
    // steers on what the walker actually declared.
    profileInterests: () => {
      const m = matchInputs();
      return {
        cuisines: m.cuisines,
        drinks: m.drinks,
        activities: m.activities,
        storyTopics: m.topics.filter(t => t.source === 'declared').map(t => t.topic),
      };
    },
    beginSpend: (surface: string) => {
      const est =
        surface === SPEND_SURFACE_LOOKUP_PLACES
          ? LIVE_SPEND_POLICY.placesSearchNearbyMicroUsd
          : surface === SPEND_SURFACE_LOOKUP_VISION
            ? LIVE_SPEND_POLICY.lookupVisionMicroUsd
            : surface === SPEND_SURFACE_LOOKUP_TTS
              ? LIVE_SPEND_POLICY.lookupTtsMicroUsd
              : LIVE_SPEND_POLICY.lookupTextMicroUsd;
      return governor.beginCountedAsk(surface, est) !== null;
    },
    emit,
    logQa: createLookupQaLogger({
      sessionId,
      deviceKey: () => deviceKey(),
      insert: (row) => {
        void insertLookupQaLogRow(row);
      },
    }),
    recordHeard: (placeName, storyText, lat, lng) => {
      void recordHeard(sessionId, deviceKey(), placeName, storyText, lat, lng);
    },
    dayStore: localLookupDayStore,
    prefStore: localLookupPrefStore,
    now: () => Date.now(),
    audioUrlFor: (audioPath: string) => bucketUrl(audioPath),
  };
}
