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
//      never a rendering prerequisite.
//   2. TOUR HANDOFF. The text return carries the start-tour
//      door; on yes, the seat ASKS the mode (walking /
//      passenger / driving) and starts a FREEFORM tour from
//      the lookup's location through the ordinary start path,
//      so the declared mode governs the tour's gates exactly
//      as a normal start's does.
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
  type LibraryIndexEntry,
  type LibraryRow,
} from './backend';
import { generateAnswerText, generateVisionText, synthesizeSpeech, ttsQuotaTripped } from './gemini';
import { geoFenceVerdict, type GeoFenceVerdict } from './geoFence';
import { searchNearbyWithKeyWalk, type Candidate } from './facts';
import {
  createSpendGovernor,
  LIVE_SPEND_POLICY,
  SPEND_SURFACE_LOOKUP_ANSWER,
  SPEND_SURFACE_LOOKUP_PLACES,
  SPEND_SURFACE_LOOKUP_TTS,
  SPEND_SURFACE_LOOKUP_VISION,
  type SpendLedgerStore,
} from './liveSpend';
import { shortCutTwinIdFor } from '../data/shortCuts';
import type { TourMode } from './routeMode';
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

/** The scope fence's deflection (spec §4, adopted as drafted). */
export const LOOKUP_DEFLECTION =
  "That one's outside my beat — I do places. Ask me about anything around you, anything you're looking at, or where the locals actually go, and I'm your man.";

/** The cap answer: plain, in character, and the tours are pointed at — never a meter. */
export const LOOKUP_CAPPED_TEXT =
  "That's today's twenty-five lookups — the lookup desk reopens tomorrow. The tours, as ever, don't close.";

/** The monthly-cap / quota degrade line for a question with no shelf to fall back on. */
export const LOOKUP_RESTING_TEXT =
  "My live answers are resting just now — ask me about a place I know from the library, or take the tour and I'll tell you everything I have.";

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
  address: string | null;
  distanceM: number;
}

/**
 * How an answer's audio is obtained (Amendment 1): a shelf
 * plan plays the telling's rendered audio at its bucket URL;
 * a synth plan renders the answer text through the TTS lane
 * on demand. Neither is touched while the answer is composed —
 * the text return never waits on either.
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
  /** Charge one live call against the shared spend ledger; false = the monthly cap stands. */
  beginSpend(surface: string): boolean;
  emit(type: string, payload: Record<string, unknown>): void;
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
    bits.push(
      facts.userRatings !== null
        ? `rated ${facts.rating} from ${facts.userRatings.toLocaleString('en-US')} reviews`
        : `rated ${facts.rating}`,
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
        ? `Rated ${facts.rating} from ${facts.userRatings.toLocaleString('en-US')} reviews.`
        : `Rated ${facts.rating}.`,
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
 * The remembered answer-form preference (spec Open Question 2,
 * adopted: audio on by default, the device remembers a quiet
 * preference). Default 'audio'; a stored 'text' is the one-tap
 * quiet the seat's toggle writes.
 */
export function lookupAudioPreference(store: SpendLedgerStore): LookupAudioPreference {
  try {
    return store.read() === 'text' ? 'text' : 'audio';
  } catch {
    return 'audio';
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
- Scope: places and being somewhere — what a thing is, its story, what's near, where locals go, what's on. If the question is not about a place or being somewhere, reply with EXACTLY this line and nothing else: "${LOOKUP_DEFLECTION}"`;

function livePrompt(args: {
  question: string;
  areaLine: string;
  subjectName: string | null;
  facts: LookupPlaceFacts | null;
  nearby: LookupNearbyPlace[];
}): string {
  const lines: string[] = [`LOOKUP QUESTION FROM A WALKER: ${args.question}`, '', args.areaLine];
  if (args.subjectName) lines.push(`The question is about: ${args.subjectName}.`);
  if (args.facts) {
    const f = args.facts;
    lines.push(
      `PLACE FACTS (from the listing — a source you may use): ${f.name}${f.address ? `, ${f.address}` : ''}` +
        `${f.rating !== null ? `, rated ${f.rating}` : ''}` +
        `${f.openNow === true ? ', open now' : f.openNow === false ? ', closed right now' : ''}` +
        `${f.summary ? `. ${f.summary}` : ''}`,
    );
  }
  if (args.nearby.length > 0) {
    lines.push('NEARBY PLACES (a source you may use):');
    for (const p of args.nearby.slice(0, 6)) {
      lines.push(
        `- ${p.name}${p.types.length ? ` (${p.types[0].replace(/_/g, ' ')})` : ''}` +
          `${p.rating !== null ? `, rated ${p.rating}` : ''}, ${Math.round(p.distanceM)} m away`,
      );
    }
  }
  lines.push('', LOOKUP_RULES);
  return lines.join('\n');
}

function condensedPrompt(args: { question: string; areaLine: string; row: LibraryRow }): string {
  const q = args.question.trim() === '' ? "What's this? Tell me about this place." : args.question;
  return [
    `LOOKUP QUESTION FROM A WALKER: ${q}`,
    '',
    args.areaLine,
    `Below is Miles's researched library story of ${args.row.place_name} — it is your ONLY factual source for this answer. Compose a lookup-length answer: about 110 to 160 words of spoken prose, no lists, that answers the walker's question from the story. Compress and reorder freely; add no fact, date, name, number, or quote the story does not contain. If the story does not cover the question, say plainly in one sentence that the library doesn't say, and stop.`,
    '',
    'LIBRARY STORY:',
    args.row.story_text,
  ].join('\n');
}

// ------------------------------------------------------------ the session

interface PendingConfirm {
  placeKey: string;
  placeName: string;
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
  /** A place named (by vision) that is NOT on the shelf: the live path's subject. */
  namedPlaceName?: string;
  /** A proximity candidate in the confirm-first band: the ask returns the confirmation, not an answer. */
  confirmPlace?: ShelfPlace;
}

/** The session's internal answer: the public answer plus the door-judging fields. */
type LookupAnswerDraft = LookupAnswer & { usedAngle?: string; place?: ShelfPlace | null };

/**
 * One lookup session (spec §3): a lookup context + a thread of
 * questions, ephemeral by construction. Follow-ups inherit the
 * identified place until the walker names a new subject, moves
 * materially from the session's anchor, or closes the seat.
 */
export class LookupSession {
  private deps: LookupDeps;
  private indexPromise: Promise<LibraryIndexEntry[]> | null = null;
  private indexCache: LibraryIndexEntry[] = [];
  private placesCache: Map<string, ShelfPlace> | null = null;
  private subject: ShelfPlace | null = null;
  private anchor: { lat: number; lng: number } | null = null;
  private lastInput: LookupAskInput | null = null;
  private rejectedProximityKey: string | null = null;
  private pendingConfirm: PendingConfirm | null = null;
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

    const resolution = await this.resolveSubject(input, verdict);
    if (resolution.visionFailed) {
      const answer = this.makeAnswer(input, followupIndex, {
        text: "I couldn't make that one out from the photo — tell me its name, or type what you're looking at, and I'll take it from there.",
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
    if (resolution.confirmPlace) {
      this.pendingConfirm = {
        placeKey: resolution.confirmPlace.placeKey,
        placeName: resolution.confirmPlace.placeName,
        input,
        followupIndex,
        startedAt,
      };
      return this.makeAnswer(input, followupIndex, {
        text: `Are you looking at ${resolution.confirmPlace.placeName}?`,
        path: 'confirm',
        sourceLabel: null,
        placeName: resolution.confirmPlace.placeName,
        placeLink: null,
        shelfHit: false,
        audio: null,
        confirmPlaceName: resolution.confirmPlace.placeName,
      });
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
    if (!accepted) {
      this.rejectedProximityKey = pending.placeKey;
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
      geoFenceVerdict({
        lat: input.position?.lat ?? null,
        lng: input.position?.lng ?? null,
        city: input.area?.city ?? null,
      }),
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
        return { place: null, identity: false, visionFailed: true };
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

    // Follow-ups inherit the subject — until a material move
    // from the session's anchor ends the inheritance (spec §3).
    const moved =
      this.anchor !== null &&
      input.position !== null &&
      calculateDistance(this.anchor.lat, this.anchor.lng, input.position.lat, input.position.lng) >
        LOOKUP_REANCHOR_M;
    if (this.subject && !moved && !namesUnlistedPlace(input.text)) {
      return { place: this.subject, identity: false, visionFailed: false };
    }

    // Proximity: the nearest shelf place to the fix, banded by
    // GPS quality (spec §2/§3), and only for a contextual
    // question — one that points rather than names. Nothing
    // here asserts under an absent fix.
    if (input.position && isContextualQuestion(input.text)) {
      const gps = gpsQualityOf(input.position);
      let nearest: { place: ShelfPlace; distanceM: number } | null = null;
      for (const place of places.values()) {
        if (place.placeKey === this.rejectedProximityKey) continue;
        const primary = primaryShelfRow(place);
        if (!primary) continue;
        const d = calculateDistance(input.position.lat, input.position.lng, primary.lat, primary.lng);
        if (!nearest || d < nearest.distanceM) nearest = { place, distanceM: d };
      }
      if (nearest && nearest.distanceM <= LOOKUP_CONFIRM_RADIUS_M) {
        const confident = gps === 'strong' && nearest.distanceM <= LOOKUP_CONFIDENT_RADIUS_M;
        // Abroad, proximity never touches the shelf (spec §6):
        // a deictic question there goes to the live path.
        if (verdict !== 'outside') {
          if (confident) return { place: nearest.place, identity: false, visionFailed: false };
          return { place: null, identity: false, visionFailed: false, confirmPlace: nearest.place };
        }
      }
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
    // A near-shaped question is grounded in Places (spec §3
    // Step 2), never condensed from one place's story — even
    // when a subject stands.
    if (place && shelfAllowed && !isNearShapedQuestion(input.text)) {
      answer = await this.answerFromShelf(place, input, followupIndex, opts.preferDepth === true);
    }
    if (!answer) {
      answer = await this.answerLive(place, resolution.namedPlaceName ?? null, input, followupIndex);
    }
    // Session bookkeeping: a real answer with a subject seats
    // the subject and the anchor for follow-ups.
    const real = answer.path === 'shelf-audio' || answer.path === 'shelf-condensed' || answer.path === 'places' || answer.path === 'live';
    if (real && place) this.subject = place;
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
    const chosen = preferDepth ? (nextShelfRow(place, baseRow.angle) ?? baseRow) : baseRow;
    const row = await this.deps.fetchLibraryRow(chosen.place_key, chosen.angle);
    if (!row) return null;
    const question = input.text;
    const openTell = isOpenTellQuestion(question) || (input.image != null && question.trim() === '');

    // (a/b) Existing audio for the open tell: a short cut when
    // the place holds one, else the primary telling itself when
    // it is already lookup-length. The full playback spends the
    // telling (spec §3 ledger rule) — settled via audioSettled.
    if (openTell && !preferDepth) {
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
    // answers a shelf place with silence.
    if (!this.deps.beginSpend(SPEND_SURFACE_LOOKUP_ANSWER)) {
      return this.shelfAudioAnswer(place, row, input, followupIndex);
    }
    let text: string;
    try {
      text = await this.deps.generateAnswer(
        condensedPrompt({ question, areaLine: areaLineOf(input.area), row }),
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
      if (line) text = `${text}\n\n${line}`;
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

  private async answerLive(
    shelfPlace: ShelfPlace | null,
    namedPlaceName: string | null,
    input: LookupAskInput,
    followupIndex: number,
  ): Promise<LookupAnswerDraft> {
    const question = input.text.trim() === '' && input.image ? "What's this? Tell me about this place." : input.text;
    const subjectName = shelfPlace?.placeName ?? namedPlaceName ?? null;
    const areaLine = areaLineOf(input.area);

    // "What's near / what's on": Places candidates ground the
    // composition (spec §3 Step 2); the events feed's calendar
    // layer joins this path when Erik takes the Ticketmaster
    // step (his Dec 2 bundling) — until then Places carries it.
    if (isNearShapedQuestion(question) && input.position) {
      let nearby: LookupNearbyPlace[] = [];
      if (this.deps.beginSpend(SPEND_SURFACE_LOOKUP_PLACES)) {
        try {
          nearby = await this.deps.searchNearby(input.position, 1200);
        } catch {
          this.deps.emit('lookup_failed', { stage: 'places', path: 'live' });
        }
      }
      if (nearby.length > 0) {
        const composed = await this.composeLive(question, areaLine, subjectName, null, nearby, input, followupIndex);
        if (composed) return composed;
        const list = nearby
          .slice(0, 5)
          .map(p => `${p.name} — ${Math.round(p.distanceM)} m away${p.rating !== null ? `, rated ${p.rating}` : ''}`)
          .join('. ');
        return this.makeAnswer(input, followupIndex, {
          text: `Worth a look near you: ${list}.`,
          path: 'places',
          sourceLabel: 'Live answer',
          placeName: null,
          placeLink: null,
          shelfHit: false,
          audio: { kind: 'synth', text: `Worth a look near you: ${list}.` },
        });
      }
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
  ): Promise<LookupAnswerDraft | null> {
    if (!this.deps.beginSpend(SPEND_SURFACE_LOOKUP_ANSWER)) return null;
    let text: string;
    try {
      text = await this.deps.generateAnswer(
        livePrompt({ question, areaLine, subjectName, facts, nearby }),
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
      shelfAnswer &&
      place &&
      answer.usedAngle &&
      !this.moreDoorShown &&
      shelfHasDepth(place, answer.usedAngle)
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
   * already rendered — the URL is the whole render. Synth
   * plans go through the TTS lane under the spend gate; any
   * failure is a quiet null (the text return already served;
   * audio is never a prerequisite).
   */
  async renderAudio(answer: LookupAnswer): Promise<{ url: string } | { blob: Blob } | null> {
    const plan = answer.audio;
    if (!plan) return null;
    if (plan.kind === 'shelf') return { url: plan.url };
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
      usedAngle: draft.usedAngle,
      place: draft.place ?? null,
    };
  }

  private fileAnswered(answer: LookupAnswer, startedAt: number): void {
    this.deps.emit('lookup_answered', {
      path: answer.path,
      shelf_hit: answer.shelfHit,
      latency_ms: Math.max(0, Math.round(this.deps.now() - startedAt)),
      followup_index: answer.followupIndex,
    });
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
      const candidates: Candidate[] = await searchNearbyWithKeyWalk(center, radiusM, lookupPlacesKeys());
      return candidates.map(c => ({
        name: c.name,
        types: c.types,
        rating: c.rating,
        address: c.address,
        distanceM: c.distanceM,
      }));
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
    recordHeard: (placeName, storyText, lat, lng) => {
      void recordHeard(sessionId, deviceKey(), placeName, storyText, lat, lng);
    },
    dayStore: localLookupDayStore,
    prefStore: localLookupPrefStore,
    now: () => Date.now(),
    audioUrlFor: (audioPath: string) => bucketUrl(audioPath),
  };
}
