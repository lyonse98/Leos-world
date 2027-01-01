// The Tour engine — the fresh shell's orchestrator.
//
// Owns the opening transaction (§1), serve cycles and the telling
// ledger (§3/§4), the economies' tour-side state (§5), the Q&A lock
// (§6), and the silence-filler lane (§7), and files the §8 telemetry
// contract. Playback itself belongs to the Player; network access
// arrives through seams so the bench harness drives this same code
// with fakes.

import {
  Player,
  systemClock,
  nextItemId,
  type AudioPort,
  type AudibleItem,
  type Clock,
  type LatchSource,
  type SettleRecord,
} from './player';
import * as backend from './backend';
import { isHousePlaceName, isHouseStory } from './houseClass';
import { findPortalTarget, type PortalStoryRef } from './housePortal';
import { isKidAngle } from './kidAngles';
import { isSplicedAudioAngle } from './splicedAudio';
import { tellingPayload } from './tellingTelemetry';
import {
  isLeadingQuestionAngle,
  LEADING_QUESTION_CAP_PER_TOUR,
} from './leadingQuestion';
import {
  imagabilityVerdict,
  type ImagabilityContext,
  type ImagabilityRef,
} from './imagability';
import { isTier1HouseException } from '../data/tier1HouseExceptions';
import { houseImportanceFor } from '../data/houseImportance';
import { presenceFor } from '../data/routePresence';
import { getConstraints, matchInputs, observeStoryOutcome } from './profile';
import {
  composeSuggestion,
  type SuggestionIntent,
  type SuggestionOutcome,
  type SuggestionPick,
} from './suggestions';
import {
  judgeCandidateAtSpeak,
  judgeProposalSeam,
  localProposalStore,
  recordProposal,
  resolveProposalRecord,
  MAX_UNSOLICITED_PROPOSALS_PER_DRIVE,
  type ProposalFlavor,
} from './proposals';
import {
  deriveCallbackCandidates,
  judgeCallbackAtSpeak,
  CALLBACK_CANDIDATE_KIND,
  PLACE_MEMORY_REASON,
  type CallbackCandidate,
} from './placeMemory';
import { normalizePlaceName, type RouteDriveRecord } from './routeHistory';
import { localSpendLedgerStore, spendCapReached } from './liveSpend';
import { suggestionsParked, type SeatContextCarry, type TourMode } from './routeMode';
import { ROUTE_TAGS, tagsFor } from '../data/routeTags';
import {
  identifyTaleInText,
  pickFloorForm,
  taleIdForRow,
  taleLabel,
  toldTaleCarryFor,
  TALE_REJECT_BAR,
  TALE_STAMP_BAR,
} from './taleLockout';
import { memorialFor } from '../data/routeMemorial';
import { dateFor } from '../data/storyDates';
import { dayBankFor, dayBankFrameText, monthDayOf } from './onThisDay';
import {
  daypartWordForHour,
  microHelloText,
  microHelloVoice,
  shelfWelcomeStale,
} from './microHello';
import registryData from '../data/sd-historic-registry.json';
import { partnerApprovedAngleFor } from '../data/partners';
import * as gemini from './gemini';
import * as facts from './facts';
import * as currentEvents from './currentEvents';
import { combinedEventsFeed } from './ticketmasterFeed';
import {
  GREETINGS_FRESH,
  GREETINGS_RESUME,
  GREETINGS_DAYPART,
  GREETING_CLIPS,
  OPENER_CLIPS,
  DAYPART_HEADS,
  WANDERING_OPENERS,
  REGULARS_SHORTS,
  STALL_CLIPS,
  BRIDGE_CLIPS,
  type Daypart,
  type GreetingLine,
  type OpenerClip,
} from '../content/clips';
import {
  daypartOf,
  eligibleIntroForms,
  fallbackIntroForm,
  pickIntroForm,
  buildHookPrompt,
  validateHookText,
  type GreetingAxis,
  type IntroForm,
} from './introForms';
import {
  COMMENTARY_CLIPS,
  COMMENTARY_ENABLED,
  COMMENTARY_MIN_GAP_MS,
  isSdFlavoredClip,
  type CommentaryTod,
} from '../content/commentary';
import { geoFenceVerdict, rowFencedByGeoFence, type GeoFenceVerdict } from './geoFence';
import {
  CORRIDOR_SEGMENTS,
  corridorForwardBearingDeg,
  corridorProgressM,
  corridorSpansIntersect,
  headingDeltaDeg,
  matchCorridor,
  matchCorridorCandidates,
  nearestPointOnSegment,
  type CorridorMatch,
  type CorridorSegment,
} from '../data/corridors';
import {
  fillerTagsForTitle,
  resolveFillerRegion,
  orderFillersForRegion,
  fillerMatchFor,
  type FillerRegion,
} from '../data/fillerRegions';
import { shortCutDurationSecFor, shortCutTwinIdFor } from '../data/shortCuts';
import { storyShapeFor } from '../data/storyShape';
import { intrinsicCompellingScore } from './storyMetadata';
import {
  baseAngleOf,
  lengthClassOfSec,
  tempoRateFor,
  type LengthClass,
} from './tellingTags';
import { LEO_MODEL_ID, LEO_PERSONA_VERSION, LEO_QA_MODEL_ID } from '../services/leoPersona';
import { calculateDistance, bearingDegrees, headingDelta, estimateSpeechDurationS } from '../utils/geo';
import { hashString } from '../utils/hash';

export interface Position {
  lat: number;
  lng: number;
  speedMps: number;
  headingDeg: number | null;
}

export type OpeningState = 'idle' | 'priming' | 'welcoming' | 'covered' | 'open' | 'failed';
export type ModeName = 'walking' | 'driving' | 'highway' | 'rural';

/** Network seams: production defaults, harness fakes. */
export interface NetSeams {
  fetchLibraryIndex: typeof backend.fetchLibraryIndex;
  fetchLibraryRow: typeof backend.fetchLibraryRow;
  fetchIntroRows: typeof backend.fetchIntroRows;
  fetchFillerRows: typeof backend.fetchFillerRows;
  fetchHostedFillerRows: typeof backend.fetchHostedFillerRows;
  findCachedStory: typeof backend.findCachedStory;
  putCachedStory: typeof backend.putCachedStory;
  fetchHeardTopics: typeof backend.fetchHeardTopics;
  fetchHeardStoryTexts: typeof backend.fetchHeardStoryTexts;
  fetchHeardTellings: typeof backend.fetchHeardTellings;
  recordHeard: typeof backend.recordHeard;
  recordLike: typeof backend.recordLike;
  emitEvent: typeof backend.emitEvent;
  pinBucketAudio: typeof backend.pinBucketAudio;
  audioCacheGet: typeof backend.audioCacheGet;
  audioCachePut: typeof backend.audioCachePut;
  audioCacheHas: typeof backend.audioCacheHas;
  bucketUrl: typeof backend.bucketUrl;
  synthesize: typeof gemini.synthesizeSpeech;
  generateStory: typeof gemini.generateStoryText;
  generatePrefetch: typeof gemini.generatePrefetchText;
  generateAnswer: typeof gemini.generateAnswerText;
  ttsQuotaTripped: typeof gemini.ttsQuotaTripped;
  storyQuotaTripped: typeof gemini.storyQuotaTripped;
  synthesisLaneDead: typeof gemini.synthesisLaneDead;
  discoverCandidates: typeof facts.discoverCandidates;
  reverseArea: typeof facts.reverseArea;
  buildFactPack: typeof facts.buildFactPack;
  discoverEventCandidates: typeof currentEvents.discoverEventCandidates;
}

const realSeams: NetSeams = {
  fetchLibraryIndex: backend.fetchLibraryIndex,
  fetchLibraryRow: backend.fetchLibraryRow,
  fetchIntroRows: backend.fetchIntroRows,
  fetchFillerRows: backend.fetchFillerRows,
  fetchHostedFillerRows: backend.fetchHostedFillerRows,
  findCachedStory: backend.findCachedStory,
  putCachedStory: backend.putCachedStory,
  fetchHeardTopics: backend.fetchHeardTopics,
  fetchHeardStoryTexts: backend.fetchHeardStoryTexts,
  fetchHeardTellings: backend.fetchHeardTellings,
  recordHeard: backend.recordHeard,
  recordLike: backend.recordLike,
  emitEvent: backend.emitEvent,
  pinBucketAudio: backend.pinBucketAudio,
  audioCacheGet: backend.audioCacheGet,
  audioCachePut: backend.audioCachePut,
  audioCacheHas: backend.audioCacheHas,
  bucketUrl: backend.bucketUrl,
  synthesize: gemini.synthesizeSpeech,
  generateStory: gemini.generateStoryText,
  generatePrefetch: gemini.generatePrefetchText,
  generateAnswer: gemini.generateAnswerText,
  ttsQuotaTripped: gemini.ttsQuotaTripped,
  storyQuotaTripped: gemini.storyQuotaTripped,
  synthesisLaneDead: gemini.synthesisLaneDead,
  discoverCandidates: facts.discoverCandidates,
  reverseArea: facts.reverseArea,
  buildFactPack: facts.buildFactPack,
  discoverEventCandidates: currentEvents.discoverEventCandidates,
};

export interface TourDeps {
  audio: AudioPort;
  clock?: Clock;
  seams?: Partial<NetSeams>;
  /**
   * Warmed prime-carrier assets (P2 salvage): bucket path → blob
   * object URL for the stored greeting/opener clips, resolved from
   * the pinned on-device cache by an earlier instance's landing warm.
   * App hands the landing engine's map to the START engine, so the
   * tap's first play() is a local blob — never a network fetch
   * (A's primeClipUrl discipline, adapted to the per-tour engine).
   */
  clipUrls?: Map<string, string>;
  /**
   * The ride's DECLARED mode (v16.2 Slice 4): the solicited-
   * suggestion gate reads it at ask time. An absent dep means
   * no mode was ever declared (the flag-off v15 landing), so
   * the suggestion channel is closed by construction — the
   * same posture as the route runner's missing generator dep.
   * The App wires a getter over the latched ride mode; the
   * declared mode is the gate's ONLY input — speed, movement,
   * and stillness never open it.
   */
  declaredMode?: () => TourMode | null;
  /**
   * The on-device drive records (v16.2 Slice 6): the
   * place-memory callback flavor's source — places a prior
   * ROUTE drive's plan seated but left unheard. An absent
   * dep means the flavor is off (closed by construction,
   * like an absent declaredMode); the App wires the shell's
   * drive-record store. Read at arm time, never cached: the
   * store is the memory, and a record filed since the last
   * boundary counts.
   */
  placeMemoryRecords?: () => RouteDriveRecord[];
}

export interface TourView {
  phase: 'idle' | 'active' | 'ended';
  opening: OpeningState;
  latch: 'unearned' | 'earned' | 'lost';
  banner: 'blocked' | 'interrupted' | null;
  nowPlaying: { label: string; kind: string } | null;
  upNext: string | null;
  userPaused: boolean;
  /**
   * The question form's lock: Q&A's own cycle OR the
   * suggestion channel owning the one-interruption slot (an
   * answer sounding, a pick pending) — one lock, both
   * channels (see submitQuestion).
   */
  qaLocked: boolean;
  qaPhase: 'idle' | 'generating' | 'answering' | 'awaiting-resume';
  /**
   * Solicited suggestions (v16.2 Slice 4): `available` is the
   * gate's verdict for this ride; `pending` is the pick still
   * awaiting the listener's outcome (the Ask sheet's Accept /
   * Another / No-thanks row renders from it). Carries no story
   * text — the view never carries what Miles speaks (Oct 30).
   */
  suggestion: {
    available: boolean;
    phase: 'idle' | 'answering';
    pending: {
      placeId: string;
      name: string;
      kind: string;
      intent: SuggestionIntent;
      /** Which channel offered the pick (v16.2 Slice 5): the listener's ask, or Miles unprompted. */
      source: 'solicited' | 'proposed';
    } | null;
  };
  lastStory: { subject: string; label: string; angle: string | null } | null;
  likedSubject: string | null;
  diagnostics: {
    storiesPlayed: number;
    storiesDropped: number;
    fillersPlayed: number;
    questionsAnswered: number;
    /** Suggestion picks that actually sounded (v16.2 Slice 4). */
    suggestionsAnswered: number;
    /** Unsolicited proposals that actually sounded (v16.2 Slice 5). */
    proposalsSpoken: number;
    storm: boolean;
    ttsQuota: boolean;
    storyQuota: boolean;
    bufferCount: number;
    neighborhood: string | null;
    /** Current-events pool size (v16.2 Slice 2) — color supply, not a serve input in v1. */
    eventCandidates: number;
  };
}

// pipeline_diag message hygiene (P1 salvage, A's discipline): the
// payload never carries story text or user content — call sites pass
// pipeline messages only — and anything key-shaped is stripped
// defensively regardless, with a 200-char cap.
const DIAG_KEY_SHAPED = /AIza[0-9A-Za-z_-]{8,}/g;
const DIAG_NAMED_SECRET = /(api[_-]?key|authorization|token|secret|password)\s*[:=]\s*[^\s,;]+/gi;

function sanitizeDiagMessage(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw ?? '');
  return msg
    .replace(DIAG_KEY_SHAPED, '[redacted]')
    .replace(DIAG_NAMED_SECRET, '$1=[redacted]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

// Signature-fact capture (P3 salvage, A's leadFactFromText): the
// generated story's lead sentence, verbatim, when it stands alone
// as a usable fact (30–170 chars). Shelf tellings never carry one —
// the thread shows their subject + angle only, never a derived or
// invented lead.
const MIN_SIGNATURE_FACT_CHARS = 30;
const MAX_SIGNATURE_FACT_CHARS = 170;

function leadFactFromText(text: string): string | null {
  const clean = text.replace(/\s+/g, ' ').trim();
  const match = clean.match(/^[^.!?]+[.!?]/);
  if (!match) return null;
  const sentence = match[0].trim();
  if (sentence.length < MIN_SIGNATURE_FACT_CHARS || sentence.length > MAX_SIGNATURE_FACT_CHARS) {
    return null;
  }
  return sentence;
}

const BACKSTOP_MS = 180_000;
const WELCOME_COOLDOWN_MS = 180_000;
/** Dec 30, 2026 freeform opening-debt fix (Erik): one neighborhood
 * welcome per dedupe window unless crossing at driving pace; filler
 * barred until first story sounds (180s escape so a storyless tour
 * is not silent forever). */
const WELCOME_DEDUPE_MS = 600_000;
const FILLER_FIRST_STORY_BAR_MS = 180_000;
/**
 * The hook race's placeholder debt id (Nov 11, 2026): while the
 * hook-question form waits out its slot deadline, this sentinel
 * holds the opener's place in the opening debt — the welcome
 * cannot hand over mid-race, and whichever way the race resolves
 * (hook served, or the displaced bank clip served a rung down)
 * the sentinel is discharged first.
 */
const HOOK_SLOT_DEBT_ID = 'opener-slot:hook-question';
/**
 * The opening welcome's live deadline (Erik, Oct 30): the first
 * hello is generated live — custom, ear-catching — but it races
 * this deadline; if live has not produced inside it, the stored
 * shelf intro serves in its place. The greeting/opener clips
 * cover the front of the tour, so 12 s of generation runway sits
 * behind them without the listener hearing a gap. A tunable first
 * value, named so the field can argue with it.
 */
const WELCOME_LIVE_DEADLINE_MS = 12_000;
/** Live story deadline at queue head (Erik, Dec 31, 2026): when
 * nothing is sounding or waiting, live text generation races
 * 12 s; on a miss the cycle falls to the library fallback seat
 * instead of burning up to the 45 s text timeout in silence.
 * Behind a playing story (prefetch) generation stays hidden and
 * unraced. A late arrival banks into the prefetch buffer and may
 * join a later cycle if still relevant. */
const LIVE_QUEUE_HEAD_DEADLINE_MS = 12_000;
/**
 * The first-slot sequencing guard's deadline (Dec 8, 2026 —
 * the drive-fixes build): while the opening welcome attempt
 * is unresolved, a LONG corridor unit may not commit into a
 * tour's first story slot — the Dec 8 sequence (corridor
 * committed 05:35:32, the fitted welcome landed 05:35:36 and
 * died in the queue behind it) is the field case. The guard
 * engages at the moment the corridor lane could first
 * commit (its own gate open, the attempt still unresolved)
 * and holds until the attempt resolves — served, floored,
 * helloed, or owed. This deadline is only the backstop
 * against a hung attempt, measured from the engagement:
 * a welcome still unresolved a full minute after the
 * corridor first knocked is a generation outage, not a
 * race, and the drive may not wait on it forever. Exported
 * so the harness pins the same number the field runs.
 */
export const OPENING_WELCOME_GUARD_MS = 60_000;
/** A corridor telling at or above this span is "long" for the first-slot guard. */
const FIRST_SLOT_LONG_CORRIDOR_S = 120;
/**
 * The junction-row marker (Dec 8, 2026): the production
 * lane's convention, landed first and adopted by this
 * build — a junction/interchange place row is recognised by
 * its place_key SHAPE, "<road a> and <road b> junction",
 * lowercase, with a parenthetical disambiguator where two
 * crossings share a road pair ("i-5 and i-805 junction
 * (san ysidro)"). The rows themselves carry the ordinary
 * place angle (landmark_origin); the shape is the marker.
 * At a junction anchor the seat prefers such a row over the
 * crossing road's corridor segment. Junctions the lane held
 * empty have no row at all — suppression alone protects
 * those anchors.
 */
export const JUNCTION_KEY_SHAPE = /^.+ and .+ junction( \(.+\))?$/;

/** Is this place_key a junction row's, by the production shape? */
export function isJunctionKey(placeKey: string): boolean {
  return JUNCTION_KEY_SHAPE.test(placeKey);
}
/** A junction row must stand within this reach of the fix to seat at the junction. */
const JUNCTION_ROW_REACH_M = 500;

/**
 * A registry name, normalized for matching against shelf
 * place names (Dec 8, 2026): case-folded, parenthetical
 * district suffixes stripped ("…(Sherman Heights Historic
 * District contributor)"), dual names cut at the slash
 * ("H.R. and Olga McClintock/Herbert Palmer & … House" →
 * its first name), whitespace folded.
 */
function normalizeRegistryName(name: string): string {
  return name
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .split('/')[0]
    .trim()
    .replace(/\s+/g, ' ');
}

/** The historic registry's names, normalized once (the register class's designation test). */
const REGISTRY_NAMES: ReadonlySet<string> = new Set(
  (registryData as { name: string }[]).map(r => normalizeRegistryName(r.name)),
);

/**
 * National-register names, normalized the same way (Dec 13,
 * 2026): a non-house payload standing in the national
 * register carries Tier-1 recognition into the portal
 * strength bar (imagability.ts), the same tier facts.ts
 * confers on a national candidate. Houses never read this —
 * a registered residence is a residence (Nov 15, 2026).
 */
const NATIONAL_REGISTRY_NAMES: ReadonlySet<string> = new Set(
  (registryData as { name: string; registers?: string[] }[])
    .filter(r => r.registers?.includes('national'))
    .map(r => normalizeRegistryName(r.name)),
);

/**
 * House-commit cap, drive mode (Dec 13, 2026 — the Point
 * Loma church run: five house commits in eight minutes,
 * three of them dropped unsounded, churn re-dealing the
 * next house each time). A non-exception house may COMMIT
 * at most once per rolling window, and only after at least
 * HOUSE_MIN_NON_HOUSE_COMMITS non-house story commits since
 * the last house commit — dropped commits count, because
 * churn is exactly what the cap exists to stop. The portal
 * pair (house + payload) is ~5 minutes of audio; one pair
 * per 20 minutes of driving is the ceiling, not the norm —
 * the pool-exhaustion ordering and the payload strength bar
 * keep most drives at zero. Tier-1 house exceptions are
 * exempt (they keep their standing); walking and passenger
 * contexts are exempt (eyes can do the imagining).
 */
const HOUSE_COMMIT_WINDOW_MS = 20 * 60_000;
const HOUSE_MIN_NON_HOUSE_COMMITS = 3;

/**
 * Short-cut suffix (Nov 12, 2026) — declared HERE, above every
 * top-level initializer that can reach it: STRONGER_TAGGED_KEYS
 * below runs at module load and calls baseAngleOf(), which reads
 * this const. When the declaration sat further down the file
 * (beside isShortCutAngle), that first call hit the const's
 * temporal dead zone and threw during module evaluation —
 * React never mounted and the Dec 9, 2026 publish white-screened
 * for every opener. Function declarations hoist; consts do not.
 */
const SHORT_CUT_SUFFIX = ' (short cut)';

/** The stronger angle classes (Dec 8, 2026): a subject carrying one is never register-class. */
const STRONGER_ANGLES: ReadonlySet<string> = new Set([
  'landmark_people',
  'landmark_event',
  'landmark_cultural',
  'landmark_legends',
]);

/**
 * Place keys whose standing shelf carries a stronger angle,
 * read from the tags registry (routeTags — generated from
 * the full shelf, shipped in the app). The runtime index is
 * the same shelf in production; the registry is the second
 * witness, so a subject's class is a fact about its shelf,
 * not about which rows happen to be indexed this tour.
 */
const STRONGER_TAGGED_KEYS: ReadonlySet<string> = (() => {
  const keys = new Set<string>();
  for (const id of Object.keys(ROUTE_TAGS)) {
    const cut = id.lastIndexOf('|');
    if (cut < 0) continue;
    if (STRONGER_ANGLES.has(baseAngleOf(id.slice(cut + 1)))) keys.add(id.slice(0, cut));
  }
  return keys;
})();
/**
 * The neighborhood-intro angles (Nov 1): orientation material,
 * owned by the welcome lane alone. The library index carries
 * these rows (keyed by AREA name), so the generic library finds
 * must refuse them explicitly — an intro is never a landmark
 * story for a like-named place candidate or corridor segment.
 */
const INTRO_ANGLES: ReadonlySet<string> = new Set([
  'neighborhood_intro',
  'neighborhood_intro_greet',
  'neighborhood_intro_entry',
]);
// Situating openers + neighborhood bridges (Jan 1, 2027 pilot,
// Erik approved spec recommendations): tissue rows, never stories.
// Excluded from every story-eligibility lane; served only by
// maybeSituatingOpener (pre-story splice, unoriented only) and the
// bridge seat in fireFillerPair (max 1/neighborhood/tour).
export function isSituatingAngle(angle: string): boolean {
  return angle.startsWith('situating_opener') || angle.startsWith('neighborhood_bridge');
}
// Kid tranche (Dec 14, 2026): freeform has no Kids-preset
// surface until rider W3, so kid-class rows
// (landmark_kids / welcome_kids / corridor_kids —
// kidAngles.isKidAngle) are excluded from EVERY freeform
// lane below: the library find, the corridor family, the
// junction row, the portal payload pool, the day bank, and
// the supply/signal counts that price adult serves. The
// route composer is their only seat, under its kid gate.
/**
 * The entry-anchored welcome variant (Nov 28, 2026 — Erik's
 * ruling, the welcome-fix program's Half-2 contract). The
 * welcome angle FAMILY is three sibling angles under one
 * place_key, mirroring the corridor family ('corridor',
 * 'corridor-2', …) and its isCorridorAngle predicate:
 *  - 'neighborhood_intro'        — the plain row (re-entry voice);
 *  - 'neighborhood_intro_greet'  — the greeting row (first-heard voice);
 *  - 'neighborhood_intro_entry'  — the ENTRY-ANCHORED variant:
 *    a telling written for a driver who is already inside the
 *    place, anchored at the ENTRY POINT (where this drive
 *    crossed in) rather than the neighborhood centroid.
 * All three share the one welcome subject (`welcome:<name>`),
 * so the spend is family-style, exactly like a corridor
 * rotation pair: hearing ANY family member — original or
 * entry variant — spends the place's welcome for the drive,
 * and a stale judgment of any member spends nothing (see
 * onStorySettle's welcome-stale branch). Serving selection
 * lives in shelfIntroItem (the variant is preferred once the
 * driver is deep inside, past the entry point; the original
 * serves at approach), and its judging register lives in
 * judgeStory (boundary distance to the ENTRY anchor, no
 * freeway ceiling — servable across the whole crossing
 * window). A library production run generates at most one
 * entry variant per place, as a sibling row beside the two
 * existing angles.
 */
const ENTRY_WELCOME_ANGLE = 'neighborhood_intro_entry';

function isEntryWelcomeAngle(angle: string | undefined): boolean {
  return angle === ENTRY_WELCOME_ANGLE;
}
/**
 * Woven twins (Nov 4, 2026): the woven tranche's host-told
 * retellings ride the shelf as sibling rows whose angle is
 * the source angle + '-woven-v1'. They exist for ROUTE mode
 * — a through-line member heard OFF its ground — and are
 * reserved for it: freeform serves the presence originals.
 * The generic library finds must refuse twin rows exactly as
 * they refuse intro rows, or a place whose original angle
 * was already dealt would deal its twin as if it were a
 * fresh on-the-ground telling (and a corridor serve could
 * take a twin whose row happens to sort first).
 */
function isWovenTwinAngle(angle: string): boolean {
  return angle.endsWith('-woven-v1');
}

/**
 * Short cuts (Nov 12, 2026): a base angle's second LENGTH
 * rides the shelf as angle + ' (short cut)' — the same
 * story, told shorter (routeMode owns the composer's twin
 * machinery; this file keeps its own copies, per the woven
 * discipline above). Unlike woven twins, short cuts are NOT
 * refused here: freeform assigns the version per serve by
 * local density, the same doctrine as route mode ("density
 * sets the cut") — but a twin row is never picked AS an
 * angle by the rotation (the two lengths are one story, so
 * the rotation deals them together; see onStorySettle).
 * (SHORT_CUT_SUFFIX itself is declared above STRONGER_ANGLES —
 * see the TDZ note there.)
 */
function isShortCutAngle(angle: string): boolean {
  return angle.endsWith(SHORT_CUT_SUFFIX);
}

/** The base angle a version rides under: a short cut's base, else the angle itself. */
function baseAngleOf(angle: string): string {
  return isShortCutAngle(angle) ? angle.slice(0, -SHORT_CUT_SUFFIX.length) : angle;
}

/**
 * Heard decay (Dec 7, 2026 — Erik's ruling on the drive
 * diagnostics): a cross-day hearing stops excluding after
 * 45 days. Erik's ruled band was 45–60 days; this constant
 * sits at the band's near edge — retune here, nowhere else.
 * Same-day and next-day exclusion stays absolute by
 * construction: a hearing a day or two old is deep inside
 * the horizon, and only the cross-day hydration reads the
 * horizon at all (this tour's own deliveries join the heard
 * sets directly at their settles and never decay mid-tour).
 * An undated ledger row never decays — decay must not
 * resurrect a telling on a technicality.
 */
const HEARD_DECAY_MS = 45 * 24 * 3600_000;

/**
 * Sound-start lateness reach (Dec 7, 2026 — Erik's ruling on
 * the drive diagnostics): a point story sounding with its
 * anchor farther than this BEHIND the driver is about ground
 * the tour has already left, whatever the telling's length.
 * Priced in metres — the serve radius itself — never in
 * units of the story's own duration: the duration-scaled
 * reach it replaces gave a 185 s telling 5.5 km of "reach"
 * at freeway speed, so a long story was almost incapable of
 * being judged late (the Serra serve, Dec 7, 2026).
 */
const SOUND_START_LATE_REACH_M = 1600;

/**
 * Corridor multiplicity (Nov 25, 2026): a segment's second
 * distinct telling rides the shelf under the SAME place_key
 * with angle 'corridor-<n>' ('corridor-2' first). Family
 * order is the corridor lane's deal order: the base telling
 * first, then ascending n; any non-family candidate angle
 * (the shelf carries none under a segment key) deals last.
 * routeMode owns the same predicate as its corridor CLASS
 * test; this file keeps its own copy, per the discipline of
 * the helpers above.
 */
function isCorridorAngle(angle: string): boolean {
  return angle === 'corridor' || /^corridor-\d+$/.test(angle);
}

function corridorAngleRank(angle: string): number {
  if (!isCorridorAngle(angle)) return Number.MAX_SAFE_INTEGER;
  if (angle === 'corridor') return 0;
  return parseInt(angle.slice('corridor-'.length), 10);
}

/**
 * Freeform's dense line (routeMode's
 * SHORT_CUT_DENSE_FREEFORM_MIN, mirrored): this many
 * canonical library stories inside the serve radius makes
 * the ground the driver is sitting in dense — the short
 * cut serves; below it, the full version carries.
 */
const SHORT_CUT_DENSE_FREEFORM_MIN = 6;
/**
 * Nested-area deferral (Nov 1): neighborhoods carry no polygons
 * in this shell — reverse geocoding returns names, not shapes —
 * so the honest geometry for "still inside the child" is the
 * welcomed child's anchor plus a district-scale radius. 1,200 m
 * is that scale (the curated named-area table's largest district
 * radius, Liberty Station, is 1,250 m). A parent entry inside
 * the radius defers; the welcome matures only once the driver is
 * beyond the radius AND has dwelt in the parent for
 * PARENT_DWELL_MS — genuinely out of the child, still in the
 * parent.
 */
const NESTED_AREA_RADIUS_M = 1200;
const PARENT_DWELL_MS = 75_000;
/**
 * Hosted filler tier (Nov 2, 2026; approved hosted plan, Oct 30):
 * the full hosted pool is ≈600 MB and is never pinned whole. The
 * lane pins a working set of ~14 segments (≈75 MB at library WAV
 * rates for ~2-minute cuts) at tour start and tops up in the
 * background when the ready count drops below 6. Pinning this
 * lane's own working set is the only speculative download the
 * filler lane performs.
 */
const HOSTED_PIN_TARGET = 14;
const HOSTED_TOPUP_BELOW = 6;
/**
 * Filler length cap (Dec 10, 2026 — Erik's ruling from that
 * evening's drive): a silence-filler seat may not take more
 * than ~3 minutes of sounded audio. That night one day-bank
 * telling sounded 352 s — four-fifths of a 14-minute hop —
 * while corridor and landmark lanes never sounded at all.
 * Erik: over five minutes felt long; three minutes is where
 * it starts to feel long and roadside material gets missed.
 * The cap binds the filler seats only (day bank, hosted,
 * legacy); welcome, corridor, and landmark seats are
 * untouched. A bank entry over the cap yields to the day's
 * next entry, and if nothing fits the seat passes to the
 * generic tiers — the entry stays unspent, exactly like an
 * unpinned or fenced one. The measure is estimated SOUNDED
 * seconds from the row's text at the shelf voice's measured
 * rate (the Dec 10 telling: 5,842 chars in 352.4 s ≈ 16.5
 * chars/s), not estimateSpeechDurationS — that estimate is
 * deliberately conservative (13 chars/s, capped at 300) and
 * still prices queue wait exactly as before; the cap is a
 * felt-length rule, so it reads felt length.
 */
export const FILLER_CAP_S = 180;
const FILLER_SOUNDED_CHARS_PER_S = 16.5;
/** Estimated sounded seconds for a filler row's text (the cap's measure). */
export function fillerSoundedSec(text: string): number {
  return text.length / FILLER_SOUNDED_CHARS_PER_S;
}
/**
 * Fit check (Nov 1): the duration estimate for a story that does
 * not exist yet. Live tellings run in the 2–3 minute band (the
 * interim length ceilings), so the floor is the band's short
 * end: the pre-generation gate must stay at least as lenient as
 * judgeStory would be for any in-band telling, or it would skip
 * stories the judge itself would have played. Above the floor,
 * the tour's own median sounded duration rules.
 */
const FIT_DURATION_FLOOR_S = 120;
const QA_FAILSAFE_MS = 150_000;
const QA_GRACE_MS = 45_000;
const STORM_BASE_MS = 90_000;
/** Freeway-speed threshold (the pass-by fix's gate; the ambient bed's road context reads the same constant). */
export const FREEWAY_MPS = 15;
/**
 * Surface driving floor for the pass-by gate (Dec 1, 2026 —
 * the tail-fix batch): a driver plainly driving onward on
 * surface streets — at or above this pace — has genuinely
 * exited a place he crossed, and a pass-by telling is honest
 * about it. Below it is the Nov 5 doctrine's true concern:
 * walking-pace boundary noise, where an "exit" may be a
 * geocoder flap and the arrival welcome stands. The Dec 1
 * drive exposed the gap between the two: a driver who left
 * the freeway and decelerated through 15 m/s to 10.6 m/s
 * inside his destination got neither an arrival telling
 * (judged stale on freeway-era geometry) nor a pass-by (the
 * gate demanded freeway pace from a man on surface streets).
 */
const PASSBY_SURFACE_FLOOR_MPS = 5;
/**
 * Welcome reach ceiling (Erik's ruling, Nov 20, 2026 — gate
 * Item 6b): at freeway pace the duration × speed welcome
 * reach is capped at this distance. The merged reach test
 * (Nov 16, 2026) lets a welcome span its duration at the
 * current speed; at 27 m/s a two-minute welcome "reaches"
 * over 3 km, and the Nov 19 evening drive heard welcomes
 * sound 1,926 m and 2,922 m out — true by the math,
 * non-local to the ear. The ceiling binds ONLY at freeway
 * pace: below the line, duration × speed governs alone, so
 * the deferral doctrine's owed welcome (D12-4: ~1,900 m at
 * 10 m/s behind two long stories — the case Erik's Nov 16
 * correction protected when it removed the flat 1,600 m
 * gate) serves exactly as before. 1,500 m at freeway speed
 * is ~55 s of road: an arrival window, not a preview.
 */
export const WELCOME_REACH_CEILING_M = 1500;

/**
 * Welcome footprint radius (Nov 28, 2026 — Erik's ruling,
 * the welcome-fix batch): neighborhoods carry no polygons in
 * this shell (see NESTED_AREA_RADIUS_M's note), so the honest
 * boundary geometry for a shelf welcome is its anchor plus a
 * district-scale radius — the same 1,200 m the nested-area
 * deferral already uses as "still inside the child". A
 * library welcome is judged by BOUNDARY distance — how far
 * the driver is from the footprint's edge (max(0, dist −
 * radius)) — not by distance to the centroid pin: the Nov 27
 * drive lost all four of its library welcomes to the centroid
 * test while the driver was entering or inside the place
 * (University City died at 1,701 m the second it was offered;
 * Tierrasanta's centroid sits ~3 km south of its SR-52
 * crossing, so no centroid test can ever pass there). The
 * ceiling above still binds the arm where the driver has
 * already left (anchor astern, or the area resolved onward):
 * Erik's Nov 20 law is untouched there.
 */
const WELCOME_FOOTPRINT_RADIUS_M = 1200;
/**
 * Shelf-anchored area resolution (Dec 10, 2026 — Erik's
 * evening drive): the opening resolved to "San Diego" at
 * city grain from his University City apartment, so no UC
 * welcome fitted and only the micro-hello fired. Root
 * cause, verified against the geocoder: reverseArea's
 * neighbourhood comes from Nominatim's address fields, and
 * whether suburb/neighbourhood is present depends on the
 * nearest mapped OSM feature — points inside University
 * City itself (Genesee Ave, 32.845,-117.200) return road +
 * city only, while a few hundred metres away the same
 * query returns suburb "University City". Prior drives
 * resolved UC because the first fix landed on a
 * suburb-tagged feature; tonight it did not. Two cures,
 * in order: (1) a city-grain opening resolution re-resolves
 * as fixes sharpen (bounded retries inside the opener's
 * span) before the floor is handed a city name; (2) if the
 * geocoder stays silent, the shelf's own neighbourhood
 * intro pins answer — the nearest intro place inside the
 * footprint radius, and only when it is unambiguously
 * nearest (the next intro pin at least
 * SHELF_AREA_MARGIN_M farther), so a boundary start is
 * never welcomed into the wrong neighbourhood on pin
 * arithmetic. The margin is what keeps southern University
 * City (Clairemont's pin 1.17 km, UC's 1.76 km) honest:
 * ambiguous ground keeps the city hello rather than
 * guessing. The same fallback answers mid-tour when the
 * geocoder goes silent inside a shelf neighbourhood.
 */
const SHELF_AREA_RADIUS_M = WELCOME_FOOTPRINT_RADIUS_M;
const SHELF_AREA_MARGIN_M = 600;
const OPENING_AREA_RETRIES = 4;
const OPENING_AREA_RETRY_MS = 4_000;

/**
 * The shelf neighbourhood this point stands in, by intro
 * pins alone — or null when no intro pin is inside the
 * footprint radius or the nearest is not unambiguously
 * nearest (see SHELF_AREA_RADIUS_M's note). Pure over the
 * library index so the bench can pin the geometry.
 */
export function shelfNeighborhoodNear(
  index: readonly backend.LibraryIndexEntry[],
  lat: number,
  lng: number,
): string | null {
  const nearestByPlace = new Map<string, { name: string; distM: number }>();
  for (const e of index) {
    if (!INTRO_ANGLES.has(e.angle)) continue;
    const distM = calculateDistance(lat, lng, e.lat, e.lng);
    const held = nearestByPlace.get(e.place_key);
    if (!held || distM < held.distM) {
      nearestByPlace.set(e.place_key, { name: e.place_name, distM });
    }
  }
  const ranked = [...nearestByPlace.values()].sort((a, b) => a.distM - b.distM);
  const best = ranked[0];
  if (!best || best.distM > SHELF_AREA_RADIUS_M) return null;
  const second = ranked[1];
  if (second && second.distM - best.distM < SHELF_AREA_MARGIN_M) return null;
  return best.name;
}

/**
 * Parent-neighborhood fallback (Dec 31, 2026 — Costa Verde):
 * the geocoder named a finer sub-neighborhood with NO shelf
 * rows at all, while the parent neighborhood's full intro sat
 * ~1 km away and the welcome died live-or-nothing under a
 * tripped quota breaker. When the exact name misses the shelf
 * entirely, the nearest intro pin inside a wider radius
 * answers — the served label names the parent honestly, the
 * welcome subject stays the geocoded area. Wider than
 * shelfNeighborhoodNear (which resolves unnamed ground and
 * must not guess); here the ground IS named, only the shelf
 * is missing, so the nearest parent intro beats a greet clip.
 */
const PARENT_SHELF_RADIUS_M = 3200;
const PARENT_SHELF_MARGIN_M = 300;
export function parentShelfNeighborhoodNear(
  index: readonly backend.LibraryIndexEntry[],
  lat: number,
  lng: number,
  excludeName?: string,
): { name: string; distM: number } | null {
  const nearestByPlace = new Map<string, { name: string; distM: number }>();
  for (const e of index) {
    if (!INTRO_ANGLES.has(e.angle)) continue;
    if (excludeName && e.place_name.toLowerCase() === excludeName.toLowerCase()) continue;
    const distM = calculateDistance(lat, lng, e.lat, e.lng);
    const held = nearestByPlace.get(e.place_key);
    if (!held || distM < held.distM) {
      nearestByPlace.set(e.place_key, { name: e.place_name, distM });
    }
  }
  const ranked = [...nearestByPlace.values()].sort((a, b) => a.distM - b.distM);
  const best = ranked[0];
  if (!best || best.distM > PARENT_SHELF_RADIUS_M) return null;
  const second = ranked[1];
  if (second && second.distM - best.distM < PARENT_SHELF_MARGIN_M) return null;
  return best;
}
/**
 * Welcome judge speed floor for a tour whose first welcome
 * has not yet sounded (Nov 28, 2026): the reach test prices a
 * telling by the speed the driver will actually cover ground
 * at, and an instantaneous GPS read at a standing start is
 * ≈0 — on Nov 27 the University City opening welcome was
 * judged 14 s after the tap, at a standstill, and died with
 * a ~0 m window. Until the first welcome sounds, the judge's
 * speed never falls below this surface-crawl floor (5 m/s
 * ≈ 18 km/h); after it, the smoothed speed stands on its
 * own with the historical 0.5 m/s floor. The smoothing
 * itself (welcomeJudgeSpeedMps) is the recent median / path
 * speed over the position trail, so a merge dip or a single
 * dropped fix cannot zero the window either.
 */
const WELCOME_JUDGE_FLOOR_MPS = 5;
const WELCOME_JUDGE_WINDOW_MS = 45_000;

/**
 * The walking regime (Nov 24, 2026 — Erik's ruling, after the
 * University City walk, session cb6695f4): freeform's serving
 * judge is speed-scaled — reach and horizon are duration ×
 * speed — so at a walker's ~1.4 m/s the reachable window
 * collapses to tens of meters and every anchored story judges
 * out-of-window while fillers backfill. The shelf where he
 * stood held 21 rows within a kilometer; he heard none of
 * them. Below surface pace there was no regime at all:
 * modeName() is an instantaneous speed readout, not a
 * sustained state. This regime is that state.
 *
 * Detection is a movement pattern, never a single fix and
 * never the declared ride mode (a passenger in a car is at
 * car speed; the declaration alone forces nothing): entry
 * needs a 90 s evidence window spanning ≥40 s whose moving
 * samples (≥0.4 m/s) number ≥6 with a median inside the
 * walking band [0.5, 2.2] m/s, ≥60 m of accumulated path,
 * and NO sample above 3.2 m/s anywhere in the window (a car
 * pulling away vetoes the window outright). Exit is fast by
 * design: a 20 s window with ≥60 m of path and a ≥3.0 m/s
 * median is a car, whatever came before. Standing still is
 * neither: stillness files no moving samples, accumulates no
 * path, and so can neither enter (a stopped car never enters)
 * nor exit (a walker who stops is still walking).
 */
export const WALKING_RING_RADII_M = [400, 800, 1600, 3200];
/**
 * Ring radii: 400 m is the immediate ground (~5 min on foot);
 * 800 doubles it; 1,600 m is this codebase's own driving
 * discovery radius (the serve cycle's standing constant, so
 * the third ring reuses the car's horizon); 3,200 m is twice
 * that — the widest ground a telling can still be about
 * where the walker stands. The Nov 24 welcome anchor (a
 * neighborhood centroid 1,504 m from a walker inside the
 * neighborhood) sits inside the third ring.
 */
const WALKING_BAND_MIN_MPS = 0.5;
const WALKING_BAND_MAX_MPS = 2.2;
const WALKING_SAMPLE_MOVING_MPS = 0.4;
const WALKING_ENTER_WINDOW_MS = 90_000;
const WALKING_ENTER_MIN_SPAN_MS = 40_000;
const WALKING_ENTER_MIN_PATH_M = 60;
const WALKING_ENTER_MIN_MOVING = 6;
const WALKING_VETO_MPS = 3.2;
const WALKING_EXIT_WINDOW_MS = 20_000;
const WALKING_EXIT_MIN_PATH_M = 60;
const WALKING_EXIT_MEDIAN_MPS = 3.0;
/**
 * Welcome presence bound in the regime: a welcome serves
 * because the walker is IN the area, judged by distance to
 * its anchor — never by speed-scaled arrival time. 1,600 m
 * is the discovery radius: a welcome whose anchor lies
 * inside the ground the tour is already looking at is a
 * presence, not a preview.
 */
const WALKING_WELCOME_BOUND_M = 1600;
/** How long an all-rings-empty verdict stays fresh for the filler gate. */
const WALKING_RINGS_EMPTY_FRESH_MS = 60_000;

interface BufferedText {
  subject: string;
  text: string;
  /** Hash angle of the bank-time write-back row. */
  angle?: string;
  generatedAt: number;
  candidate: facts.Candidate;
  /** Text-generation duration at prefetch time (P1: story_timing). */
  fetchMs?: number | null;
  /** Lead fact captured at prefetch generation (P3: thread feed). */
  signatureFact?: string | null;
}

/** One delivered telling, reduced for the tour thread (P3). */
interface ThreadEntry {
  subject: string;
  angle: string | null;
  signatureFact: string | null;
}

interface FillerEntry {
  placeKey: string;
  title: string;
  audioPath: string;
  /** Hosted segments only: duration estimated from the row's text. */
  durationSec?: number;
  /**
   * Estimated sounded seconds (fillerSoundedSec over the
   * row's text) — the FILLER_CAP_S measure, judged at load.
   * Absent only when the row carried no text; the seat then
   * reads the entry as fitting (no evidence of length is
   * not evidence of excess — the pools' rows all carry text
   * in production).
   */
  capSec?: number;
}

/** A day-bank filler entry (Dec 6, 2026): a FillerEntry with its telling's angle — the bank's spent discipline is per telling, not per place. */
interface DayBankFillerEntry extends FillerEntry {
  angle: string;
  /**
   * The composed On This Day frame for this telling (Dec 8,
   * 2026; form ruled Dec 10, 2026): registry data only,
   * spoken ahead of the telling when it seats, always
   * opening by naming the beat and the subjects ("On this
   * day in {year} — the story of {place}."). Computed at
   * load (dayBankFrameText); never null, so a bank serve is
   * never anonymous (the bank-framing cure).
   */
  frameText: string;
  /**
   * The row's verbatim text and its own ground (Dec 8, 2026 —
   * the bank heard fix): retained so a sounded bank settle can
   * file into the cross-day heard ledger in exactly the form
   * an ordinary story's hearing takes (the recordHeard call in
   * the bank settle). Before this, the entry carried neither,
   * so the settle could not have filed even if it tried.
   */
  storyText: string;
  lat: number;
  lng: number;
}

export class Tour {
  private clock: Clock;
  private seams: NetSeams;
  readonly player: Player;
  /** Warmed greeting/opener clip object URLs (see TourDeps.clipUrls). */
  readonly clipUrls: Map<string, string>;

  phase: 'idle' | 'active' | 'ended' = 'idle';
  private sessionId = '';
  /**
   * Emit seal (Nov 6, 2026 — field fix, lane A): once the
   * tour's session_end has filed, the tour is mute forever.
   * In-flight generation/serve work may still resolve after
   * endTour (a slow welcome generation was caught filing a
   * generation_attempt 33 s after its tour's session_end on
   * Erik's Nov 6 drive), but nothing it does may file another
   * event under the dead session. The seal is the choke-point
   * invariant: emit() itself refuses, so every present and
   * future emit path — including the Gemini telemetry sink,
   * which routes through this emit — is covered. A fresh
   * start() on the instance unseals for the new session.
   */
  private emitSealed = false;
  private userKey = '';
  private tourStartAt = 0;
  private resumeStart = false;

  private position: Position | null = null;
  private area: facts.AreaContext = { neighborhood: null, city: null, road: null };
  private areaResolvedAt: Position | null = null;

  // Opening (§1)
  private opening: OpeningState = 'idle';
  private debt = new Set<string>();
  private greetingItem: AudibleItem | null = null;
  private openerPrimaryClipId: string | null = null;
  private openerExtensionUsed = false;
  private backstopTimer: unknown = null;

  // Intro forms (Nov 11, 2026): the opener is a FORM picked at
  // greeting settle, not a clip picked at the tap. The greeting
  // axis is decided at start (the greeting is the first sound);
  // the form and the hook race resolve over the greeting's
  // ~4.5 s. Every form degrades rung-by-rung to the plain path;
  // the fields below are that machinery's state. (The callback
  // form that once preempted the pick was killed Nov 16, 2026 —
  // every start is fresh.)
  private greetingAxis: GreetingAxis = 'standard';
  private daypartToday: Daypart | null = null;
  private introFormDecided = false;
  private prevStartAtMs: number | null = null;
  private hookState: 'idle' | 'pending' | 'ready' | 'failed' | 'discarded' = 'idle';
  private hookText: string | null = null;
  private hookCommissioned = false;
  private hookWaiterTimer: unknown = null;
  private hookFallbackClip: OpenerClip | null = null;

  // Planned silence, freeform lane (Nov 11, 2026, R1-limited):
  // post-story corridor beats only — the marker the filler lane
  // reads as spoken-for, the per-tour count (≤3), and the last
  // seam's time (beats never cluster).
  private plannedSilenceUntil = 0;
  private plannedSilenceCount = 0;
  private lastPlannedSilenceAt = 0;
  private welcomeState: 'none' | 'warming' | 'ready' | 'handed' | 'settled' = 'none';
  private pendingWelcome: AudibleItem | null = null;

  // Neighborhood welcomes (O14/O15)
  private welcomed = new Set<string>();
  private lastWelcomeSoundedAt = 0;
  private lastWelcomeWasMicro = false;
  private quotaDeadLogged = false;
  /**
   * The owed WELCOME record. `entry` marks an obligation born at
   * an area ENTRY (trackNeighborhood, or a matured deferral): the
   * one-orientation-slot rule discharges that kind when an `area:`
   * story sounds first. The opening welcome's failure-retry is
   * NOT entry-born — O15's owed first hello is senior to the slot.
   */
  private owedWelcome: {
    name: string;
    retryAt: number;
    entry: boolean;
    /**
     * The entry fix (Nov 7): the position at which this
     * obligation's area was resolved. Carried through generation
     * and stamped onto the live welcome item (entryAnchor) so
     * its telemetry pairs the entry moment with the
     * generation-time anchor.
     */
    entryPos?: { lat: number; lng: number };
    /**
     * Live-refit re-arm (Dec 1, 2026 — the tail-fix batch): the
     * shelf telling for this area was judged stale while the
     * driver was INSIDE the place at surface pace (onStorySettle
     * outcome (b2)) — its centroid geometry can only worsen as
     * he crosses, so the re-armed serve skips the shelf and
     * generates live, anchored where he actually is, the one
     * arrival form the judge prices fairly from inside. The
     * flag is spent on that one serve: the record the serve's
     * own settle writes carries no flag forward.
     */
    refitLive?: boolean;
  } | null = null;
  private welcomeServing = false;
  /**
   * Orientation ledger (Nov 1): areas whose one orientation slot
   * for this pass is spent — by a sounded WELCOME or a sounded
   * generic `area:` story, whichever reached the listener first
   * (area key → sounded-at ms). Re-opened on each fresh entry in
   * trackNeighborhood. Tour-local: the cross-day heard rules and
   * the P3 thread exclusion are untouched by it.
   */
  private orientationSpent = new Map<string, number>();
  /**
   * Places whose orientation SOUNDED this tour, on either
   * surface — a welcome (`welcome:`) or a generic area story
   * (`area:`) — keyed by lowercased place name (Nov 20, 2026,
   * Erik's ruling — gate Item 7a). orientationSpent is
   * per-pass: trackNeighborhood deletes its entry on every
   * fresh area entry, so a place oriented on one pass could
   * be oriented AGAIN by the other surface minutes later
   * (the Nov 19 evening drive: welcome:bay ho sounded, then
   * a live-generated area:bay ho ~4 min later after a
   * re-entry re-opened the slot). This set is tour-scoped
   * and never cleared mid-drive: once a place's orientation
   * has sounded, neither surface serves it again this drive.
   * Written only at sounded settles in onStorySettle, beside
   * the orientationSpent writes; read by serveAreaStory,
   * serveOwedWelcome, and judgeStory's orientation-spent
   * discharge.
   */
  private orientationServed = new Set<string>();
  /**
   * Nested-area deferral (Nov 1): the most recent ENTRY welcome's
   * anchor (a sounded mid-tour welcome — the opening welcome
   * never anchors; see trackNeighborhood), and a parent-area
   * welcome deferred because its entry fell inside that anchor's
   * footprint. Tour-local throughout: nothing here ever touches
   * the cross-day heard set.
   */
  private entryWelcomeAnchor: { name: string; lat: number; lng: number } | null = null;
  private deferredWelcome: {
    name: string;
    since: number;
    /** The entry fix at the deferral's creation (Nov 7) — the parent area was resolved at this position. */
    entryPos?: { lat: number; lng: number };
  } | null = null;
  /** An owed WELCOME has been generated and offered; it re-arms only when that item settles. */
  private welcomeOffered = false;
  /**
   * The owed WELCOME currently offered to the player (Nov 5):
   * its area name + item, recorded at offer time so the pass-by
   * conversion's queue checkpoint can find the waiting item
   * when the area resolves onward. Cleared when that item
   * settles — any settle: sounded, dropped, deferred, or
   * silently withdrawn. (The OPENING welcome never lands here:
   * it hands over as pendingWelcome, a different mechanism.)
   */
  private offeredWelcome: { name: string; item: AudibleItem } | null = null;
  /**
   * Fact packs of live owed welcomes, by welcome subject
   * (Nov 5): a pass-by conversion re-rolls the SAME pack the
   * arrival text was written from — the same facts, re-framed,
   * no second fact spend. Written when the owed generation
   * produces its item; deleted on the item's settle.
   */
  private welcomePacks = new Map<string, facts.FactPack>();
  /**
   * Fold-in salvage (Nov 5): when a pass-by conversion fails,
   * the exited area's lead fact banks here and the NEXT
   * generated welcome carries it as a single "just passed"
   * line — the place's only mention on that drive, spent on
   * use (see buildWelcomeItem). One banked pass at a time: the
   * first unspoken one is the debt.
   */
  private passbySalvage: { name: string; fact: string } | null = null;
  /**
   * Whether any welcome has SOUNDED this tour (Nov 28, 2026):
   * the welcome judge's speed floor (WELCOME_JUDGE_FLOOR_MPS)
   * stands only until the first welcome sounds — the opening
   * phase is where a standing start can zero the reach window.
   */
  private welcomeSoundedThisTour = false;
  /**
   * Stale-conversion watch (Nov 28, 2026): a shelf welcome
   * judged stale while its driver was already beyond the
   * footprint (anchor astern) but the area had not yet
   * resolved onward below the pass-by gate's terms — the
   * place is NOT spent (see onStorySettle), and when the area
   * next resolves onward at driving pace, trackNeighborhood
   * fires the pass-by conversion from this record, the same
   * rescue the live lane's checkpoint 3 performs. Any area
   * change consumes the watch, fired or lapsed. One watch at
   * a time: a newer stale welcome replaces an older record,
   * as with the fold-in salvage's one-debt discipline.
   */
  private staleConversionWatch: {
    name: string;
    entryPos?: { lat: number; lng: number };
  } | null = null;
  /**
   * A stale-welcome pass-by conversion is being generated
   * (Dec 1, 2026): convertStaleWelcome builds asynchronously,
   * and during the build no welcome is yet offered — the
   * post-settle re-evaluation (reevaluateCurrentAreaWelcome)
   * reads this count and stands down, so a conversion in
   * flight is never raced by a second welcome's serve. The
   * conversion item's own settle re-evaluates when it lands.
   */
  private welcomeConversionInFlight = 0;

  // Telling ledger (§3)
  private inflight = new Set<string>();
  /**
   * Drop-spot context markers: a story dropped at dequeue for
   * stale-age / stale-behind / out-of-reach failed a deterministic
   * function of (anchor, position, heading, speed, age) — at the
   * same context it would fail again with certainty, and the
   * settle→cycle→serve→drop loop is pure microtask spin. The
   * subject therefore rests until the driver has genuinely moved
   * (≥ 250 m). An attempts-exhausted (playback-failure) drop rests
   * on the same memo (Nov 1 follow-on): not a freshness judgment,
   * but the unrested re-serve loop it prevents is the same spin,
   * and the rest is what lets a transient failure recover only
   * after the driver has moved on. This is serve-context
   * memoization, NOT a telling rule: nothing is told, consumed,
   * or spent (Q12/Q13 intact), and displacement settles never
   * rest a subject.
   */
  private judgeDropSpots = new Map<string, { lat: number; lng: number }>();
  private toldCount = new Map<string, number>();
  /**
   * Tale lockout (Dec 2, 2026): tale id -> label for every tale
   * TOLD (sounded) this tour, from the registry
   * (src/data/storyTales.ts via ./taleLockout). Once a tale has
   * sounded, no lane may serve another row carrying it in this
   * same tour — the lanes used to keep separate books, which is
   * how the corridor lane's Chicano Park telling and the live
   * Barrio Logan welcome retold it back to back on Erik's Dec 2
   * drive home. Per-tour only: cross-day heard logic is untouched.
   */
  private toldTales = new Map<string, string>();
  /**
   * Corridor segments whose whole family carries told tales —
   * stood down for the rest of the tour (checked in the winner
   * loop beside corridorConsumed, filed once per segment).
   */
  private corridorTaleLockedOut = new Set<string>();
  private dealtAngles = new Map<string, Set<string>>();
  private retellUsed = new Set<string>();
  private corridorConsumed = new Set<string>();
  private corridorEligible = new Set<string>();
  private lastStoryItem: AudibleItem | null = null;
  private lastSubject: string | null = null;
  /**
   * Portal-or-nothing (Erik's ruling, Nov 14, 2026; widened
   * Dec 13, 2026 to every low-imagability subject while
   * driving — imagability.ts): when a portal-licensed story
   * commits, the stronger story it portals into is owed the
   * very next story slot. The obligation is set at the
   * subject's commit, discharged by servePortalTarget while
   * the subject sounds, and dies with the subject's settle
   * if it was never discharged. Singular by design: while a
   * portal is mid-flight, no second portal subject commits.
   */
  private portalObligation: { subject: string; targetKey: string; targetAngle: string } | null =
    null;
  /**
   * The committed portal payload, once offered into the
   * waiting slot (Dec 13, 2026). Discharge used to erase the
   * obligation at the offer, leaving the payload waiter an
   * ordinary story mayDisplace could hand to a priority
   * corridor newcomer — the Dec 13 field case exactly (Ada
   * Hunt House sounded, its Famosa payload was displaced-
   * priority by the I-8 corridor story, the justification
   * never played). This record is the payload's protection:
   * mayDisplace refuses every newcomer against it, and it
   * clears only when the payload itself sounds or settles
   * (a genuine expiry — the dequeue judge — still kills it,
   * as it kills a protected corridor waiter).
   */
  private portalPayloadWaiter: {
    subject: string;
    targetKey: string;
    targetAngle: string;
    itemId: string;
  } | null = null;
  // House-commit cap state (Dec 13, 2026 — see
  // HOUSE_COMMIT_WINDOW_MS): non-exception house commits this
  // tour, when the last one committed, and non-house story
  // commits since. Counted at commitment (onStoryCommitted),
  // dropped commits included — churn must not reset the cap.
  private houseCommitsThisTour = 0;
  private lastHouseCommitAt = 0;
  private nonHouseCommitsSinceHouse = 0;
  /**
   * Corridor-pending (Erik's ruling, Nov 15, 2026 — the
   * speed-regime priority that absorbs corridor fix 3;
   * re-keyed to road class Nov 20, 2026, gate Item 1): ONE
   * retained corridor item, held when its freeway-pace offer
   * lands 'buffer' behind a waiter it may not displace. At the
   * next story transition it is promoted into the waiting slot
   * ahead of uncommitted Tier-1 pendings — but only while the
   * driver is still on its segment; otherwise it is dropped
   * (corridor_pending_dropped) and the segment's claim is
   * released. Freeway pace is the road's verdict now (see
   * freewayPace): a segment match at any speed, or the
   * speedometer at FREEWAY_MPS. Off every segment and below
   * the line nothing is ever retained: the historical
   * buffer-and-retry behavior is untouched.
   *
   * Survival grace (Dec 2, 2026 — Erik's ruling after the
   * Dec 2 drive lost five pendings at segment-exit behind
   * 83–121 s soundings): segment-exit no longer kills on the
   * boundary fix itself. When the driver crosses the exit
   * while a long item holds the channel, the pending SURVIVES
   * while the road honestly continues — the fix still matches
   * a segment on the same freeway and direction — and the
   * overshoot past its own exit stays within the dequeue
   * judge's own 450 m bound (judgeStory), so survival never
   * keeps alive an item the judge would certainly kill. The
   * first fix inside the grace files corridor_pending_survived
   * (once per pending; `survived` records it). Leaving the
   * highway entirely, or running past the bound, drops the
   * item 'segment-exit' exactly as before. The one test is
   * corridorPendingSegmentExit, read by both judgment sites.
   */
  private corridorPending: {
    segment: CorridorSegment;
    item: AudibleItem;
    survived: boolean;
  } | null = null;
  /**
   * Offset seating rule (Nov 25, 2026 — the corridor arm's
   * flagged prerequisite, Erik's ruling: build it before the
   * publish): the ground this tour has already narrated. When
   * a corridor telling SOUNDS, or drops stale after commitment
   * (the settle path's consumption conditions), its segment's
   * span joins this covered set; any other segment whose span
   * intersects covered ground on the same freeway+direction
   * stands down for the rest of the tour — a parent and its
   * offset twin never both narrate their shared stretch in one
   * drive. Per-tour, in-memory only: nothing is persisted, and
   * a mid-tour history clear (forgetCrossDayHeard) deliberately
   * does NOT touch it — clearing history must not resurrect
   * ground this drive has already told.
   */
  private corridorCovered: CorridorSegment[] = [];
  /**
   * Segments stood down by covered ground this tour, mapped to
   * the segment whose telling covered them. The stand-down
   * files corridor_suppressed_covered exactly once per segment
   * (its first suppression), so field sessions can show why a
   * stretch stayed silent without a per-tick event flood.
   */
  private corridorStoodDown = new Map<string, string>();
  /**
   * Segments whose serve found NO banked row in the library
   * index this tour (Nov 28, 2026): the family-empty return in
   * serveCorridor used to be silent, which is why the Nov 27
   * drive's second tour — 6.5 min of highway driving with zero
   * corridor offers — was unexplained in its own telemetry.
   * corridor_no_banked_row now files exactly once per segment
   * per tour, mirroring corridor_suppressed_covered's
   * once-per-segment discipline.
   */
  private corridorNoRowFiled = new Set<string>();
  /**
   * Walking regime (Nov 24, 2026): the position-sample trail
   * the detection reads (bounded to the evidence window plus
   * slack), the regime flag itself, and the all-rings-empty
   * verdict the filler gate reads — the clock time the last
   * regime serve cycle exhausted every ring without finding
   * unserved servable material (0 = no standing verdict:
   * material found, regime off, or no cycle yet).
   */
  private posSamples: { lat: number; lng: number; at: number; speedMps: number }[] = [];
  private walkingRegime = false;
  private walkingRingsEmptyAt = 0;
  /**
   * The tour thread (P3 salvage): this tour's DELIVERED tellings in
   * hearing order, reduced to subject + angle + signature fact —
   * the prompt feed that lets generation connect and contrast
   * instead of generating each story amnesic. Delivered only, by
   * construction: entries are appended at sounded settles.
   */
  private thread: ThreadEntry[] = [];
  /**
   * The cross-day heard ledger (P4 salvage): place keys of every
   * topic this device has been told on previous days, hydrated at
   * tour start from the backend's heard_stories via the (previously
   * dead) fetchHeardTopics seam, and merged with this tour's own
   * delivered subjects as they settle. Erik ruled this salvage of
   * A's existing heard-topics filter, NOT the shelved v15
   * selection-engine memory (no pacing, no sequencing — a filter).
   */
  private heardTopics = new Set<string>();
  /**
   * The same ledger projected to verbatim story texts — the
   * only (place, angle)-identifying evidence it holds, and the
   * corridor lane's rotation key (Nov 25, 2026): two tellings
   * of one segment share a place key, so the place-keyed set
   * above cannot tell them apart; their texts can. Hydrated
   * beside heardTopics; route mode has always derived its
   * heard keys from this same projection.
   */
  private heardStoryTexts = new Set<string>();
  /**
   * The cross-day ledger projected to (place, base angle) —
   * the angle-level block (Dec 7, 2026, Erik's ruling on the
   * drive diagnostics): hearing one angle of a place blocks
   * THAT angle on later drives, not the whole place. Derived
   * per place from heardStoryTexts matched against the
   * shelf's own rows (the ledger's only (place, angle)-
   * identifying evidence is the verbatim text), unified by
   * base angle — hearing either length of a story marks the
   * story, per the Nov 12 heard unification. Derivation is
   * lazy and memoized per place (heardAngleDerivations); a
   * place not yet derived judges by the place-level set,
   * exactly the pre-ruling behaviour.
   */
  private crossDayHeardAngles = new Set<string>();
  private heardAngleDerivations = new Map<string, Promise<void>>();
  /**
   * Places whose derivation actually matched at least one
   * angle. Only a derived place judges at angle level: a
   * ledger entry that names a place but matches no angle (a
   * topics-only ledger, or a text that has since drifted)
   * keeps the conservative place-level block rather than
   * silently freeing every angle.
   */
  private heardAnglesDerived = new Set<string>();
  /** True once loadHeardTopics has landed (either read path). */
  private heardLedgerHydrated = false;

  // Settle/lateness stamps (P1 salvage): commit-time context and
  // sound-start truth per story item, joined at settle to file A's
  // story_playback geometry + story_timing. Bounded by settle —
  // every committed story's stamps are deleted at its settle.
  private commitStamps = new Map<
    string,
    { at: number; horizonS: number; distanceM: number | null }
  >();
  private soundStamps = new Map<string, { at: number; queueS: number; toldLate: boolean }>();
  private lastSoundedSettleAt: number | null = null;
  private firstServeFiled = false;

  // Serve machinery (§4)
  private libraryIndex: backend.LibraryIndexEntry[] = [];
  // Geo-fence (Dec 2, 2026): the verdict for the driver's
  // current ground, computed on demand from the latest position
  // and the resolved area — see core/geoFence.ts for the test.
  // 'outside' bars every home-region ('san-diego'-tagged) row
  // from serving, in every lane; 'unknown' fails open.
  private geoVerdict(): GeoFenceVerdict {
    return geoFenceVerdict({
      lat: this.position?.lat ?? null,
      lng: this.position?.lng ?? null,
      city: this.area.city,
    });
  }

  /** True while the driver is confidently outside the home region. */
  private geoFenced(): boolean {
    return this.geoVerdict() === 'outside';
  }

  /** True when the geo-fence bars this library index entry from serving now. */
  private entryGeoFenced(e: backend.LibraryIndexEntry): boolean {
    return rowFencedByGeoFence(e.place_key, e.angle, this.geoVerdict());
  }
  private cycling = false;
  private cycleAgain = false;
  private buffer = new Map<string, BufferedText>();
  /** Live generations that missed the queue-head deadline and
   * are still in flight; banked to buffer on landing. */
  private pendingLive = new Map<string, Promise<void>>();
  private fetchSamples: number[] = [];
  private synthSamples: number[] = [];
  private durationSamples: number[] = [];
  private lastCyclePos: Position | null = null;
  // Current-events pool (v16.2 Slice 2, Nov 16, 2026): ranked,
  // freshness-verified eat/drink/do candidates near the driver,
  // refreshed off the serve cycle by refreshEventPool. It is
  // contextual color + candidate supply; since Slice 4 the
  // solicited-suggestion channel composes its answers from it
  // (submitSuggestionAsk) — story serving still never reads it,
  // so an empty or stale pool changes no story behavior.
  private eventPool: currentEvents.EventCandidate[] = [];
  private eventPoolAt = 0;
  private eventPoolPos: { lat: number; lng: number } | null = null;
  private objectUrls = new Map<string, string>();

  // Economies (§5)
  private stormUntil = 0;
  private stormTrips = 0;
  private lastStormTripAt = 0;
  // Synthesis stand-down: the tour-side economy for resolve-path
  // failures (failKind 'synthesis'). Kept separate from the E3
  // playback storm on purpose (P13): a TTS outage must not tax
  // banked playback, and a playback storm must not tax synthesis.
  private synthFailStreak = 0;
  private synthStandDownUntil = 0;
  private synthStandDownTrips = 0;

  // Q&A (§6)
  private qaPhase: TourView['qaPhase'] = 'idle';
  private qaFailsafe: unknown = null;
  private qaGrace: unknown = null;

  // Solicited suggestions (v16.2 Slice 4): a channel beside
  // Q&A, not inside it — its own phase (one spoken interruption
  // at a time is enforced across both), its own two-pick cap,
  // and a pending pick awaiting the listener's outcome. The
  // declared-mode dep is the gate (see TourDeps).
  private declaredModeFn: (() => TourMode | null) | null = null;
  private suggestionPhase: 'idle' | 'answering' = 'idle';
  private suggestionPicksUsed = 0;
  private suggestedPlaceIds = new Set<string>();
  private pendingSuggestion: {
    placeId: string;
    name: string;
    kind: string;
    intent: SuggestionIntent;
    source: 'solicited' | 'proposed';
    /** Which proposal flavor offered it (Slice 6); 'place' for every solicited pick. */
    flavor: ProposalFlavor;
  } | null = null;

  // Unsolicited proposals (v16.2 Slice 5): the seam engine
  // beside the solicited channel, behind the SAME declared-
  // mode gate. Selection and speech are different boundaries
  // (proposals.ts): a pick composed at one story boundary is
  // armed here and spoken at the next, after the seam judge
  // and the speak-time freshness re-judgment both pass.
  // proposalsUsed counts SPOKEN proposals only — the cap's
  // unit; a dropped or suppressed selection never spends it.
  // Slice 6 adds the second flavor to the armed slot: a
  // place-memory callback (placeMemory.ts), armed only when
  // the pool composes no pick (the priority rule) and spoken
  // under the same judges, with its own heard re-judgment.
  private proposalsUsed = 0;
  private proposalPlaceIds = new Set<string>();
  private armedProposal:
    | { flavor: 'place'; pick: SuggestionPick }
    | { flavor: 'place-memory'; callback: CallbackCandidate }
    | null = null;
  /** The drive-record supply for the callback flavor (Slice 6); null = flavor off. */
  private placeMemoryRecordsFn: (() => RouteDriveRecord[]) | null = null;


  private tickTimer: unknown = null;

  // Filler lane (§7)
  private fillerPool: FillerEntry[] = [];
  private fillerOrder: FillerEntry[] = [];
  private fillerSpent = new Set<string>();
  private fillerReady = false;
  // Hosted tier (Nov 2): segments in shuffled serve order, plus
  // the set of audio paths CONFIRMED on-device. A hosted segment
  // may fire only while its path is in hostedPinned; spent
  // discipline is the shared fillerSpent set, as with legacy.
  private hostedOrder: FillerEntry[] = [];
  private hostedPinned = new Set<string>();
  private hostedPinning = false;
  // The day-of-year bank (Dec 6, 2026): today's bank
  // tellings (at most two), in bank rank order, with their
  // own spent set (per telling) and the cache-confirmed
  // pin set, on the hosted tier's discipline. The bank
  // fires ahead of the generic tiers in the filler lane —
  // it is today-specific — and stands down for the tour
  // once a ground anniversary has served at its own
  // ground (groundDateServedToday: the ground serve IS
  // the day's date beat; the precedence from the
  // citywide design).
  private dayBankOrder: DayBankFillerEntry[] = [];
  private dayBankSpent = new Set<string>();
  private dayBankPinned = new Set<string>();
  private groundDateServedToday = false;
  // The bank seat's arming (Dec 8, 2026 — the drive-fixes
  // build): the bank fires only AFTER the opening welcome /
  // local opener has sounded — never into a tour's first
  // silence ahead of its own hello (the Dec 8 first serve).
  // Any sounded story arms it; the welcome is a story.
  private bankSeatArmed = false;
  // The opening welcome attempt's bookkeeping (Dec 8, 2026):
  // when the attempt began, whether it has resolved (any
  // outcome — served, floored, helloed, or owed), and the
  // item it handed over. The first-slot corridor guard reads
  // the resolution; the floor's dequeue jurisdiction reads
  // the item id.
  private openingWelcomeAttemptAt = 0;
  private openingWelcomeResolved = false;
  private openingWelcomeItemId: string | null = null;
  // The first-slot guard's engagement stamp (Dec 8, 2026):
  // when the corridor lane first reached the guard with the
  // attempt unresolved — the backstop deadline runs from
  // here, not from the attempt's start.
  private firstSlotGuardEngagedAt = 0;
  // Opposite-direction suppression filings (Dec 8, 2026):
  // once per segment per tour, like the lane's other
  // standing-down markers.
  private corridorOpposingFiled = new Set<string>();
  // Junction rows already served this tour (Dec 8, 2026).
  private junctionServed = new Set<string>();
  // Register demotion (Dec 8, 2026): register-class serves
  // this tour (the cap is one), and the lazily computed
  // register-class place-key set over the standing index.
  private registerServesThisTour = 0;
  // Spliced-audio cap (Dec 30, 2026 — Erik approved; see
  // splicedAudio.ts): spliced-audio tellings
  // (landmark_archival* / landmark_ambient*, both stems
  // combined) SOUNDED this tour — the cap is one surprise
  // per tour. Counted at the sounded settle, not at commit:
  // a surprise displaced or dropped unsounded has not
  // sounded, so the tour keeps its one; the in-hand gate
  // (splicedAudioCapSpent) is what stops a second from
  // queueing behind the first while it waits.
  private splicedServesThisTour = 0;
  // Leading-question ration (Dec 31, 2026 — Erik approved;
  // see leadingQuestion.ts): landmark_leading_question*
  // tellings SOUNDED this tour — the ration is two quiz
  // opens per tour, never adjacent. Counted at the sounded
  // settle, not at commit: a quiz open displaced or
  // dropped unsounded has not sounded, so the tour keeps
  // its ration; the in-hand gate (leadingQuestionSeatOk)
  // stops a second from queueing behind the first and a
  // third from queueing at all. lastSoundedStoryWasLeading
  // is the adjacency memory: bridges/filler between
  // stories are tissue, not tellings, so only a sounded
  // STORY (or a sounded day-bank telling) resets it.
  private leadingServesThisTour = 0;
  private lastSoundedStoryWasLeading = false;
  private registerClassCache: { index: backend.LibraryIndexEntry[]; keys: Set<string> } | null =
    null;
  // Shelf-signals cache (Dec 13, 2026): per-place angles +
  // topics over the standing index and the tags registry,
  // built once per index identity (the register cache's
  // discipline) so imagability/portal judgments never rescan
  // the shelf per candidate.
  private shelfSignalsCache: {
    index: backend.LibraryIndexEntry[];
    byKey: Map<string, { shelfAngles: string[]; topics: string[] }>;
  } | null = null;
  // Colour commentary lane (B·Miles only, Oct 29, 2026): pre-rendered
  // bank, conservative caps, yields instantly to any committed story.
  private commentarySpent = new Set<string>();
  private commentaryReady = false;
  private commentaryStoodDown = false; // bucket kill-switch (config.json)
  private commentaryItem: AudibleItem | null = null;
  private lastCommentaryAt = Number.NEGATIVE_INFINITY;
  private firstStoryCompletedAt: number | null = null;
  private lastStoryCompletedAt = 0;
  private silenceMs = 0;
  // Dec 31, 2026 drive fixes: silence budget + filler ration +
  // welcome audio-failure spend (see fillerTick/onStorySettle).
  private gapMs = 0;
  private lastGapServeAt = 0;
  private widenedServeInFlight = false;
  private fillersSinceStory = 0;
  private orientedNeighborhoods = new Set<string>();
  private bridgeSpentNeighborhoods = new Set<string>();
  private openerQueuedFor = new Set<string>();
  private welcomeAudioFailures = new Map<string, number>();
  private lastTickAt = 0;
  private chainCount = 0;
  private lastBridgeSlug: string | null = null;
  private pairOutstanding = false;
  private laneStoodDown = false;
  private stallSessionUsed = new Set<string>();
  private warming = new Set<string>();
  private liveWriteBackDone = new Set<string>();
  private generatedTextWriteBackDone = new Set<string>();
  /** In-flight synth resolutions by cache key (presynth/drive dedupe). */
  private resolving = new Map<string, Promise<string>>();

  // UI glue
  private listeners = new Set<() => void>();
  private userPausedFlag = false;
  private interruptedFlag = false;
  private likedSubject: string | null = null;
  private counts = {
    storiesPlayed: 0,
    storiesDropped: 0,
    fillersPlayed: 0,
    questionsAnswered: 0,
    suggestionsAnswered: 0,
    proposalsSpoken: 0,
  };

  constructor(deps: TourDeps) {
    this.clock = deps.clock ?? systemClock;
    this.seams = { ...realSeams, ...(deps.seams ?? {}) };
    this.clipUrls = deps.clipUrls ?? new Map();
    this.declaredModeFn = deps.declaredMode ?? null;
    this.placeMemoryRecordsFn = deps.placeMemoryRecords ?? null;
    this.player = new Player(deps.audio, this.clock, {
      resolveUrl: item => this.resolveUrl(item),
      stallSource: () => this.pickStall(),
      emit: (type, payload) => this.emit(type, payload),
      onFirstLatch: source => this.onFirstLatch(source),
      onLatchLost: () => {
        this.emit('unlock_lost', {
          source: 'blocked-burst',
          ms_from_tour_start: this.clock.now() - this.tourStartAt,
        });
        this.notify();
      },
      onLatchRestored: () => {
        this.player.retryDrive();
        this.notify();
      },
      onPrimeCarrierFailed: () => {
        // Fallback prime is the tap's second carrier (O3/P7).
        this.player.attemptSamplePrime('prime');
      },
      onFailureStreak: () => this.tripStorm(),
      attemptCap: () => (this.clock.now() < this.stormUntil ? 1 : 3),
      judgeStory: item => this.judgeStory(item),
      mayDisplace: (waiter, newcomer, kind) => this.mayDisplace(waiter, newcomer, kind),
      mayDefer: (waiter, newcomer) => this.mayDefer(waiter, newcomer),
      onDeferred: item => this.onWelcomeDeferred(item),
      onSlotEmpty: () => {
        if (this.phase === 'active') void this.runServeCycle('slot-empty');
      },
      priorityRefillItem: () => this.takeCorridorPendingForRefill(),
      onStoryCommitted: item => this.onStoryCommitted(item),
      onSoundStart: item => {
        // P1 salvage: stamp the sound start (queue wait + lateness
        // judged HERE, at the start, as A judges told_late) for the
        // settle record.
        if (item.kind === 'story') {
          // Telling-moment telemetry (Dec 31, 2026): where the
          // listener actually is as this story begins — emit()
          // stamps the sealed lat/lng columns from this.position.
          this.emit('story_telling', tellingPayload({
            phase: 'start', mode: 'freeform',
            subject: item.subject ?? null, topic: item.label,
            angle: item.angleOf ?? null, storyId: item.id,
            listener: this.position, anchor: item.anchor ?? null,
          }));
          const commit = this.commitStamps.get(item.id);
          const lateness = this.soundStartLateness(item);
          this.soundStamps.set(item.id, {
            at: this.clock.now(),
            queueS: commit ? (this.clock.now() - commit.at) / 1000 : 0,
            toldLate: lateness?.late ?? false,
          });
          // Sound-start lateness, priced in metres (Dec 7,
          // 2026): the successor measure to the told_late flag
          // — filed when a story SOUNDS materially late despite
          // the dequeue re-judgment (the heading was absent at
          // dequeue, or the geometry moved during the resolve).
          // The dequeue edge files its own outcomes ('converted'
          // / 'owed') from convertLatePointStory.
          if (lateness?.late) {
            this.emit('story_late_start', {
              subject: item.subject ?? null,
              topic: item.label,
              angle: item.angleOf ?? null,
              distance_m: Math.round(lateness.distM),
              reach_m: SOUND_START_LATE_REACH_M,
              behind_deg: Math.round(lateness.deltaDeg),
              outcome: 'sounded',
            });
          }
        }
        // A5(a): a location story STARTING (sound actually begins)
        // after the answer settles is the resume that releases the
        // Q&A lock. A story whose audio never starts — a resolve
        // failure, a hold — is no resume; the grace covers it.
        if (item.kind === 'story' && this.qaPhase === 'awaiting-resume') {
          this.releaseQaLock('story-resumed');
        }
        // Portal-or-nothing (Erik's ruling, Nov 14, 2026): the
        // obligated house just started SOUNDING — discharge its
        // payload into the empty waiting slot at this edge, not
        // at the mercy of the next serve cycle. A cycle may not
        // run during a short telling (GPS-quiet stretch, sim
        // stillness), and the obligation dies when the house
        // settles; the sound-start is the one moment that is
        // guaranteed to arrive while the house plays with the
        // slot free. Serve cycles retry it as a backstop.
        if (
          item.kind === 'story' &&
          this.portalObligation &&
          item.subject === this.portalObligation.subject
        ) {
          void this.servePortalTarget();
        }
        // The committed payload itself just started sounding
        // (Dec 13, 2026): the debt is paid in full — clear its
        // displacement protection, which exists only for the
        // waiting slot. (Its settle clears it too, for the
        // expiry path where it never sounds.)
        if (item.kind === 'story' && this.portalPayloadWaiter?.itemId === item.id) {
          this.portalPayloadWaiter = null;
        }
      },
      onWaiting: item => { this.presynthWaiting(item); void this.maybeSituatingOpener(item); },
      onCommit: item => this.onCommit(item),
      onState: () => this.notify(),
    });
    // P1 salvage: the Gemini lanes file their attempt/quota/timing
    // events through this tour's emit (see gemini.setTelemetrySink).
    gemini.setTelemetrySink((type, payload) => this.emit(type, payload));
  }

  /** A structured pipeline diagnostic, in A's sanitized vocabulary. */
  private diag(stage: string, reason: string, message: unknown): void {
    this.emit('pipeline_diag', { stage, reason, message: sanitizeDiagMessage(message) });
  }

  /**
   * Sound-start lateness, priced in metres (Dec 7, 2026 —
   * Erik's ruling on the drive diagnostics): the subject sits
   * in the rear hemisphere AND beyond the FIXED reach
   * (SOUND_START_LATE_REACH_M) — the telling is about ground
   * already gone. This replaces the duration-scaled reach the
   * P1 salvage inherited (a 185 s telling carried 5.5 km of
   * reach at freeway speed, so the flag priced lateness in
   * units of the telling, not the ground, and never fired on
   * the Dec 7 drives). Region-anchored stories are exempt
   * (the region is still around the listener), as in
   * judgeStory. Null when the geometry can't be judged (no
   * position, no anchor, no heading).
   */
  private soundStartLateness(
    item: AudibleItem,
  ): { late: boolean; distM: number; deltaDeg: number } | null {
    if (!this.position || !item.anchor || item.regionAnchored) return null;
    if (this.position.headingDeg === null) return null;
    const distM = calculateDistance(
      this.position.lat,
      this.position.lng,
      item.anchor.lat,
      item.anchor.lng,
    );
    const deltaDeg = headingDelta(
      this.position.headingDeg,
      bearingDegrees(this.position, item.anchor),
    );
    return { late: deltaDeg > 100 && distM > SOUND_START_LATE_REACH_M, distM, deltaDeg };
  }

  // ------------------------------------------------------------ UI plumbing

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notify(): void {
    for (const cb of this.listeners) cb();
  }

  view(): TourView {
    const snap = this.player.snapshot();
    const banner: TourView['banner'] = this.interruptedFlag
      ? 'interrupted'
      : snap.bannerDue
        ? 'blocked'
        : null;
    return {
      phase: this.phase,
      opening: this.opening,
      latch: snap.latch,
      banner,
      nowPlaying: snap.currentLabel ? { label: snap.currentLabel, kind: snap.currentKind ?? '' } : null,
      upNext: snap.waitingLabel,
      userPaused: this.userPausedFlag,
      qaLocked: this.qaPhase !== 'idle' || this.suggestionPhase !== 'idle' || this.pendingSuggestion !== null,
      qaPhase: this.qaPhase,
      suggestion: {
        available: this.suggestionAvailable(),
        phase: this.suggestionPhase,
        pending: this.pendingSuggestion
          ? {
              placeId: this.pendingSuggestion.placeId,
              name: this.pendingSuggestion.name,
              kind: this.pendingSuggestion.kind,
              intent: this.pendingSuggestion.intent,
              source: this.pendingSuggestion.source,
            }
          : null,
      },
      // The view deliberately carries NO story text (Erik, Oct 30,
      // 2026): what Miles is speaking never renders on screen — the
      // UI shows a minimal now-playing card (place name / one line).
      lastStory: this.lastStoryItem
        ? {
            subject: this.lastStoryItem.subject ?? this.lastStoryItem.label,
            label: this.lastStoryItem.label,
            angle: this.lastStoryItem.angleOf ?? null,
          }
        : null,
      likedSubject: this.likedSubject,
      diagnostics: {
        storiesPlayed: this.counts.storiesPlayed,
        storiesDropped: this.counts.storiesDropped,
        fillersPlayed: this.counts.fillersPlayed,
        questionsAnswered: this.counts.questionsAnswered,
        suggestionsAnswered: this.counts.suggestionsAnswered,
        proposalsSpoken: this.counts.proposalsSpoken,
        storm: this.clock.now() < this.stormUntil || this.clock.now() < this.synthStandDownUntil,
        ttsQuota: this.seams.ttsQuotaTripped(),
        storyQuota: this.seams.storyQuotaTripped(),
        bufferCount: this.buffer.size,
        neighborhood: this.area.neighborhood,
        eventCandidates: this.eventPool.length,
      },
    };
  }

  private emit(type: string, payload: Record<string, unknown>): void {
    if (!this.sessionId || this.emitSealed) return;
    void this.seams.emitEvent(this.sessionId, type, payload, {
      lat: this.position?.lat ?? null,
      lng: this.position?.lng ?? null,
      movementMode: this.modeName(),
    });
  }

  // ------------------------------------------------------------ position intake

  onPosition(pos: Position): void {
    this.position = pos;
    if (this.phase !== 'active') return;
    this.notePositionSample(pos);
    // Meaningful movement is a serve trigger (S2).
    if (
      !this.lastCyclePos ||
      calculateDistance(pos.lat, pos.lng, this.lastCyclePos.lat, this.lastCyclePos.lng) > 200
    ) {
      void this.runServeCycle('movement');
    }
    void this.trackNeighborhood(pos);
    this.checkCorridorTrigger(pos);
  }

  private modeName(): ModeName {
    const speed = this.position?.speedMps ?? 0;
    if (speed >= FREEWAY_MPS) return this.area.neighborhood ? 'highway' : 'rural';
    if (speed >= 3.5) return 'driving';
    return 'walking';
  }

  /**
   * Walking-regime detection (Nov 24, 2026): every active
   * position fix joins the sample trail, and the trail is
   * re-judged on each fix. The constants and their reasoning
   * live at WALKING_RING_RADII_M's declaration. Entry and
   * exit both file a walking_regime event — the field needs
   * to see the regime flip, not infer it.
   */
  private notePositionSample(pos: Position): void {
    const now = this.clock.now();
    this.posSamples.push({ lat: pos.lat, lng: pos.lng, at: now, speedMps: pos.speedMps });
    const cutoff = now - WALKING_ENTER_WINDOW_MS - 30_000;
    while (this.posSamples.length > 0 && this.posSamples[0].at < cutoff) {
      this.posSamples.shift();
    }
    this.evaluateWalkingRegime();
  }

  private evaluateWalkingRegime(): void {
    const now = this.clock.now();
    if (this.walkingRegime) {
      // Exit: sustained car pace in the short window. A
      // stopped walker files no path and no median, so
      // stillness can never satisfy this — the regime holds.
      const win = this.posSamples.filter(s => now - s.at <= WALKING_EXIT_WINDOW_MS);
      if (win.length >= 3) {
        let path = 0;
        for (let i = 1; i < win.length; i++) {
          path += calculateDistance(win[i - 1].lat, win[i - 1].lng, win[i].lat, win[i].lng);
        }
        const speeds = win.map(s => s.speedMps).sort((a, b) => a - b);
        const median = speeds[Math.floor(speeds.length / 2)];
        if (path >= WALKING_EXIT_MIN_PATH_M && median >= WALKING_EXIT_MEDIAN_MPS) {
          this.walkingRegime = false;
          this.walkingRingsEmptyAt = 0;
          this.emit('walking_regime', { active: false });
        }
      }
      return;
    }
    const win = this.posSamples.filter(s => now - s.at <= WALKING_ENTER_WINDOW_MS);
    if (win.length < WALKING_ENTER_MIN_MOVING + 1) return;
    if (win[win.length - 1].at - win[0].at < WALKING_ENTER_MIN_SPAN_MS) return;
    // A single above-band fix anywhere in the window vetoes
    // entry: the pattern must be unbroken walking.
    if (win.some(s => s.speedMps > WALKING_VETO_MPS)) return;
    const moving = win.filter(s => s.speedMps >= WALKING_SAMPLE_MOVING_MPS);
    if (moving.length < WALKING_ENTER_MIN_MOVING) return;
    const speeds = moving.map(s => s.speedMps).sort((a, b) => a - b);
    const median = speeds[Math.floor(speeds.length / 2)];
    if (median < WALKING_BAND_MIN_MPS || median > WALKING_BAND_MAX_MPS) return;
    let path = 0;
    for (let i = 1; i < win.length; i++) {
      path += calculateDistance(win[i - 1].lat, win[i - 1].lng, win[i].lat, win[i].lng);
    }
    if (path < WALKING_ENTER_MIN_PATH_M) return;
    this.walkingRegime = true;
    this.emit('walking_regime', { active: true });
    // The serve math changes under the tour's feet: re-run a
    // cycle now rather than waiting for the next 200 m
    // movement trigger (a walker covers 200 m in ~2.5 min).
    void this.runServeCycle('walking-regime');
  }

  // ------------------------------------------------------------ tour start (O1–O8)

  /**
   * START — called synchronously from the tap handler. The GREETING
   * clip attempt is the first media action and happens before any
   * await in this call path (O1/O2).
   */
  start(resume: boolean): void {
    if (this.phase === 'active') return;
    this.phase = 'active';
    this.emitSealed = false; // a new session on this instance speaks again
    this.resumeStart = resume;
    this.tourStartAt = this.clock.now();
    // Walking-regime state is per-tour: a fresh start re-earns it.
    this.posSamples = [];
    this.walkingRegime = false;
    // Welcome-fix state is per-tour likewise (Nov 28, 2026):
    // the judge's opening speed floor re-earns, and a stale
    // watch from a prior start on this instance must not fire
    // into a new tour.
    this.welcomeSoundedThisTour = false;
    // Spliced-audio cap state is per-tour likewise — a fresh
    // start re-earns the tour's one surprise; a resume is
    // the same tour re-entering and keeps its spend.
    if (!resume) this.splicedServesThisTour = 0;
    // Leading-question ration state is per-tour likewise —
    // a fresh start re-earns the tour's two quiz opens; a
    // resume is the same tour re-entering and keeps its
    // spend and its adjacency memory.
    if (!resume) {
      this.leadingServesThisTour = 0;
      this.lastSoundedStoryWasLeading = false;
    }
    this.staleConversionWatch = null;
    this.walkingRingsEmptyAt = 0;
    this.sessionId =
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `tour-${this.tourStartAt}-${Math.floor(Math.random() * 1e9)}`;
    this.userKey = backend.deviceKey();
    backend.lsSet('sessionId', this.sessionId);
    backend.lsJsonSet('activeSession', { savedAt: Date.now() });

    // The opening transaction (one owner: this state). Nothing —
    // not even the session_start emit — precedes the GREETING's
    // attempt inside the tap (O1): the emit initiates a network
    // write, so it files after the opening is registered and begun.
    this.opening = 'priming';

    // Intro-form state for this start (Nov 11, 2026): the
    // previous start's timestamp (the regular's gate) is read
    // BEFORE this start writes its own — a synchronous local
    // read, so the greeting's attempt below is still the tap's
    // first media action.
    this.introFormDecided = false;
    this.eventPool = [];
    this.eventPoolAt = 0;
    this.eventPoolPos = null;
    this.hookState = 'idle';
    this.hookText = null;
    this.hookCommissioned = false;
    this.hookFallbackClip = null;
    this.daypartToday = null;
    this.plannedSilenceUntil = 0;
    this.plannedSilenceCount = 0;
    this.lastPlannedSilenceAt = 0;
    const prevStartRaw = backend.lsJson<number>('lastTourStartAt');
    this.prevStartAtMs = typeof prevStartRaw === 'number' ? prevStartRaw : null;
    backend.lsJsonSet('lastTourStartAt', Date.now());

    // The greeting axis: resume keeps the re-entry lines exactly;
    // a fresh start may take a DAYPART greeting when the
    // day-aware form is off cooldown.
    let line: GreetingLine;
    if (resume) {
      this.greetingAxis = 'reentry';
      line = this.pickGreeting(true);
    } else {
      this.greetingAxis = 'standard';
      line = this.pickGreeting(false);
      {
        const history = backend.lsJson<string[]>('introFormHistory') ?? [];
        if (!history.slice(-3).includes('day-aware') && Math.random() < 0.6) {
          const dp = daypartOf(new Date());
          const dayLine = this.pickDaypartGreeting(dp);
          if (dayLine) {
            line = dayLine;
            this.greetingAxis = 'daypart';
            this.daypartToday = dp;
          }
        }
      }
    }
    const clip = GREETING_CLIPS[line.id];
    const greeting = this.makeItem({
      kind: 'greeting',
      label: `Greeting — ${line.text}`,
      source: { kind: 'url', url: this.clipSourceUrl(clip.path) },
      durationSec: clip.durationSec,
      onSettle: rec => this.onGreetingSettle(rec),
    });
    this.greetingItem = greeting;
    this.debt.add(greeting.id);
    this.player.beginWithItem(greeting);

    // OPENER debt behind the GREETING: resume starts keep
    // today's exact shape (re-entry greeting + a short opener,
    // picked here). A FRESH start picks no clip at the tap —
    // its opener FORM is chosen at greeting settle, when the
    // heard ledger and the hook commission have had the
    // greeting's length to land (see selectIntroForm).
    if (resume) {
      const opener = this.pickOpener('short', []);
      if (opener) {
        const item = this.makeOpenerItem(opener, true, { form: 'resume' });
        this.openerPrimaryClipId = opener.id;
        this.player.enqueuePromised(item);
      }
    }

    this.emit('session_start', { variant: 'fresh' });

    // The 180-second backstop (O9).
    this.backstopTimer = this.clock.setTimeout(() => this.expireOpening(), BACKSTOP_MS);

    // Everything below warms in parallel; none of it gates the first sound.
    void this.initAsync(resume);
    this.lastTickAt = this.clock.now();
    this.tickTimer = this.clock.setInterval(() => this.tick(), 1000);
    this.notify();
  }

  private async initAsync(resume: boolean): Promise<void> {
    const index = await this.seams.fetchLibraryIndex();
    this.libraryIndex = index;
    // Index integrity (Dec 1, 2026): file what actually reached
    // the phone — the row count, and how many of the banked
    // corridor segments hold a family inside it, counted with
    // serveCorridor's own family filter — so a truncated index
    // can never again ride silently for two drives. The Nov 27
    // and Dec 1 starvation was PostgREST's 1,000-row server cap
    // cutting this fetch to ~20% of the shelf with no event
    // anywhere to say so; this event is the say-so.
    const familyKeys = new Set(
      index
        .filter(
          e =>
            e.angle !== 'filler' && !isSituatingAngle(e.angle) &&
            !INTRO_ANGLES.has(e.angle) &&
            !isWovenTwinAngle(e.angle) &&
            !isShortCutAngle(e.angle) &&
            !isKidAngle(e.angle),
        )
        .map(e => e.place_key),
    );
    this.emit('library_index_loaded', {
      rows: index.length,
      segment_families: CORRIDOR_SEGMENTS.filter(s =>
        familyKeys.has(backend.placeKeyOf(s.displayName)),
      ).length,
      segments_total: CORRIDOR_SEGMENTS.length,
    });
    void resume;
    // The cross-day heard ledger hydrates in parallel (P4): serve
    // cycles before it lands are governed by in-tour memory alone,
    // exactly as a tour behaved before the seam was wired.
    void this.loadHeardTopics();
    // The WELCOME warms from the tap (O7).
    void this.serveOpeningWelcome();
    // The filler pool loads and pins in the background (F4).
    void this.loadFillerPool();
    // The hosted tier loads and pins its working set alongside.
    void this.loadHostedPool();
    // Today's day-bank tellings load and pin alongside (Dec 6, 2026).
    void this.loadDayBankPool();
    // The commentary bank loads, pins, and checks its kill-switch.
    void this.loadCommentary();
    // Landing-warmed prefetch continues in-tour (S9/S10).
    void this.prefetchTick();
  }

  /** Landing-page warm (S1): opener assets + library index; commits nothing. */
  async warmLanding(): Promise<void> {
    const jobs: Promise<unknown>[] = [this.seams.fetchLibraryIndex()];
    for (const line of [...GREETINGS_FRESH, ...GREETINGS_RESUME]) {
      const clip = GREETING_CLIPS[line.id];
      if (clip) jobs.push(this.warmClipUrl(clip.path));
    }
    for (const opener of OPENER_CLIPS) jobs.push(this.warmClipUrl(opener.path));
    // Intro-form banks (Nov 11, 2026): the daypart greetings and
    // heads, the wandering frames, and the regular's shorts warm
    // with the standing banks — a form chosen at greeting settle
    // must find its clip already on-device.
    for (const lines of Object.values(GREETINGS_DAYPART)) {
      for (const line of lines) {
        const clip = GREETING_CLIPS[line.id];
        if (clip) jobs.push(this.warmClipUrl(clip.path));
      }
    }
    for (const head of Object.values(DAYPART_HEADS)) jobs.push(this.warmClipUrl(head.path));
    for (const clip of [...WANDERING_OPENERS, ...REGULARS_SHORTS]) {
      jobs.push(this.warmClipUrl(clip.path));
    }
    const [index] = (await Promise.all(jobs)) as [backend.LibraryIndexEntry[]];
    if (index.length) this.libraryIndex = index;
  }

  /**
   * Pin a stored clip AND resolve its blob object URL (P2 salvage):
   * the greeting is the prime carrier, and a carrier that still has
   * to cross the network inside the tap is the field gap (A's first
   * sound 2.76 s vs B's ~19 s on the Oct 29 drives). With the blob
   * warmed before the tap, the greeting's play() resolves locally.
   * A failed pin simply leaves the bucket URL as the source.
   */
  private async warmClipUrl(path: string): Promise<void> {
    await this.seams.pinBucketAudio(path);
    const blob = await this.seams.audioCacheGet(path);
    if (blob) this.clipUrls.set(path, this.objectUrlFor(path, blob));
  }

  /** The warmed blob URL for a stored clip, or its bucket URL. */
  private clipSourceUrl(path: string): string {
    return this.clipUrls.get(path) ?? this.seams.bucketUrl(path);
  }

  /**
   * Hydrate the cross-day heard ledger (P4): the backend returns
   * heard topics as recorded — display names (recordHeard files the
   * item label) — normalized here with the shell's own §8A place-key
   * rule, the same normalization serve candidates are keyed by, so
   * 'Balboa Park' told last Tuesday keys identically to today's
   * candidate. A failed fetch degrades to in-tour memory only.
   */
  private async loadHeardTopics(): Promise<void> {
    // The key is captured up front: a history clear mid-flight
    // rotates it (forgetCrossDayHeard), and a stale hydration
    // landing afterwards must not re-fill the cleared sets
    // with the old key's ledger.
    const key = this.userKey;
    try {
      // The dated read (Dec 7, 2026): one snapshot of the
      // ledger with filing times, so the decay horizon prices
      // every hearing from the same evidence. A hearing older
      // than HEARD_DECAY_MS is not loaded at all — it excludes
      // nothing. An undated row (toldAt null) always loads:
      // decay never resurrects on a technicality.
      const tellings = await this.seams.fetchHeardTellings(key);
      if (key !== this.userKey) return;
      const now = this.clock.now();
      for (const telling of tellings) {
        if (telling.toldAt !== null && now - telling.toldAt > HEARD_DECAY_MS) continue;
        const placeKey = backend.placeKeyOf(telling.topic);
        if (placeKey) this.heardTopics.add(placeKey);
        if (telling.storyText) this.heardStoryTexts.add(telling.storyText);
      }
      this.heardLedgerHydrated = true;
      // The bank's heard pricing can only run once the ledger
      // stands (Dec 8, 2026 — the bank heard fix): kick it from
      // this side of the start-of-tour race too.
      void this.deriveBankHeardAngles();
      return;
    } catch {
      /* fall through to the legacy pair of reads below */
    }
    try {
      const topics = await this.seams.fetchHeardTopics(key);
      if (key !== this.userKey) return;
      for (const topic of topics) {
        const placeKey = backend.placeKeyOf(topic);
        if (placeKey) this.heardTopics.add(placeKey);
      }
    } catch {
      /* the ledger is a filter, not a dependency — the tour runs without it */
    }
    try {
      const texts = await this.seams.fetchHeardStoryTexts(key);
      if (key !== this.userKey) return;
      for (const text of texts) this.heardStoryTexts.add(text);
    } catch {
      /* same standing: without the texts the corridor lane deals its first telling, as it always has */
    }
    if (key === this.userKey) {
      this.heardLedgerHydrated = true;
      void this.deriveBankHeardAngles();
    }
  }

  /**
   * Derive one place's cross-day heard angles (Dec 7, 2026):
   * fetch the place's shelf rows once and mark each (place,
   * base angle) whose verbatim text the cross-day ledger
   * holds. Memoized per place per tour — but only once the
   * ledger has hydrated; a derivation attempted before
   * hydration would memoize an empty verdict against a
   * ledger that simply hasn't landed, so it defers instead
   * (callers re-derive on a later cycle, and every sync judge
   * falls back to the place-level set meanwhile).
   */
  private deriveHeardAngles(placeKey: string): Promise<void> {
    const existing = this.heardAngleDerivations.get(placeKey);
    if (existing) return existing;
    if (!this.heardLedgerHydrated) return Promise.resolve();
    const work = (async () => {
      if (this.heardStoryTexts.size === 0) return;
      // Kid rows DO derive (Dec 14, 2026): a kid telling heard
      // on a Kids-preset route drive files its text + place
      // topic in the ledger, and derivation must mark the kid
      // base angle — otherwise no angle matches, the place
      // never reads derived, and the place-level block would
      // silence the ADULT tellings here. Heard independence
      // cuts both ways; fully-heard below still excludes kid
      // angles from its count.
      const entries = this.libraryIndex.filter(
        e => e.place_key === placeKey && e.angle !== 'filler' && !isSituatingAngle(e.angle) && !isWovenTwinAngle(e.angle),
      );
      const matched = new Set<string>();
      for (const entry of entries) {
        const row = await this.seams.fetchLibraryRow(entry.place_key, entry.angle);
        if (row && this.heardStoryTexts.has(row.story_text)) {
          matched.add(`${placeKey}|${baseAngleOf(entry.angle)}`);
        }
      }
      if (matched.size > 0) {
        for (const key of matched) this.crossDayHeardAngles.add(key);
        this.heardAnglesDerived.add(placeKey);
      }
    })();
    this.heardAngleDerivations.set(placeKey, work);
    return work;
  }

  /** Derive heard angles for every heard place among a candidate batch. */
  private async deriveHeardAnglesForCandidates(candidates: facts.Candidate[]): Promise<void> {
    const keys = new Set<string>();
    for (const candidate of candidates) {
      const key = backend.placeKeyOf(candidate.name);
      if (key && this.heardTopics.has(key)) keys.add(key);
    }
    await Promise.all([...keys].map(key => this.deriveHeardAngles(key)));
  }

  /**
   * Is this index entry's telling heard cross-day, at ANGLE
   * level (Dec 7, 2026)? A place never heard: no. A heard
   * place whose angles are derived: the entry's own base
   * angle decides. A heard place not yet derived: the
   * place-level block stands (the pre-ruling behaviour), so
   * an underived place is never accidentally freed.
   */
  private entryHeardCrossDay(entry: backend.LibraryIndexEntry): boolean {
    if (!this.heardTopics.has(entry.place_key)) return false;
    if (!this.heardAnglesDerived.has(entry.place_key)) return true;
    return this.crossDayHeardAngles.has(`${entry.place_key}|${baseAngleOf(entry.angle)}`);
  }

  /**
   * Derive heard angles for the day bank's places (Dec 8,
   * 2026 — the bank heard fix): the bank seat judges its
   * tellings against the same cross-day ledger as every other
   * lane, so the derivation the story lane runs for its
   * candidates runs for the bank's places too. Kicked from
   * both ends of the start-of-tour race — the bank load and
   * the ledger hydration — and memoized per place, so
   * whichever lands second does the work exactly once. Only
   * heard places derive: an unheard place has nothing to
   * price. Before hydration the derivation defers (see
   * deriveHeardAngles), so an early kick is harmless.
   */
  private async deriveBankHeardAngles(): Promise<void> {
    const keys = new Set<string>();
    for (const f of this.dayBankOrder) {
      if (this.heardTopics.has(f.placeKey)) keys.add(f.placeKey);
    }
    await Promise.all([...keys].map(key => this.deriveHeardAngles(key)));
  }

  /**
   * Is this bank telling heard cross-day, at ANGLE level
   * (Dec 8, 2026 — the bank heard fix)? The same judge the
   * story lane applies (entryHeardCrossDay), keyed on the
   * bank entry's own place + angle — the identity the ledger
   * keys that telling by everywhere else. A place never
   * heard: no. A heard place whose angles are derived: the
   * telling's own base angle decides — a heard PLACE does
   * not block an unheard bank angle (the Dec 7 angle-level
   * ruling). A heard place not yet derived: the place-level
   * block stands, so an underived place is never
   * accidentally freed.
   */
  private bankTellingHeardCrossDay(f: DayBankFillerEntry): boolean {
    if (!this.heardTopics.has(f.placeKey)) return false;
    if (!this.heardAnglesDerived.has(f.placeKey)) return true;
    return this.crossDayHeardAngles.has(`${f.placeKey}|${baseAngleOf(f.angle)}`);
  }

  /**
   * Has the cross-day ledger spent this place ENTIRELY — every
   * seatable angle heard (Dec 7, 2026)? A place with no
   * seatable shelf angles (a live-only subject, a welcome
   * place whose rows are intros) has nothing to spare, so the
   * place-level block stands for it; a place not yet derived
   * likewise stands at place level until derivation lands.
   */
  private placeCrossDayFullyHeard(subject: string): boolean {
    const seatable = this.libraryIndex.filter(
      e =>
        e.place_key === subject &&
        e.angle !== 'filler' && !isSituatingAngle(e.angle) &&
        !INTRO_ANGLES.has(e.angle) &&
        !isWovenTwinAngle(e.angle) &&
        !isShortCutAngle(e.angle) &&
        // Kid angles never count toward fully-heard in a
        // non-kids context (Dec 14, 2026): a place whose only
        // unheard angle is a kid telling IS fully heard for
        // this drive — the kid row could not seat here anyway.
        !isKidAngle(e.angle),
    );
    if (seatable.length === 0) return true;
    if (!this.heardAnglesDerived.has(subject)) return true;
    return seatable.every(e => this.crossDayHeardAngles.has(`${subject}|${e.angle}`));
  }

  /**
   * History clear (Nov 25, 2026 — historyReset.ts): the shell
   * calls this when the listener clears listening history, so
   * a LIVE tour observes the cleared state without a restart.
   * Only the CROSS-DAY sets are forgotten — the topics and
   * verbatim texts hydrated from previous days' ledger — and
   * the tour adopts the rotated device key, so everything it
   * files from here lands under the fresh identity. This
   * tour's own ledgers (toldCount, corridorConsumed, welcomed,
   * the thread) deliberately stand: a story that sounded
   * minutes ago in THIS drive is not re-served mid-drive, and
   * the tour's coherence is untouched. From the next serve
   * cycle on, every not-yet-told-this-drive story is eligible
   * again, exactly as for a first-time listener.
   */
  forgetCrossDayHeard(): void {
    this.heardTopics.clear();
    this.heardStoryTexts.clear();
    // The angle-level projection (Dec 7, 2026) is a pure
    // function of the two sets above: it clears with them,
    // derivations included, and re-derives against the fresh
    // key's ledger on the next serve.
    this.crossDayHeardAngles.clear();
    this.heardAngleDerivations.clear();
    this.heardAnglesDerived.clear();
    // This tour's own deliveries re-join the heard set (they
    // were filed into it at their settles, beside the cross-day
    // entries): the clear is about PREVIOUS days, and a place
    // heard minutes ago in this drive must still read as heard
    // — e.g. a place-memory callback must never claim "still
    // unheard" over a story this drive already told. (The
    // text set needs no such repair: this tour's corridor and
    // angle re-serves are fenced by corridorConsumed and
    // dealtAngles, which stand.)
    for (const subject of this.toldCount.keys()) {
      if (subject) this.heardTopics.add(subject);
    }
    this.userKey = backend.deviceKey();
  }

  private pickGreeting(resume: boolean) {
    const pool = resume ? GREETINGS_RESUME : GREETINGS_FRESH;
    let last = -1;
    const raw = backend.lsGet('lastIntroIndex');
    if (raw !== null) last = parseInt(raw, 10);
    let idx = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && idx === last) idx = (idx + 1) % pool.length;
    backend.lsSet('lastIntroIndex', String(idx));
    return pool[idx];
  }

  private pickOpener(lengthClass: 'short' | 'medium' | 'long', excludeIds: string[]): OpenerClip | null {
    return this.pickFromBank(OPENER_CLIPS.filter(o => o.lengthClass === lengthClass), excludeIds);
  }

  /**
   * Pick a clip from any opener bank under the standing per-line
   * rule: a line heard within 7 days is excluded, and when the
   * exclusion empties the pool the full pool serves (a daily
   * driver cycles the bank rather than hearing silence). The
   * pick is timestamped into the shared openersPlayed map.
   */
  private pickFromBank(pool: OpenerClip[], excludeIds: string[]): OpenerClip | null {
    if (pool.length === 0) return null;
    const played = backend.lsJson<Record<string, number>>('openersPlayed') ?? {};
    const now = Date.now();
    const fresh = pool.filter(
      o => !excludeIds.includes(o.id) && !(played[o.id] && now - played[o.id] < 7 * 24 * 3600_000),
    );
    const candidates = fresh.length > 0 ? fresh : pool.filter(o => !excludeIds.includes(o.id));
    const usable = candidates.length > 0 ? candidates : pool;
    const pick = usable[Math.floor(Math.random() * usable.length)];
    played[pick.id] = now;
    backend.lsJsonSet('openersPlayed', played);
    return pick;
  }

  /** A daypart greeting line, under the same 7-day per-line exclusion (its own map). */
  private pickDaypartGreeting(dp: Daypart): GreetingLine | null {
    const pool = GREETINGS_DAYPART[dp];
    if (!pool || pool.length === 0) return null;
    const played = backend.lsJson<Record<string, number>>('daypartGreetingsPlayed') ?? {};
    const now = Date.now();
    const fresh = pool.filter(l => !(played[l.id] && now - played[l.id] < 7 * 24 * 3600_000));
    const usable = fresh.length > 0 ? fresh : pool;
    const pick = usable[Math.floor(Math.random() * usable.length)];
    played[pick.id] = now;
    backend.lsJsonSet('daypartGreetingsPlayed', played);
    return pick;
  }

  private makeOpenerItem(
    clip: OpenerClip,
    primary: boolean,
    meta?: { form: IntroForm; fallbackRung?: string | null },
  ): AudibleItem {
    const item = this.makeItem({
      kind: 'opener',
      label: `Opener — ${clip.id}`,
      source: { kind: 'url', url: this.clipSourceUrl(clip.path) },
      durationSec: clip.durationSec,
      onSettle: rec => this.onOpenerSettle(item, rec, primary),
      story: {
        openerClipId: clip.id,
        openerLengthClass: clip.lengthClass,
        ...(meta
          ? {
              introForm: meta.form,
              greetingAxis: this.greetingAxis,
              fallbackRung: meta.fallbackRung ?? null,
            }
          : {}),
      },
    });
    this.debt.add(item.id);
    return item;
  }

  /**
   * A synthesized opener item (the hook-question form): the text
   * IS the clip — rendered into the synth cache during the
   * greeting, so resolution is a cache hit and the slot spends
   * no latency.
   */
  private makeSynthOpenerItem(
    text: string,
    clipId: string,
    form: IntroForm,
    fallbackRung: string | null,
  ): AudibleItem {
    const item = this.makeItem({
      kind: 'opener',
      label: `Opener — ${clipId}`,
      source: { kind: 'synth', text },
      durationSec: estimateSpeechDurationS(text),
      onSettle: rec => this.onOpenerSettle(item, rec, true),
      story: {
        openerClipId: clipId,
        openerLengthClass: 'short',
        introForm: form,
        greetingAxis: this.greetingAxis,
        fallbackRung,
      },
    });
    this.debt.add(item.id);
    return item;
  }

  private makeItem(init: {
    kind: AudibleItem['kind'];
    label: string;
    source: AudibleItem['source'];
    durationSec: number;
    onSettle: (rec: SettleRecord) => void;
    story?: Partial<AudibleItem>;
    /**
     * Tempo (Dec 7, 2026): the shelf identity this item
     * sounds, when it sounds one — the item is stamped with
     * the telling's playback rate (tellingTags.tempoRateFor:
     * its assigned register's offset, exactly 1 while the
     * tempo park stands). Live/cache/buffered items carry no
     * identity and are never stamped: live synth is
     * un-tempo'd by the audit's own ruling.
     */
    tempo?: { placeKey: string; angle: string };
  }): AudibleItem {
    return {
      id: nextItemId(init.kind),
      kind: init.kind,
      label: init.label,
      source: init.source,
      durationSec: init.durationSec,
      attempts: 0,
      settled: false,
      onSettle: init.onSettle,
      ...(init.tempo
        ? { playbackRate: tempoRateFor(init.tempo.placeKey, init.tempo.angle) }
        : {}),
      ...(init.story ?? {}),
    };
  }

  private onGreetingSettle(rec: SettleRecord): void {
    const item = this.greetingItem;
    this.emit('opener_spoken', {
      attempts: item?.attempts ?? 0,
      sounded: rec.sounded,
      ms_from_tour_start: this.clock.now() - this.tourStartAt,
    });
    if (item) this.debt.delete(item.id);
    // Intro forms (Nov 11, 2026): a FRESH start chooses its
    // opener FORM here, at greeting settle — the heard ledger
    // has had the greeting's length to hydrate and the hook
    // commission the same window to land. The chosen opener
    // joins the debt BEFORE the gate is re-judged below, so a
    // ready welcome can never slip ahead of it. Resume starts
    // already carry their opener (picked in start, as always).
    if (!this.resumeStart && this.phase === 'active' && this.opening === 'priming') {
      this.selectIntroForm();
    }
    if (this.opening === 'priming') {
      this.opening = this.debt.size > 0 ? 'welcoming' : 'covered';
    }
    this.afterDebtChange();
    this.notify();
  }

  /**
   * Choose and serve this start's opener form. The rotation
   * never repeats a form within 3 starts; an exhausted pool
   * lands on greeting-only for a regular (R2) or on the
   * least-recently-served form for anyone else. No path through
   * here can silence the opening: every rung ends in a served
   * opener or the greeting-only floor. Nothing preempts the
   * rotation (the callback asset that once did was killed
   * Nov 16, 2026 — a 'leo_callback_next' key still sitting in a
   * device's storage is simply never read again).
   */
  private selectIntroForm(): void {
    if (this.introFormDecided) return;
    this.introFormDecided = true;
    const history = backend.lsJson<string[]>('introFormHistory') ?? [];
    const regular =
      this.prevStartAtMs !== null && Date.now() - this.prevStartAtMs < 48 * 3600_000;
    const inputs = {
      recentForms: history,
      daypartGreeting: this.greetingAxis === 'daypart',
      hookFailed: this.hookState === 'failed',
      regular,
    };
    const pool = eligibleIntroForms(inputs);
    if (pool.length === 0) {
      if (regular) {
        this.serveGreetingOnly();
        return;
      }
      this.serveIntroForm(fallbackIntroForm(inputs), null);
      return;
    }
    this.serveIntroForm(pickIntroForm(pool, Math.random()), null);
  }

  /** Serve a form: bank forms pick their clip; hook enters its race; any miss degrades one rung to plain. */
  private serveIntroForm(form: IntroForm, fallbackRung: string | null): void {
    switch (form) {
      case 'plain': {
        const clip = this.pickFromBank(OPENER_CLIPS.filter(o => o.lengthClass === 'medium'), []);
        if (clip) return this.serveIntroClip(clip, null, 'plain', fallbackRung);
        break;
      }
      case 'day-aware': {
        const head = this.daypartToday ? DAYPART_HEADS[this.daypartToday] : null;
        if (head) return this.serveIntroClip(head, null, 'day-aware', fallbackRung);
        break;
      }
      case 'wandering': {
        const clip = this.pickFromBank(WANDERING_OPENERS, []);
        if (clip) return this.serveIntroClip(clip, null, 'wandering', fallbackRung);
        break;
      }
      case 'regulars-short': {
        const clip = this.pickFromBank(REGULARS_SHORTS, []);
        if (clip) return this.serveIntroClip(clip, null, 'regulars-short', fallbackRung);
        break;
      }
      case 'hook-question':
        return this.serveHookForm(fallbackRung);
      default:
        break;
    }
    if (form !== 'plain') return this.serveIntroForm('plain', fallbackRung ?? 'bank-miss');
    this.serveGreetingOnly();
  }

  /** Enqueue the form's opener item and record the served form on the rotation ledger. */
  private serveIntroClip(
    clip: OpenerClip | null,
    synthText: string | null,
    form: IntroForm,
    fallbackRung: string | null,
  ): void {
    const item = clip
      ? this.makeOpenerItem(clip, true, { form, fallbackRung })
      : this.makeSynthOpenerItem(synthText ?? '', 'hook-question', form, fallbackRung);
    if (clip) this.openerPrimaryClipId = clip.id;
    const history = backend.lsJson<string[]>('introFormHistory') ?? [];
    history.push(form);
    backend.lsJsonSet('introFormHistory', history.slice(-12));
    this.player.enqueuePromised(item);
  }

  /**
   * R2 (Nov 11, 2026): the greeting-only start — greeting, then
   * the welcome, no opener at all. Earned only by recency with
   * every form on cooldown. The greeting carries the AI
   * disclosure, so nothing the listener is owed goes unsaid;
   * the opener_clip record files with segment 'none' so the
   * form is visible in the data, not silent.
   */
  private serveGreetingOnly(): void {
    const history = backend.lsJson<string[]>('introFormHistory') ?? [];
    history.push('greeting-only');
    backend.lsJsonSet('introFormHistory', history.slice(-12));
    this.emit('opener_clip', {
      topic: '',
      opener_id: '',
      voice: 'gemini',
      source: 'none',
      kind: 'none',
      length_class: 'none',
      segment: 'none',
      sounded: false,
      completed: true,
      engine: 'none',
      attempts: 0,
      sounded_ms: 0,
      ms_from_tour_start: this.clock.now() - this.tourStartAt,
      form: 'greeting-only',
      greeting_axis: this.greetingAxis,
      fallback_rung: null,
    });
  }

  /**
   * The hook-question form: the hook was commissioned in
   * parallel with the first welcome (same fact pack) during the
   * greeting. Ready → served now. Still pending → the slot is
   * held on the placeholder debt and raced against the
   * displaced bank clip's own length; the clip is picked NOW so
   * the degrade, if it comes, is instant. Failed → degrade a
   * rung immediately.
   */
  private serveHookForm(fallbackRung: string | null): void {
    if (this.hookState === 'ready' && this.hookText) {
      this.serveIntroClip(null, this.hookText, 'hook-question', fallbackRung);
      return;
    }
    if (this.hookState === 'pending') {
      this.hookFallbackClip = this.pickFromBank(WANDERING_OPENERS, []);
      this.debt.add(HOOK_SLOT_DEBT_ID);
      const slotMs = (this.hookFallbackClip?.durationSec ?? 10) * 1000;
      this.hookWaiterTimer = this.clock.setTimeout(() => this.onHookSlotDeadline(), slotMs);
      return;
    }
    this.serveIntroForm('wandering', 'hook-unavailable');
  }

  /** The hook landed inside its slot: discharge the placeholder and serve it. */
  private onHookReady(): void {
    if (this.hookWaiterTimer === null) return;
    this.clock.clearTimeout(this.hookWaiterTimer);
    this.hookWaiterTimer = null;
    this.debt.delete(HOOK_SLOT_DEBT_ID);
    this.hookFallbackClip = null;
    if (this.phase !== 'active' || !this.hookText) return;
    this.serveIntroClip(null, this.hookText, 'hook-question', null);
  }

  /** The hook failed while the slot waited: the displaced clip serves, one rung down. */
  private onHookFailed(): void {
    if (this.hookWaiterTimer === null) return;
    this.clock.clearTimeout(this.hookWaiterTimer);
    this.hookWaiterTimer = null;
    this.debt.delete(HOOK_SLOT_DEBT_ID);
    if (this.phase !== 'active') return;
    const clip = this.hookFallbackClip;
    this.hookFallbackClip = null;
    if (clip) this.serveIntroClip(clip, null, 'wandering', 'hook-failed');
    else this.serveIntroForm('plain', 'hook-failed');
    this.afterDebtChange();
  }

  /**
   * The slot deadline passed with no hook: the hook is
   * DISCARDED (its late arrival checks the state and drops
   * itself — never late-served) and the displaced bank clip
   * serves in its place, one rung down.
   */
  private onHookSlotDeadline(): void {
    this.hookWaiterTimer = null;
    this.debt.delete(HOOK_SLOT_DEBT_ID);
    if (this.phase !== 'active') return;
    if (this.hookState === 'pending') this.hookState = 'discarded';
    const clip = this.hookFallbackClip;
    this.hookFallbackClip = null;
    if (clip) this.serveIntroClip(clip, null, 'wandering', 'hook-late');
    else this.serveIntroForm('plain', 'hook-late');
    this.afterDebtChange();
  }

  /**
   * Commission the hook (Nov 11, 2026): one small generation
   * over the SAME fact pack the opening welcome is being built
   * from, fired in parallel with it. The result is validated as
   * a single honest question and pre-rendered into the synth
   * cache, so a hook that wins its race serves with zero slot
   * latency. Any failure marks the form failed — the selection
   * at greeting settle then never offers it, or the waiting slot
   * degrades a rung.
   */
  private commissionHook(name: string, pack: facts.FactPack): void {
    this.hookCommissioned = true;
    this.hookState = 'pending';
    void (async () => {
      try {
        const raw = await this.seams.generateStory(buildHookPrompt(name, facts.factPackText(pack)));
        const text = validateHookText(raw);
        if (!text) throw new Error('hook text failed validation');
        const blob = await this.seams.synthesize(text);
        await this.seams.audioCachePut(this.synthCacheKeyFor(text), blob);
        if (this.hookState === 'discarded') return; // late: dropped, never served
        this.hookText = text;
        this.hookState = 'ready';
        this.onHookReady();
      } catch {
        if (this.hookState === 'discarded') return;
        this.hookState = 'failed';
        this.onHookFailed();
      }
    })();
  }

  private onOpenerSettle(item: AudibleItem, rec: SettleRecord, primary: boolean): void {
    this.debt.delete(item.id);
    // P1 salvage: the opener segment's own settle record (A's
    // opener_clip) — which clip, which length class, primary or
    // extension, and whether it sounded. Files even for teardown
    // settles: the record is the point.
    if (item.openerClipId) {
      this.emit('opener_clip', {
        topic: item.openerClipId,
        opener_id: item.openerClipId,
        voice: 'gemini',
        source: 'prerendered',
        kind: item.openerLengthClass ?? '',
        length_class: item.openerLengthClass ?? '',
        segment: primary ? 'primary' : 'extension',
        sounded: rec.sounded,
        completed: rec.completed,
        engine: rec.sounded ? 'gemini' : 'none',
        attempts: item.attempts,
        sounded_ms: Math.round(rec.soundedMs),
        ms_from_tour_start: this.clock.now() - this.tourStartAt,
        // Intro forms (Nov 11, 2026): which form served, the
        // greeting axis it followed, and the degrade rung that
        // produced it (null = served as picked).
        form: item.introForm ?? '',
        greeting_axis: item.greetingAxis ?? '',
        fallback_rung: item.fallbackRung ?? null,
      });
    }
    // Settles arriving during teardown file their record but spawn
    // nothing: no extension openers, no handovers (O13 completeness
    // is the player's; side effects stop at tour end).
    if (this.phase !== 'active') return;
    // Fresh start, WELCOME still warming when the primary settles:
    // one long extension buys the rest of the runway. Since the
    // form build (Nov 11, 2026) the extension belongs to the
    // HOOK-QUESTION form alone — its generation is the welcome's
    // own runway, and it is the only form that may hold the slot
    // past 26 s. Every other form hands the slot back; the
    // welcome gate, not filler tissue, owns the wait.
    if (
      primary &&
      !this.resumeStart &&
      item.introForm === 'hook-question' &&
      !this.openerExtensionUsed &&
      this.welcomeState !== 'ready' &&
      this.welcomeState !== 'handed' &&
      this.opening !== 'failed'
    ) {
      this.openerExtensionUsed = true;
      const extension = this.pickOpener('long', this.openerPrimaryClipId ? [this.openerPrimaryClipId] : []);
      if (extension) {
        const ext = this.makeOpenerItem(extension, false);
        this.player.enqueuePromised(ext);
      }
    }
    if (this.opening === 'welcoming' && this.debt.size === 0) this.opening = 'covered';
    this.afterDebtChange();
    this.notify();
  }

  /** Debt discharged → the reserved WELCOME may start (O8). */
  private afterDebtChange(): void {
    if (this.phase !== 'active') return;
    if (this.debt.size > 0) return;
    if (this.welcomeState === 'ready' && this.pendingWelcome) {
      const welcome = this.pendingWelcome;
      this.pendingWelcome = null;
      this.welcomeState = 'handed';
      this.player.offerStory(welcome, true);
    }
    this.maybeOpenTour();
  }

  /**
   * If the WELCOME's generation failed, it is OWED (O15) — the
   * opening sequence itself is still complete once the debt has
   * discharged, and the tour opens: the filler lane (F12) and the
   * story economy must not wait on a generation retry.
   */
  private maybeOpenTour(): void {
    if (this.opening === 'covered' && this.debt.size === 0 && this.welcomeState === 'none') {
      this.opening = 'open';
      this.notify();
    }
  }

  private expireOpening(): void {
    if (this.opening === 'open' || this.opening === 'failed' || this.phase !== 'active') return;
    // O12: a debt line actively discharging stands the backstop down.
    const current = this.player.current;
    if (current && this.debt.has(current.id) && this.player.isPlaying()) {
      this.backstopTimer = this.clock.setTimeout(() => this.expireOpening(), 15_000);
      return;
    }
    // A debt line that never sounded (resting after a carrier
    // failure, or wedged mid-attempt) is parked unsettled so the
    // element frees up for the F3 proof pair; it flushes first
    // when the latch earns (T8b).
    if (current && this.debt.has(current.id)) {
      this.player.parkCurrent();
    }
    this.opening = 'failed';
    // The WELCOME gate question is retired; a ready WELCOME now flows
    // as a priority story. Debt itself is NOT settled (O10).
    if (this.welcomeState === 'ready' && this.pendingWelcome) {
      const welcome = this.pendingWelcome;
      this.pendingWelcome = null;
      this.welcomeState = 'handed';
      this.player.offerStory(welcome, true);
    }
    void this.runServeCycle('gate-expired');
    this.notify();
  }

  private onFirstLatch(source: LatchSource): void {
    this.emit('unlock_latched', {
      source,
      ms_from_tour_start: this.clock.now() - this.tourStartAt,
    });
    this.player.retryDrive();
  }

  // ------------------------------------------------------------ the WELCOME (O7/O8, S6)

  private async serveOpeningWelcome(): Promise<void> {
    if (this.phase !== 'active') return;
    if (!this.position) {
      // No fix yet: retry shortly — the serve is owed from the tap.
      this.clock.setTimeout(() => void this.serveOpeningWelcome(), 1500);
      return;
    }
    // The entry fix (Nov 7): the start area is resolved AT this
    // position — the welcome's telemetry pairs it (entry_lat /
    // entry_lng) with the generation-time anchor.
    let entryFix = this.position;
    let area = await this.seams.reverseArea(entryFix.lat, entryFix.lng);
    if (this.phase !== 'active') return;
    // City-grain re-resolution (Dec 10, 2026): a first fix
    // whose nearest mapped feature carries no suburb tag
    // resolves to the city alone, and the floor is handed a
    // name with no shelf behind it (the Dec 10 UC opening).
    // Before accepting city grain, re-resolve as fixes
    // sharpen — bounded retries inside the opener's span,
    // each at the latest position — then let the shelf's
    // own intro pins answer (shelfNeighborhoodNear). Only a
    // start that stays city-grain through both keeps the
    // city name.
    for (let retry = 0; !area.neighborhood && retry < OPENING_AREA_RETRIES; retry++) {
      await new Promise<void>(resolve => {
        this.clock.setTimeout(resolve, OPENING_AREA_RETRY_MS);
      });
      if (this.phase !== 'active') return;
      if (!this.position) break;
      entryFix = this.position;
      area = await this.seams.reverseArea(entryFix.lat, entryFix.lng);
      if (this.phase !== 'active') return;
    }
    if (!area.neighborhood) {
      const shelfName = shelfNeighborhoodNear(this.libraryIndex, entryFix.lat, entryFix.lng);
      if (shelfName) area = { ...area, neighborhood: shelfName };
    }
    this.area = area;
    const name = area.neighborhood ?? area.city ?? 'this neighborhood';
    this.welcomeState = 'warming';
    // The attempt's epoch (Dec 8, 2026): filed for the
    // field record; the first-slot guard's own backstop
    // runs from its engagement (see serveCorridor).
    if (this.openingWelcomeAttemptAt === 0) this.openingWelcomeAttemptAt = this.clock.now();
    // Live first (Erik, Oct 30): the opening welcome is generated —
    // custom, ear-catching — but raced against
    // WELCOME_LIVE_DEADLINE_MS. If live fails outright or misses
    // the deadline, the stored shelf intro for the start area
    // serves in its place, so a live outage can no longer silence
    // the first hello the way it did before this fallback existed.
    const liveItem = this.quotaDeadMode()
      ? null
      : await this.generateWelcomeBeforeDeadline(name, this.position, entryFix);
    // Breaker tripped DURING the live race (Dec 31, 2026): a
    // synth welcome queued behind a dead TTS lane dies
    // attempts-exhausted in the queue — discard it now and let
    // the shelf (parent fallback included) serve instead.
    const item = liveItem && this.seams.ttsQuotaTripped() ? null : liveItem;
    if (this.phase !== 'active') return;
    // Q&A discharge (Nov 1 follow-on): the listener asked about
    // the start area while its welcome was warming — the question
    // was the orientation, so no welcome of either kind hands
    // over behind the answer. (At this point in the opening the
    // orientation slot can only have been spent by that
    // discharge: no welcome or area settle can precede the first
    // welcome, and area stories are gated behind the opening.)
    if (this.orientationSpent.has(name.toLowerCase())) {
      this.welcomeState = 'none';
      this.openingWelcomeResolved = true;
      this.maybeOpenTour();
      return;
    }
    if (!item) {
      // The stored fallback, variant-aware (Nov 1): an unheard
      // intro serves its GREETING variant when the shelf holds
      // one (else the plain row). A cross-day-heard intro serves
      // its PLAIN variant when a greeting variant exists — the
      // re-entry voice — and only there: without a greeting
      // variant, the live attempt WAS the alternate-version
      // chance (the doctrine the mid-tour lane follows in
      // serveOwedWelcome), re-serving the heard intro verbatim
      // behind it would repeat the exact telling the listener
      // already knows, and the historical owed/cooldown behavior
      // stands instead (shelfIntroItem returns null for that
      // case, heardIntro=true without a greeting row).
      const heardIntro =
        this.subjectBlockReason(backend.placeKeyOf(name), null) === 'crossday' ||
        this.introHeardCrossDay(name);
      const shelf = await this.shelfIntroItem(name, false, heardIntro, entryFix);
      if (this.phase !== 'active') return;
      if (shelf) {
        // Freeway form discipline (Dec 2, 2026 — Erik's
        // ruling): at freeway pace a full-length opening
        // welcome can be outdated by its own ending — the
        // fitted form wins whenever the projected crossing
        // is shorter than the wait plus the full form's own
        // span (see fitOpeningWelcomeForm). Surface pace is
        // untouched: the window there dwarfs any telling.
        const fitted = await this.fitOpeningWelcomeForm(name, shelf, entryFix, heardIntro);
        if (this.phase !== 'active') return;
        this.welcomeState = 'ready';
        this.pendingWelcome = fitted;
        this.openingWelcomeResolved = true;
        this.openingWelcomeItemId = fitted.id;
        this.afterDebtChange();
        return;
      }
      // The forced first intro (Dec 2, 2026 — Erik's ruling:
      // "the first neighborhood welcome intro should be
      // forced even if its super brief just to situate a
      // user"). Every higher rung has missed — live failed
      // or missed its deadline, and the variant-aware shelf
      // fallback returned null (the heard-crossday-with-no-
      // greeting-variant case above all). Before the opening
      // resolves into the owed/cooldown path with NO
      // situating at all, the floor serves the briefest
      // honest shelf form for the start area (see
      // shelfFloorIntroItem). The situating outranks the
      // anti-repeat doctrine for the FIRST intro only; the
      // owed machinery below stands unchanged for an area
      // the shelf holds nothing for (and for a geo-fenced
      // start, where the shelf is another city's and live
      // was its only honest voice).
      const floor = await this.shelfFloorIntroItem(name, entryFix, heardIntro);
      if (this.phase !== 'active') return;
      if (floor) {
        this.emit('welcome_floor_served', {
          subject: `welcome:${name.toLowerCase()}`,
          angle: floor.item.angleOf ?? null,
          form: floor.form,
          heard_crossday: heardIntro,
          freeway_pace: this.welcomeJudgeSpeedMps() >= FREEWAY_MPS,
          tale_lockout_overridden: floor.taleOverridden,
        });
        this.welcomeState = 'ready';
        this.pendingWelcome = floor.item;
        this.openingWelcomeResolved = true;
        this.openingWelcomeItemId = floor.item.id;
        this.afterDebtChange();
        return;
      }
      // Rung 5 — the micro-hello (Dec 8, 2026 — Erik's
      // ruling, the drive-fixes build): the floor's shelf
      // forms are absent too (the shelf holds no intro
      // material for the start area at all), and the opening
      // STILL may not resolve with no situating. The hello is
      // the cascade's bottom rung: one templated sentence with
      // the area name slotted, synthesized at the serve edge
      // (microHello.ts) — heard state cannot block it, because
      // it repeats nothing but the greeting. It stands INSIDE
      // the floor's jurisdiction, so the geo-fence reaches it
      // exactly as it reaches the floor: abroad, the owed
      // machinery keeps the start (the Dec 2 fence — the
      // shelf is another city's, and a forced hello is still
      // a welcome the fence governs). At home, the owed
      // machinery now stands only behind a hello that itself
      // fails to sound — its settle re-arms the obligation
      // through the ordinary unsounded-welcome branch.
      if (!this.geoFenced()) {
        const hello = await this.microHelloItem(name, 'arrival');
        if (this.phase !== 'active') return;
        this.emit('welcome_floor_served', {
          subject: `welcome:${name.toLowerCase()}`,
          angle: null,
          form: hello.source.kind === 'url' ? 'hello_clip' : 'hello',
          heard_crossday: heardIntro,
          freeway_pace: this.welcomeJudgeSpeedMps() >= FREEWAY_MPS,
          tale_lockout_overridden: false,
        });
        this.welcomeState = 'ready';
        this.pendingWelcome = hello;
        this.openingWelcomeResolved = true;
        this.openingWelcomeItemId = hello.id;
        this.afterDebtChange();
        return;
      }
      this.welcomeState = 'none';
      this.openingWelcomeResolved = true;
      this.owedWelcome = {
        name,
        retryAt: this.clock.now() + WELCOME_COOLDOWN_MS,
        entry: false,
        entryPos: { lat: entryFix.lat, lng: entryFix.lng },
      };
      this.maybeOpenTour();
      return;
    }
    this.welcomeState = 'ready';
    this.pendingWelcome = item;
    this.openingWelcomeResolved = true;
    this.openingWelcomeItemId = item.id;
    this.afterDebtChange();
  }

  /**
   * Build the micro-hello item (Dec 8, 2026; clip rung
   * Dec 13, 2026): the templated one-sentence situating
   * line (microHello.ts), stamped as a welcome so every
   * sounded settle's bookkeeping (heard ledger,
   * welcome-sounded state) flows through the ordinary
   * path. It carries NO anchor: the judge's welcome arms
   * measure anchors, and a hello — which repeats nothing
   * but the greeting — must not be stale-judged into
   * silence by the queue that killed the welcome it
   * replaces. Reserved, like any welcome. The pass-by
   * framing rides the rescue form (the floor's dequeue
   * jurisdiction), where the conversion machinery's
   * exemption already lives.
   *
   * Voice (Dec 13, 2026 — the dead-lane drive): the hello
   * was a synth item, so a dead live lane killed the floor
   * itself. The voice is now chosen by microHelloVoice:
   * a cached synthesis of the exact line (the resolver's
   * own cache, checked here) or live synthesis while the
   * lane stands — both name the place — else a stored
   * fresh-greeting clip, which cannot name the place but
   * always sounds. The rotation key no longer carries
   * the day: a stable line per area+framing is what makes
   * the cached synthesis a durable floor across tours,
   * and the hello repeats nothing but the greeting, so
   * the anti-repeat doctrine has nothing to protect here.
   * A synth hello that dies anyway takes the clip as a
   * second chance at its settle (onStorySettle).
   */
  private async microHelloItem(
    name: string,
    framing: 'arrival' | 'passby',
  ): Promise<AudibleItem> {
    const now = this.clock.now();
    const text = microHelloText(
      name,
      framing,
      daypartWordForHour(new Date(now).getHours()),
      `${name.toLowerCase()}|${framing}`,
    );
    const cached = await this.seams
      .audioCacheHas(this.synthCacheKeyFor(text))
      .catch(() => false);
    const voice = microHelloVoice({
      cachedSynthesisOnDevice: cached,
      synthesisLaneDead: this.seams.synthesisLaneDead(),
    });
    if (voice === 'clip') return this.microHelloClipItem(name, framing);
    const item = this.makeItem({
      kind: 'story',
      label: `Welcome to ${name}`,
      source: { kind: 'synth', text },
      durationSec: estimateSpeechDurationS(text),
      onSettle: rec => this.onStorySettle(item, rec),
      story: {
        subject: `welcome:${name.toLowerCase()}`,
        storySource: 'live',
        microHello: true,
        ...(framing === 'passby' ? { framing } : {}),
        regionAnchored: true,
        generatedAt: now,
        text,
        reserved: true,
        deferrable: false,
      },
    });
    return item;
  }

  /**
   * The hello's pre-rendered rung (Dec 13, 2026): a stored
   * fresh-greeting clip (bucket audio, landing-warmed into
   * the pinned cache) standing in the welcome's place when
   * synthesis cannot sound. Same subject/label/reserved
   * identity as the synth hello, so the welcomed ledger
   * and first-serve bookkeeping are unchanged; the filed
   * form ('hello_clip') is what tells the record the place
   * went unnamed. The pick rotates by area+framing and
   * avoids the greeting this tour already sounded.
   */
  private microHelloClipItem(name: string, framing: 'arrival' | 'passby'): AudibleItem {
    const sounded = this.greetingItem?.label ?? '';
    const pool = GREETINGS_FRESH.filter(line => !sounded.includes(line.text));
    const lines = pool.length > 0 ? pool : GREETINGS_FRESH;
    const line =
      lines[parseInt(hashString(`${name.toLowerCase()}|${framing}|hello-clip`), 16) % lines.length];
    const clip = GREETING_CLIPS[line.id];
    const item = this.makeItem({
      kind: 'story',
      label: `Welcome to ${name}`,
      source: { kind: 'url', url: this.clipSourceUrl(clip.path) },
      durationSec: clip.durationSec,
      onSettle: rec => this.onStorySettle(item, rec),
      story: {
        subject: `welcome:${name.toLowerCase()}`,
        storySource: 'library',
        microHello: true,
        ...(framing === 'passby' ? { framing } : {}),
        regionAnchored: true,
        generatedAt: this.clock.now(),
        text: line.text,
        reserved: true,
        deferrable: false,
      },
    });
    return item;
  }

  /**
   * The opening welcome's dequeue rescue (Dec 8, 2026;
   * re-fit Dec 13, 2026): the stale-dropped opening
   * welcome's replacement, offered at that edge. Voice by
   * lane health:
   *  - Synthesis standing: the pass-by micro-hello naming
   *    the place that went by (the Dec 8 shape, unchanged).
   *  - Synthesis known dead and the driver has resolved
   *    into a DIFFERENT area: re-fit — that area's briefest
   *    shelf welcome (pre-rendered, names the ground he is
   *    actually on, arrival framing true now) serves as
   *    the opening's situating. It takes the opening
   *    welcome's identity, so if IT stale-drops the rescue
   *    re-fires once for its own name — where current area
   *    and stale name coincide, the re-fit cannot loop and
   *    the hello/clip rung answers.
   *  - Otherwise the micro-hello, whose own voice choice
   *    lands on the stored greeting clip while the lane
   *    is dead (microHelloVoice).
   * The place is not marked welcomed here; the rescue
   * item's sounded settle spends it through the ordinary
   * path.
   */
  private async serveOpeningRescue(displayName: string, subject: string): Promise<void> {
    const current = this.area.neighborhood;
    if (
      this.seams.synthesisLaneDead() &&
      current &&
      current.toLowerCase() !== displayName.toLowerCase() &&
      !this.welcomed.has(current.toLowerCase()) &&
      !this.geoFenced()
    ) {
      const floor = await this.shelfFloorIntroItem(
        current,
        this.position ? { lat: this.position.lat, lng: this.position.lng } : null,
        this.introHeardCrossDay(current),
      );
      if (this.phase !== 'active') return;
      if (floor) {
        this.emit('welcome_floor_served', {
          subject: `welcome:${current.toLowerCase()}`,
          angle: floor.item.angleOf ?? null,
          form: 'refit_shelf',
          rescue: 'dequeue',
          heard_crossday: this.introHeardCrossDay(current),
          freeway_pace: this.welcomeJudgeSpeedMps() >= FREEWAY_MPS,
          tale_lockout_overridden: floor.taleOverridden,
        });
        this.openingWelcomeItemId = floor.item.id;
        this.offeredWelcome = { name: current.toLowerCase(), item: floor.item };
        this.player.offerStory(floor.item, true);
        this.reevaluateCurrentAreaWelcome();
        return;
      }
    }
    const hello = await this.microHelloItem(displayName, 'passby');
    if (this.phase !== 'active') return;
    this.emit('welcome_floor_served', {
      subject,
      angle: null,
      form: hello.source.kind === 'url' ? 'hello_clip' : 'hello',
      rescue: 'dequeue',
      heard_crossday: false,
      freeway_pace: this.welcomeJudgeSpeedMps() >= FREEWAY_MPS,
      tale_lockout_overridden: false,
    });
    this.offeredWelcome = { name: subject.slice('welcome:'.length), item: hello };
    this.player.offerStory(hello, true);
    this.reevaluateCurrentAreaWelcome();
  }

  /**
   * The opening welcome's live attempt, raced against
   * WELCOME_LIVE_DEADLINE_MS from generation start: whichever
   * settles first wins. A live result that lands after the
   * deadline is DISCARDED, structurally — generateWelcome only
   * builds the item, and this caller alone serves what the race
   * returns, so a late arrival can never double-serve behind the
   * stored fallback. (Its latency sample still lands, honestly:
   * the fetch did happen.)
   */
  private async generateWelcomeBeforeDeadline(
    name: string,
    at: Position,
    entryFix?: { lat: number; lng: number } | null,
  ): Promise<AudibleItem | null> {
    let timer: unknown = null;
    const deadline = new Promise<null>(resolve => {
      timer = this.clock.setTimeout(() => resolve(null), WELCOME_LIVE_DEADLINE_MS);
    });
    try {
      return await Promise.race([this.generateWelcome(name, at, false, entryFix), deadline]);
    } finally {
      if (timer !== null) this.clock.clearTimeout(timer);
    }
  }

  private async generateWelcome(
    name: string,
    at: Position,
    deferrable = false,
    entryFix?: { lat: number; lng: number } | null,
  ): Promise<AudibleItem | null> {
    const built = await this.buildWelcomeItem(name, at, deferrable, 'arrival', undefined, entryFix);
    return built?.item ?? null;
  }

  /**
   * Build a live welcome item, in arrival framing — or, for a
   * converted pass-by (Nov 5), its short past-tense sibling:
   * same subject, same label, same reserved/deferrable
   * identity; only the prompt's framing and the item's
   * `framing` metadata differ. The fact pack is built unless
   * the caller hands one in — a conversion re-roll reuses the
   * arrival text's pack verbatim (no fact rebuild). A banked
   * fold-in salvage (passbySalvage) rides the prompt as one
   * "just passed" line and is spent by the telling that
   * carries it.
   */
  private async buildWelcomeItem(
    name: string,
    at: Position,
    deferrable: boolean,
    framing: 'arrival' | 'passby',
    packIn?: facts.FactPack,
    entryFix?: { lat: number; lng: number } | null,
  ): Promise<{ item: AudibleItem; pack: facts.FactPack } | null> {
    const pseudo: facts.Candidate = {
      name,
      lat: at.lat,
      lng: at.lng,
      source: 'places',
      types: ['neighborhood'],
      rating: null,
      userRatings: null,
      address: null,
      tier1: false,
      partnerId: null,
      score: 0,
      registry: null,
      distanceM: 0,
    };
    try {
      const pack = packIn ?? (await this.seams.buildFactPack(pseudo, this.area, []));
      // Hook commission (Nov 11, 2026): the OPENING welcome's
      // own fact pack also commissions the hook-question — one
      // parallel call over the same facts, so the welcome that
      // follows can honestly answer the question the hook poses.
      // Opening builds only: an arrival framing with no handed-in
      // pack, while the opening is still priming, on a fresh
      // start. Mid-tour welcomes never commission.
      if (
        framing === 'arrival' &&
        !packIn &&
        !this.hookCommissioned &&
        !this.resumeStart &&
        (this.opening === 'priming' || this.opening === 'welcoming')
      ) {
        this.commissionHook(name, pack);
      }
      const nowIn =
        this.area.neighborhood && this.area.neighborhood.toLowerCase() !== name.toLowerCase()
          ? this.area.neighborhood
          : null;
      const framingLine =
        framing === 'passby'
          ? `NEIGHBORHOOD PASS-BY — the listener has just driven through ${name}${this.area.city ? `, in ${this.area.city}` : ''} at freeway speed and is already beyond it${nowIn ? `, into ${nowIn}` : ''}: the place went by before its welcome could be told. Do NOT welcome the listener to ${name}, and do not speak as if they are arriving or still there. Name the place as it went by — past tense — give the ONE best fact about it, and hand the listener forward to the road ahead. About 15 to 20 seconds spoken: two or three sentences, no more — the neighborhood-intro length exemption does NOT apply to this telling. Never claim which side of the road the place was on.`
          : `NEIGHBORHOOD WELCOME — the first real story of this tour. Welcome the listener to ${name}${this.area.city ? `, in ${this.area.city}` : ''}. This is a neighborhood introduction: what this place is, its character, its story — told to the standard of the neighborhood-intro exemption in your length rules.`;
      const salvage = this.passbySalvage;
      const salvageLine =
        salvage && salvage.name.toLowerCase() !== name.toLowerCase()
          ? `JUST PASSED: on the way here the listener passed ${salvage.name} — ${salvage.fact} Its own welcome could not be told; if it fits naturally, acknowledge it in ONE brief line as a place gone by, and do not dwell on it.`
          : null;
      const prompt = [
        `MODE: ${this.modeName()}`,
        framingLine,
        `FACT PACK:\n${facts.factPackText(pack)}`,
        ...(salvageLine ? [salvageLine] : []),
        this.exclusionsLine(),
        ...(this.toldTales.size > 0 ? [this.toldTalesLine()] : []),
      ].join('\n\n');
      const fetchStart = this.clock.now();
      const text = await this.seams.generateStory(prompt);
      const fetchMs = this.clock.now() - fetchStart;
      this.sampleLatency(this.fetchSamples, fetchMs);
      // Tale lockout (Dec 2, 2026): the briefing above asks the
      // generator not to retell a told tale; this is the check
      // when it does anyway (the Dec 2 field case: the live
      // Barrio Logan welcome retold the corridor lane's Chicano
      // Park tale). A locked text is refused — null, the
      // caller's ordinary failure path (the opening falls to
      // the shelf/floor; an owed welcome re-arms or discharges;
      // a pass-by re-roll reads it as converted-failed). The
      // salvage is NOT spent: the telling never carried it.
      const lockedTale = this.liveTextLockedTale(text);
      if (lockedTale) {
        this.emit('welcome_tale_rejected', {
          subject: `welcome:${name.toLowerCase()}`,
          tale_id: lockedTale,
          framing,
        });
        return null;
      }
      // The salvage is spent by the telling that carried it
      // (cleared only on a successful generation — a failed
      // one told nothing). A salvage naming THIS area is moot
      // the moment the area earns its own welcome.
      if (salvage) this.passbySalvage = null;
      const welcomeAngle = this.generatedAngle('neighborhood_intro_live', text);
      this.writeBackGeneratedText({
        placeName: name, angle: welcomeAngle,
        lat: at.lat, lng: at.lng, text, source: 'welcome',
      });
      const subject = `welcome:${name.toLowerCase()}`;
      const item = this.makeItem({
        kind: 'story',
        label: `Welcome to ${name}`,
        source: { kind: 'synth', text },
        durationSec: estimateSpeechDurationS(text),
        onSettle: rec => this.onStorySettle(item, rec),
        story: {
          subject,
          writebackAngle: welcomeAngle,
          storySource: 'live',
          anchor: { lat: at.lat, lng: at.lng },
          // The entry fix rides the item (Nov 7): sampled where
          // the area was resolved, carried through generation —
          // and through a pass-by conversion's re-roll, which
          // hands the withdrawn item's fix to its replacement.
          ...(entryFix ? { entryAnchor: { lat: entryFix.lat, lng: entryFix.lng } } : {}),
          regionAnchored: true,
          fetchMs,
          generatedAt: this.clock.now(),
          text,
          reserved: true,
          deferrable,
          ...(framing === 'passby' ? { framing } : {}),
        },
      });
      // A live telling that identifies as a registry tale is
      // stamped, so its settle locks the tale for the shelf
      // lanes (tale lockout, Dec 2, 2026).
      this.stampLiveTale(item);
      return { item, pack };
    } catch {
      return null;
    }
  }

  /**
   * The pass-by gate's pace test (Dec 1, 2026 — the tail-fix
   * batch): the crossing the gate judges happened at DRIVING
   * pace when any honest read says so — the instantaneous
   * speed is at freeway pace, OR the judge's smoothed speed
   * is (a decelerating exit still shows the freeway it just
   * left in the trail's window), OR the instantaneous speed
   * is plainly surface driving (PASSBY_SURFACE_FLOOR_MPS and
   * above). What the test still excludes is the Nov 5
   * doctrine's real concern: a sub-5 m/s boundary drift,
   * where an apparent exit is walking-pace noise and the
   * arrival welcome stands.
   */
  private passbyPaceApplies(): boolean {
    if (!this.position) return false;
    return (
      this.position.speedMps >= FREEWAY_MPS ||
      this.welcomeJudgeSpeedMps() >= FREEWAY_MPS ||
      this.position.speedMps >= PASSBY_SURFACE_FLOOR_MPS
    );
  }

  /**
   * Pass-by conversion gate (Nov 5; pace test softened Dec 1,
   * 2026): the driver has EXITED the welcome's area — the
   * resolved neighborhood is now a different one — at driving
   * pace, where an arrival telling would be false by the time
   * it sounds. The Nov 5 form demanded instantaneous freeway
   * speed; the Dec 1 drive refuted it — a driver decelerating
   * off the freeway (28.6 → 10.6 m/s) into his destination
   * crossed places at plain driving pace and the gate read
   * every one of those exits as noise, denying him the
   * pass-by telling each time. DOCTRINE CHANGE, flagged: the
   * pace clause is now passbyPaceApplies (driving pace, three
   * honest reads); the exit clause is unchanged, and below
   * the surface floor a boundary crossing remains noise and
   * the arrival welcome stands, exactly as Nov 5 ruled.
   */
  private passbyExitApplies(name: string): boolean {
    if (!this.position || !this.passbyPaceApplies()) return false;
    const current = this.area.neighborhood;
    return !!current && current.toLowerCase() !== name.toLowerCase();
  }

  /**
   * Fold-in salvage (Nov 5): bank an exited area's lead fact
   * from its untold arrival text, so the next generated
   * welcome can carry the place's one mention as a "just
   * passed" line (buildWelcomeItem spends it). The first
   * unspoken pass is the debt; a second failure behind it
   * does not overwrite it.
   */
  private bankPassbySalvage(name: string, fromItem: AudibleItem): void {
    if (this.passbySalvage) return;
    const fact = fromItem.text ? leadFactFromText(fromItem.text) : null;
    if (fact) this.passbySalvage = { name, fact };
  }

  /**
   * Generate the owed welcome's live item, holding the pass-by
   * conversion's first two checkpoints (Nov 5):
   *  (1) generation start — the area has ALREADY resolved
   *      onward at driving pace (the serve was delayed: the
   *      welcome machinery was busy, or a cooldown matured
   *      across a boundary): the arrival text is never
   *      written; the pass-by text is generated directly, at
   *      no extra call.
   *  (2) text landing — the area resolved onward WHILE the
   *      arrival text was being written: the text is re-rolled
   *      ONCE under the pass-by framing, from the same fact
   *      pack. A failed re-roll is 'converted-failed': the
   *      pass discharges silently (the caller spends it) — an
   *      arrival text for an exited area is the defect itself,
   *      never a fallback — and the exited area's lead fact
   *      banks as fold-in salvage.
   * A plain generation failure is 'failed': the caller's
   * standing semantics (O15 cooldown / silent discharge of a
   * failed alternate) decide what happens to the pass.
   */
  private async generateOwedWelcome(
    name: string,
    entryFix?: { lat: number; lng: number } | null,
  ): Promise<
    { kind: 'item'; item: AudibleItem } | { kind: 'failed' } | { kind: 'converted-failed' }
  > {
    if (!this.position) return { kind: 'failed' };
    const at = this.position;
    const exited = this.passbyExitApplies(name);
    const built = await this.buildWelcomeItem(name, at, true, exited ? 'passby' : 'arrival', undefined, entryFix);
    if (!built) return { kind: 'failed' };
    if (!exited && this.passbyExitApplies(name)) {
      const rerolled = await this.buildWelcomeItem(name, at, true, 'passby', built.pack, entryFix);
      if (!rerolled) {
        this.bankPassbySalvage(name, built.item);
        return { kind: 'converted-failed' };
      }
      this.welcomePacks.set(`welcome:${name.toLowerCase()}`, rerolled.pack);
      return { kind: 'item', item: rerolled.item };
    }
    this.welcomePacks.set(`welcome:${name.toLowerCase()}`, built.pack);
    return { kind: 'item', item: built.item };
  }

  /**
   * The banked neighborhood intro as the owed (mid-tour) WELCOME
   * (Erik, Oct 30): an area entry serves the shelf's pre-rendered
   * intro row — the same row A's serve looks up — instead of
   * generating live, so a mid-tour welcome survives any live outage
   * (quota cap, dead zone, timeout storm). The item carries the
   * welcome subject and the reserved slot, so all welcome
   * bookkeeping (O15 re-arm, the welcomed ledger, the P3 thread
   * exclusion, first-serve classification) treats it exactly as a
   * generated welcome; only its provenance differs, filed honestly
   * in the §8 vocabulary (source 'library', angle
   * 'neighborhood_intro'). Null when the shelf holds no intro for
   * the area, the row carries no audio, or the read fails — the
   * caller then falls back to live generation, unchanged. The
   * OPENING welcome reaches here only as its fallback (Erik,
   * Oct 30): live is tried first there, always — this shelf item
   * serves the first hello solely when live failed or missed its
   * deadline. (The Nov 1 variant rule below refines the heard
   * case: a cross-day-heard intro with a greeting variant on the
   * shelf serves its PLAIN row as the fallback; without one, the
   * historical skip stands.)
   */
  /**
   * The shelf intro item, variant-aware (Nov 1): an area's intro
   * exists in two variants — the GREETING row (angle
   * 'neighborhood_intro_greet': a greeting line ahead of the
   * frozen plain body) for a listener who has never heard the
   * area's intro, and the PLAIN row (angle 'neighborhood_intro')
   * for one who has. `heardIntro` carries the caller's cross-day
   * ruling:
   *  - unheard → the greeting variant when the shelf holds one,
   *    else the plain row (the historical single-variant shelf);
   *  - heard → the PLAIN variant, and only when a greeting
   *    variant exists: the plain row is the re-entry voice, while
   *    an area with no greeting variant keeps the live-alternate
   *    doctrine, so this returns null there and the caller
   *    generates.
   * Both variants share the welcome subject, so welcomed/heard
   * bookkeeping is one ledger; only the filed angle differs,
   * honestly, in the §8 vocabulary. Null when the chosen variant
   * has no row or no audio.
   *
   * A THIRD variant joins the family on Nov 28, 2026 (the
   * Half-2 contract at ENTRY_WELCOME_ANGLE): the entry-anchored
   * row, selected ahead of both heard-state variants when the
   * driver is already deep inside (see the selection rule at
   * the choice below). Same subject, same ledger — the family
   * spend is shared, exactly like a corridor rotation pair.
   */
  /**
   * Intro rows for a welcome, with the parent-neighborhood
   * fallback (Dec 31, 2026): exact-name rows when the shelf
   * holds any; otherwise the nearest parent intro pin's rows
   * (Costa Verde → University City), filed on
   * welcome_parent_fallback. servedName is the parent's name
   * for the honest label; the subject stays the geocoded area.
   */
  private async introRowsForWelcome(
    name: string,
    entryPos?: { lat: number; lng: number } | null,
  ): Promise<{ rows: backend.IntroRows; servedName: string; parent: boolean }> {
    const rows = await this.seams.fetchIntroRows(name);
    if (rows.plain || rows.greet || rows.entry) {
      return { rows, servedName: name, parent: false };
    }
    // Parent fallback jurisdiction: the opening cascade or
    // quota-dead mode. Mid-tour with live standing, generation
    // is the sub-neighborhood's proper voice — a parent intro
    // there re-welcomes ground already crossed (WF-2b).
    if (!this.quotaDeadMode() && this.openingWelcomeResolved) {
      return { rows, servedName: name, parent: false };
    }
    const at = this.position ?? entryPos;
    if (at) {
      const parent = parentShelfNeighborhoodNear(this.libraryIndex, at.lat, at.lng, name);
      if (
        parent &&
        !this.welcomed.has(parent.name.toLowerCase()) &&
        !this.orientationServed.has(parent.name.toLowerCase()) &&
        !this.introHeardCrossDay(parent.name) &&
        this.subjectBlockReason(backend.placeKeyOf(parent.name), null) !== 'crossday'
      ) {
        const parentRows = await this.seams.fetchIntroRows(parent.name);
        if (parentRows.plain || parentRows.greet || parentRows.entry) {
          this.emit('welcome_parent_fallback', {
            subject: `welcome:${name.toLowerCase()}`,
            requested: name,
            served: parent.name,
            distance_m: Math.round(parent.distM),
            quota_dead: this.quotaDeadMode(),
          });
          return { rows: parentRows, servedName: parent.name, parent: true };
        }
      }
    }
    return { rows, servedName: name, parent: false };
  }

  private async shelfIntroItem(
    name: string,
    deferrable = false,
    heardIntro = false,
    entryPos?: { lat: number; lng: number } | null,
    fitToCrossing = false,
  ): Promise<AudibleItem | null> {
    // Geo-fence (Dec 2, 2026): the shelf's intros are home-region
    // rows — in another city they must not serve, even under a
    // colliding area name. Null here hands the welcome to live
    // generation, which speaks for the ground the driver is on.
    if (this.geoFenced()) return null;
    const { rows, servedName, parent } = await this.introRowsForWelcome(name, entryPos);
    if (parent) {
      heardIntro =
        this.subjectBlockReason(backend.placeKeyOf(servedName), null) === 'crossday' ||
        this.introHeardCrossDay(servedName);
    }
    // Entry-variant selection (Nov 28, 2026 — the Half-2
    // contract's selection rule): the ENTRY-ANCHORED variant
    // (ENTRY_WELCOME_ANGLE) is preferred when the car is
    // already inside — the current fix stands beyond the
    // footprint radius from the entry fix, so the entry
    // moment has passed and an arrival-framed original would
    // speak to a moment the driver is no longer in. At
    // approach (near the entry fix, or no entry fix on
    // record) the ORIGINAL serves, in its heard-state variant
    // below. One variant per place on the shelf; where no
    // entry row exists, selection is exactly the historical
    // rule.
    const deepInside =
      !!entryPos &&
      !!this.position &&
      calculateDistance(this.position.lat, this.position.lng, entryPos.lat, entryPos.lng) >
        WELCOME_FOOTPRINT_RADIUS_M;
    // Fit selection (Dec 1, 2026): a caller fitting the welcome
    // to a closing crossing (fitWelcomeFormToCrossing) takes
    // the entry variant on the same terms as the deep-inside
    // rule — the entry telling is the form written to stay
    // true across the whole crossing, which is exactly the
    // form a long queue wait calls for.
    const chosen =
      (deepInside || fitToCrossing) && rows.entry
        ? rows.entry
        : heardIntro
          ? rows.greet
            ? rows.plain
            : null
          : (rows.greet ?? rows.plain);
    if (!chosen || !chosen.audio_path) return null;
    // Tale lockout (Dec 2, 2026): when the doctrine's chosen
    // variant carries a tale already told this tour, the other
    // base variants are tried (entry, greet, plain order) before
    // the lane gives up — a different telling of the area beats
    // a retold tale. The deliberate null above is NOT lockout
    // and is not resurrected by this alternation: a heard intro
    // with no greeting variant stays null (that silence is the
    // anti-repeat doctrine; the opening's floor is its answer).
    // When every variant carries the told tale, null — the
    // caller's next rung is the fall-through (live generation,
    // briefed with the told tales; the floor at the opening).
    let chosenRow = chosen;
    if (this.rowTaleLocked(chosenRow)) {
      const alternates = [rows.entry, rows.greet, rows.plain].filter(
        (r): r is backend.LibraryRow => !!r && r !== chosenRow && !!r.audio_path,
      );
      const unlocked = alternates.find(r => !this.rowTaleLocked(r));
      if (!unlocked) return null;
      chosenRow = unlocked;
    }
    let row = chosenRow;
    // Version assignment (Nov 15, 2026): the welcome lane
    // shares the serve cycle's density rule via versionedEntry
    // — where the shelf holds a short cut of the chosen intro
    // variant and the ground here is dense, the CUT is the
    // welcome that serves. The variant choice above is
    // untouched (greeting vs plain is the heard-state's call);
    // the version choice applies to whichever variant won.
    // Where no twin exists — 174 of 188 welcome places today —
    // the chosen row serves exactly as before.
    const baseEntry = this.libraryIndex.find(
      e => e.place_key === chosenRow.place_key && e.angle === chosenRow.angle,
    );
    if (baseEntry) {
      let serveEntry = this.versionedEntry(baseEntry);
      // Fit forcing (Dec 1, 2026): when the caller is fitting
      // the welcome to a closing crossing and the density rule
      // left the full version standing, an undealt short-cut
      // twin still serves — the shorter telling is the form
      // that fits the window the queue leaves behind it.
      if (fitToCrossing && serveEntry === baseEntry) {
        const dealt = this.dealtAngles.get(baseEntry.place_key) ?? new Set<string>();
        const twin = this.libraryIndex.find(
          e =>
            e.place_key === baseEntry.place_key &&
            e.angle === baseEntry.angle + SHORT_CUT_SUFFIX &&
            !dealt.has(e.angle),
        );
        if (twin) serveEntry = twin;
      }
      if (serveEntry.angle !== chosenRow.angle) {
        const twinRow = await this.seams.fetchLibraryRow(serveEntry.place_key, serveEntry.angle);
        if (twinRow && twinRow.audio_path) row = twinRow;
      }
    }
    const item = this.makeItem({
      kind: 'story',
      label: `Welcome to ${servedName}`,
      source: { kind: 'url', url: this.seams.bucketUrl(row.audio_path) },
      durationSec:
        shortCutDurationSecFor(row.place_key, row.angle) ?? estimateSpeechDurationS(row.story_text),
      onSettle: rec => this.onStorySettle(item, rec),
      tempo: { placeKey: row.place_key, angle: row.angle },
      story: {
        subject: `welcome:${name.toLowerCase()}`,
        // The row's own angle, honestly: a base variant on the
        // historical path (fetchIntroRows returns only the two
        // base angles, so this is the old ternary's value), the
        // twin's ' (short cut)' angle when a cut serves.
        angleOf: row.angle,
        storySource: 'library',
        // The entry variant's anchor is the ENTRY POINT, not
        // the row's centroid pin (Nov 28, 2026 — the Half-2
        // contract): judgeStory's entry register measures
        // boundary distance from where this drive crossed in,
        // which is what makes the variant servable across the
        // whole crossing window. Selection only picks the
        // variant when an entry fix is on record; the row pin
        // is the floor when one is not.
        anchor:
          isEntryWelcomeAngle(row.angle) && entryPos
            ? { lat: entryPos.lat, lng: entryPos.lng }
            : { lat: row.lat, lng: row.lng },
        regionAnchored: true,
        // The obligation's entry fix rides the shelf item too
        // (Nov 28, 2026): a stale judgment's conversion and
        // re-arm read it exactly as they read a live item's.
        ...(entryPos ? { entryAnchor: { lat: entryPos.lat, lng: entryPos.lng } } : {}),
        generatedAt: this.clock.now(),
        text: row.story_text,
        taleId: taleIdForRow(row.place_key, row.angle),
        reserved: true,
        deferrable,
      },
    });
    return item;
  }

  /**
   * The forced first intro's floor (Dec 2, 2026 — Erik's
   * ruling): the LAST rung of the opening welcome cascade,
   * reached only when live missed and the variant-aware
   * shelf fallback (shelfIntroItem) returned null. The
   * opening must never resolve with no situating at all, so
   * the floor serves a BRIEF form for the start area from
   * the shelf side — it never waits on live generation.
   *
   * The cascade, first available wins:
   *  1. the entry variant's short cut — the briefest
   *     entry-anchored form;
   *  2. a base variant's short cut (the heard-state's own
   *     variant first: plain's cut for a heard intro, the
   *     greeting's cut otherwise);
   *  3. the entry variant itself — the fitted form, written
   *     to stay true across the whole crossing;
   *  4. the briefest base row (greet/plain) by duration.
   * Rung 4 is where Erik's ruling bites: when the floor's
   * only material is a telling the driver heard cross-day
   * (the fallback's deliberate null), the briefest form
   * still serves — the situating outranks the anti-repeat
   * doctrine for the FIRST intro only. Rungs 1–3 are why a
   * full-length form can never win at freeway pace while
   * any brief or fitted form exists; rung 4 fires at any
   * pace when it is the only material, because the floor's
   * invariant is never-nothing (the degenerate case files
   * itself in telemetry: form 'briefest' + freeway_pace).
   *
   * The geo-fence stands: in another city the shelf is not
   * this ground's to give, so the floor returns null and
   * the owed machinery keeps the start — live was that
   * city's only honest voice. Null likewise when the shelf
   * holds no intro material for the area at all.
   *
   * Tale lockout (Dec 2, 2026): the cascade runs as a
   * two-pass pick — the first form whose tale has not sounded
   * this tour, else the cascade's first form with the
   * override filed on welcome_floor_served. The floor fires
   * during the opening, before any telling can have sounded,
   * so on a real drive the told set is empty here; the pass
   * structure is the guarantee that a future caller reaching
   * the floor mid-tour still cannot be silenced by lockout.
   */
  private async shelfFloorIntroItem(
    name: string,
    entryPos?: { lat: number; lng: number } | null,
    heardIntro = false,
  ): Promise<{ item: AudibleItem; form: string; taleOverridden: boolean; servedName: string } | null> {
    if (this.geoFenced()) return null;
    const { rows, servedName, parent } = await this.introRowsForWelcome(name, entryPos);
    if (parent) {
      heardIntro =
        this.subjectBlockReason(backend.placeKeyOf(servedName), null) === 'crossday' ||
        this.introHeardCrossDay(servedName);
    }
    const bases: { row: backend.LibraryRow; variant: 'entry' | 'greet' | 'plain' }[] = [];
    if (rows.entry?.audio_path) bases.push({ row: rows.entry, variant: 'entry' });
    if (rows.greet?.audio_path) bases.push({ row: rows.greet, variant: 'greet' });
    if (rows.plain?.audio_path) bases.push({ row: rows.plain, variant: 'plain' });
    if (bases.length === 0) return null;
    const durationOf = (row: backend.LibraryRow): number =>
      shortCutDurationSecFor(row.place_key, row.angle) ?? estimateSpeechDurationS(row.story_text);
    // Short-cut twins, discovered through the index exactly
    // as shelfIntroItem's fit forcing discovers them.
    const cuts: { row: backend.LibraryRow; variant: 'entry' | 'greet' | 'plain' }[] = [];
    for (const base of bases) {
      const twin = this.libraryIndex.find(
        e => e.place_key === base.row.place_key && e.angle === base.row.angle + SHORT_CUT_SUFFIX,
      );
      if (!twin) continue;
      const cutRow = await this.seams.fetchLibraryRow(twin.place_key, twin.angle);
      if (cutRow?.audio_path) cuts.push({ row: cutRow, variant: base.variant });
    }
    const pick = (
      row: backend.LibraryRow,
      form: string,
    ): { item: AudibleItem; form: string; taleOverridden: boolean; servedName: string } | null => {
      const item = this.makeItem({
        kind: 'story',
        label: `Welcome to ${servedName}`,
        source: { kind: 'url', url: this.seams.bucketUrl(row.audio_path as string) },
        durationSec: durationOf(row),
        onSettle: rec => this.onStorySettle(item, rec),
        tempo: { placeKey: row.place_key, angle: row.angle },
        story: {
          subject: `welcome:${name.toLowerCase()}`,
          angleOf: row.angle,
          storySource: 'library',
          // The entry register, exactly as shelfIntroItem
          // anchors it: an entry-family row judges from the
          // entry point; any other floor row from its pin.
          anchor:
            isEntryWelcomeAngle(row.angle) && entryPos
              ? { lat: entryPos.lat, lng: entryPos.lng }
              : { lat: row.lat, lng: row.lng },
          regionAnchored: true,
          ...(entryPos ? { entryAnchor: { lat: entryPos.lat, lng: entryPos.lng } } : {}),
          generatedAt: this.clock.now(),
          text: row.story_text,
          taleId: taleIdForRow(row.place_key, row.angle),
          reserved: true,
          deferrable: false,
        },
      });
      return { item, form, taleOverridden: false, servedName };
    };
    // The cascade as an ordered form list (the order above is
    // unchanged), then the tale-lockout pick over it (Dec 2,
    // 2026): pass 1 takes the first form whose tale has not
    // sounded this tour; if EVERY form carries a told tale,
    // pass 2 serves the cascade's first form anyway and flags
    // the override — the floor's invariant is never-nothing,
    // so lockout may change WHICH form serves, never WHETHER.
    // (On a fresh tour the told set is empty at the opening, so
    // pass 1 is the cascade exactly as built; the two-pass
    // shape is the structural guarantee, exercised by fixture.)
    const ordered: { row: backend.LibraryRow; form: string; taleId: string | null }[] = [];
    const entryCut = cuts.find(c => c.variant === 'entry');
    if (entryCut) {
      ordered.push({
        row: entryCut.row,
        form: 'entry_cut',
        taleId: taleIdForRow(entryCut.row.place_key, entryCut.row.angle),
      });
    }
    const variantOrder: ('entry' | 'greet' | 'plain')[] = heardIntro
      ? ['plain', 'greet', 'entry']
      : ['greet', 'plain', 'entry'];
    for (const variant of variantOrder) {
      const cut = cuts.find(c => c.variant === variant);
      if (cut) {
        ordered.push({
          row: cut.row,
          form: 'cut',
          taleId: taleIdForRow(cut.row.place_key, cut.row.angle),
        });
        break;
      }
    }
    const entryBase = bases.find(b => b.variant === 'entry');
    if (entryBase) {
      ordered.push({
        row: entryBase.row,
        form: 'entry',
        taleId: taleIdForRow(entryBase.row.place_key, entryBase.row.angle),
      });
    }
    const briefest = bases
      .filter(b => b.variant !== 'entry')
      .sort((a, b) => durationOf(a.row) - durationOf(b.row))[0];
    if (briefest) {
      ordered.push({
        row: briefest.row,
        form: 'briefest',
        taleId: taleIdForRow(briefest.row.place_key, briefest.row.angle),
      });
    }
    // Full-intro preference (Dec 31, 2026): at surface pace the
    // floor serves the FULL library intro before any cut or
    // brief form — a 4.8s greet undersells the situating beat
    // (the Costa Verde drive). Freeway pace keeps the brief
    // cascade above; full forms stand last there.
    for (const variant of variantOrder) {
      const base = bases.find(b => b.variant === variant);
      if (base && !ordered.some(o => o.row === base.row)) {
        ordered.push({
          row: base.row,
          form: `full_${variant}`,
          taleId: taleIdForRow(base.row.place_key, base.row.angle),
        });
      }
    }
    if (this.welcomeJudgeSpeedMps() < FREEWAY_MPS) {
      const fullRank = (form: string) =>
        form.startsWith('full_') ? variantOrder.indexOf(form.slice(5) as 'entry' | 'greet' | 'plain') : 99;
      ordered.sort((a, b) => fullRank(a.form) - fullRank(b.form));
    }
    const chosen = pickFloorForm(ordered, new Set(this.toldTales.keys()));
    if (!chosen) return null;
    const result = pick(chosen.pick.row, chosen.pick.form);
    if (result) result.taleOverridden = chosen.overridden;
    return result;
  }

  /**
   * Has this listener heard the area's intro on a previous day?
   * The cross-day ledger files tellings under the item's label
   * (recordHeard): a WELCOME telling lands as 'Welcome to X',
   * while a generic area story lands as the bare area name — the
   * subject block check keys only the latter, so a welcome's own
   * telling would never mark its area heard. Both filings mean
   * the intro was heard; the variant rule consults both. An area
   * welcomed THIS tour is an in-tour state, never a cross-day one.
   */
  private introHeardCrossDay(name: string): boolean {
    if (this.welcomed.has(name.toLowerCase())) return false;
    return (
      this.heardTopics.has(backend.placeKeyOf(name)) ||
      this.heardTopics.has(backend.placeKeyOf(`Welcome to ${name}`))
    );
  }

  private async trackNeighborhood(pos: Position): Promise<void> {
    if (
      this.areaResolvedAt &&
      calculateDistance(pos.lat, pos.lng, this.areaResolvedAt.lat, this.areaResolvedAt.lng) < 300
    ) {
      return;
    }
    this.areaResolvedAt = pos;
    let area = await this.seams.reverseArea(pos.lat, pos.lng);
    // Shelf-anchored fallback (Dec 10, 2026): the geocoder
    // silent at neighbourhood grain inside a shelf
    // neighbourhood — its intro pins answer, under the same
    // strict geometry as the opening's (shelfNeighborhoodNear).
    if (!area.neighborhood) {
      const shelfName = shelfNeighborhoodNear(this.libraryIndex, pos.lat, pos.lng);
      if (shelfName) area = { ...area, neighborhood: shelfName };
    }
    const previous = this.area.neighborhood;
    this.area = area;
    const name = area.neighborhood;
    if (!name || name === previous) return;
    const key = name.toLowerCase();
    // A fresh entry re-opens the area's orientation slot (Nov 1):
    // whatever a previous pass spent does not bind this one.
    this.orientationSpent.delete(key);
    // A deferred parent welcome for any OTHER area dies with this
    // entry: the deferral was a hypothesis about this ground, and
    // the ground has answered otherwise. (A deferred record for
    // THIS area cannot stand here — it is created only by entering
    // it, and re-entering it is a new evaluation below.)
    if (this.deferredWelcome && this.deferredWelcome.name.toLowerCase() !== key) {
      this.deferredWelcome = null;
    }
    // Pass-by conversion, checkpoint 3 (Nov 5): the area has
    // resolved onward while an earlier area's live welcome
    // still waits unsounded — the Nov 5 Bay Ho shape, where
    // the exit happened during the welcome's long queue wait
    // behind a playing story. Withdraw and re-tell it as a
    // pass-by (see maybeConvertWaitingWelcome).
    this.maybeConvertWaitingWelcome();
    // Stale-conversion watch (Nov 28, 2026): a shelf welcome
    // judged stale beyond its footprint left a watch behind
    // (see onStorySettle outcome (c)). This area change IS
    // the exit it waited for: at driving pace the pass-by
    // conversion fires now; below it, the moment passes and
    // the watch lapses — either way the change consumes it.
    // (The pace read is the gate's own — passbyPaceApplies,
    // softened Dec 1, 2026: a decelerating exit onto surface
    // streets fires the watch exactly as a freeway exit does.)
    // A change BACK into the watched place is no exit: the
    // watch lapses and the fresh entry's own obligation (the
    // O14 block below) re-owes the full welcome, unspent.
    if (this.staleConversionWatch) {
      const watch = this.staleConversionWatch;
      this.staleConversionWatch = null;
      if (watch.name.toLowerCase() !== key && this.position && this.passbyPaceApplies()) {
        void this.convertStaleWelcome(watch.name, watch.entryPos);
      }
    }
    // O14: entering an unwelcomed neighborhood creates an owed WELCOME.
    if (
      this.phase === 'active' &&
      (this.opening === 'open' || this.opening === 'failed') &&
      !this.welcomed.has(key) &&
      !this.welcomeServing
    ) {
      // Nested-area deferral (Nov 1): an entry that falls inside
      // the footprint of the area just welcomed on entry — the
      // Costa Verde → University City shape, a district nested in
      // its enclosing neighborhood — does not fire a second
      // welcome routine for the same ground. The parent welcome
      // defers (checkDeferredWelcome matures it): it becomes owed
      // only if the driver leaves the child's footprint yet
      // remains in the parent for a sustained dwell. The anchor
      // is an ENTRY welcome's, never the opening welcome's: the
      // start area is where every tour begins, and a genuine
      // first move out of it (University City → Clairemont) is a
      // new neighborhood, not a nesting artifact.
      const anchor = this.entryWelcomeAnchor;
      if (
        anchor &&
        anchor.name !== key &&
        calculateDistance(pos.lat, pos.lng, anchor.lat, anchor.lng) < NESTED_AREA_RADIUS_M
      ) {
        this.deferredWelcome = {
          name,
          since: this.clock.now(),
          entryPos: { lat: pos.lat, lng: pos.lng },
        };
        // A serve cycle with the new area in hand: named places
        // and corridors may serve as usual — only the area's
        // orientation voices (its welcome, and the generic area
        // story in serveAreaStory) hold for the deferral.
        void this.runServeCycle('area-deferred');
      } else {
        this.owedWelcome = {
          name,
          retryAt: 0,
          entry: true,
          entryPos: { lat: pos.lat, lng: pos.lng },
        };
        void this.serveOwedWelcome();
      }
    }
    this.notify();
  }

  /**
   * Nested-area deferral maturity (Nov 1): a deferred parent
   * welcome becomes owed only when the driver is genuinely out
   * of the child — beyond its anchor's footprint radius — yet
   * has remained in the parent for the full dwell. Judged on the
   * 1 s tick against the last resolved area; any area change has
   * already discharged or re-armed the record in
   * trackNeighborhood.
   */
  private checkDeferredWelcome(): void {
    const deferred = this.deferredWelcome;
    if (!deferred || !this.position) return;
    const current = this.area.neighborhood;
    if (!current || current.toLowerCase() !== deferred.name.toLowerCase()) return;
    if (this.clock.now() - deferred.since < PARENT_DWELL_MS) return;
    const anchor = this.entryWelcomeAnchor;
    if (
      anchor &&
      calculateDistance(this.position.lat, this.position.lng, anchor.lat, anchor.lng) <
        NESTED_AREA_RADIUS_M
    ) {
      return; // still inside the child's footprint
    }
    this.deferredWelcome = null;
    const key = deferred.name.toLowerCase();
    if (this.welcomed.has(key) || this.welcomeServing || this.welcomeOffered) return;
    this.owedWelcome = {
      name: deferred.name,
      retryAt: 0,
      entry: true,
      entryPos: deferred.entryPos,
    };
    void this.serveOwedWelcome();
  }

  /**
   * Post-settle area re-evaluation (Dec 1, 2026 — the tail-fix
   * batch, Erik's ruling): when a welcome settles — sounded,
   * stale, or converted — re-ask the question the single-slot
   * obligation never re-asked: WHERE IS THE DRIVER NOW, and is
   * that place welcomed? Obligations are born only at the
   * area-change instant (trackNeighborhood's O14 block), and
   * only when the lane is idle at that instant; an area entered
   * while another welcome was serving, offered, or settling
   * got no obligation at all, and the occupying welcome's
   * settle then wrote the single slot for its OWN area —
   * overwriting or never creating the entered area's record.
   * The Dec 1 drive's tail was exactly that shape: Downtown's
   * welcome occupied the lane from offer to stale settle while
   * the driver exited into Sherman Heights and Barrio Logan;
   * both held complete shelves and produced zero welcome
   * events. This re-evaluation runs at every welcome settle
   * (onStorySettle calls it on each of its welcome paths), so
   * an area entered during another welcome's occupation gets
   * its obligation created at the settle rather than never.
   *
   * Discipline: it raises only for the CURRENT resolved area,
   * only while no welcome is serving, offered, or converting,
   * and it never disturbs a record that already names the
   * current area. A standing record for a DIFFERENT area is
   * replaced: the driver is not there anymore, that area was
   * never marked welcomed, and a genuine re-entry re-owes it
   * through O14 as always. The stale-conversion watch keeps
   * sole ownership of its place (a watched place's fate is
   * the conversion, not a fresh obligation), and a standing
   * O14 deferral for the current area keeps its maturity
   * path. There is deliberately NO nested-area deferral
   * here: that doctrine guards the entry INSTANT (a resolver
   * artifact while a child's welcome sounds), which O14
   * already owns; at a settle, the occupation that blocked
   * the entry is itself the dwell the deferral would have
   * demanded — and a sounded pass-by conversion anchors at
   * the driver's position in the NEXT area, so a deferral
   * test here would misread the current area as the
   * conversion's "parent" and strand it forever (the
   * TF-2a replay caught exactly that). serveOwedWelcome
   * re-judges everything it serves (heard discipline,
   * orientation slot), so raising here can never double-serve.
   */
  private reevaluateCurrentAreaWelcome(): void {
    if (this.phase !== 'active') return;
    if (this.opening !== 'open' && this.opening !== 'failed') return;
    if (this.welcomeServing || this.welcomeOffered || this.welcomeConversionInFlight > 0) return;
    if (!this.position) return;
    const current = this.area.neighborhood;
    if (!current) return;
    const key = current.toLowerCase();
    if (this.welcomed.has(key)) return;
    if (this.staleConversionWatch?.name.toLowerCase() === key) return;
    if (this.deferredWelcome?.name.toLowerCase() === key) return;
    if (this.owedWelcome?.name.toLowerCase() === key) return;
    this.owedWelcome = {
      name: current,
      retryAt: 0,
      entry: true,
      // The entry fix is the settle-time position: the true
      // entry instant passed unrecorded while the lane was
      // occupied, and this fix — the driver inside the place,
      // now — is the honest anchor the record can still carry.
      entryPos: { lat: this.position.lat, lng: this.position.lng },
    };
    void this.serveOwedWelcome();
  }

  /**
   * Fit the OPENING welcome's form to its crossing (Dec 2,
   * 2026 — Erik's highway refinement, strengthening the
   * Dec 1 fit for the opening): on the highway, a long
   * neighborhood welcome is outdated by its own ending —
   * the driver has blown through the neighborhood before
   * the telling (and its end-loaded "welcome") lands. The
   * Dec 1 fit prices the QUEUE WAIT against the crossing;
   * the opening's wait is only the greeting/opener debt,
   * so the test here adds the full form's OWN span: when
   * wait + span overruns the crossing that remains (the
   * footprint's span less the ground covered from the
   * entry fix, priced at the judge's smoothed speed), the
   * fitted form — the entry variant, else the short cut,
   * via shelfIntroItem's fit selection — serves instead.
   * At surface pace the window dwarfs any telling, so the
   * full form stands exactly as before. Live opening
   * welcomes are untouched: they keep their conversion
   * rescues, as Dec 1 ruled. The swap files the same
   * welcome_form_fitted event as the mid-tour fit, with
   * span_s and opening fields added so field diagnoses can
   * tell the two fits apart.
   */
  private async fitOpeningWelcomeForm(
    name: string,
    item: AudibleItem,
    entryPos?: { lat: number; lng: number } | null,
    heardIntro = false,
  ): Promise<AudibleItem> {
    if (item.storySource !== 'library') return item;
    if (item.framing === 'passby' || isEntryWelcomeAngle(item.angleOf)) return item;
    if (isShortCutAngle(item.angleOf ?? '')) return item;
    if (!this.position) return item;
    const judgeSpeed = this.welcomeJudgeSpeedMps();
    if (judgeSpeed < 1) return item;
    let waitSec = 0;
    const sounding = this.player.current;
    if (sounding) {
      waitSec = this.soundedRemainderSec(sounding);
    }
    const waiting = this.player.waitingStory;
    if (waiting && waiting !== item) waitSec += this.soundedSpanSec(waiting);
    const traveledM = entryPos
      ? calculateDistance(entryPos.lat, entryPos.lng, this.position.lat, this.position.lng)
      : 0;
    const windowSec = Math.max(0, 2 * WELCOME_FOOTPRINT_RADIUS_M - traveledM) / judgeSpeed;
    if (waitSec + this.soundedSpanSec(item) <= windowSec) return item;
    const fitted = await this.shelfIntroItem(name, false, heardIntro, entryPos, true);
    if (!fitted || fitted.angleOf === item.angleOf) return item;
    this.emit('welcome_form_fitted', {
      subject: `welcome:${name.toLowerCase()}`,
      from_angle: item.angleOf ?? null,
      to_angle: fitted.angleOf ?? null,
      wait_s: Math.round(waitSec),
      window_s: Math.round(windowSec),
      span_s: Math.round(this.soundedSpanSec(item)),
      opening: true,
    });
    return fitted;
  }

  /**
   * Fit the welcome's FORM to the crossing that remains
   * (Dec 1, 2026 — the tail-fix batch, Erik's ruling): a
   * welcome must not queue at full length behind a story
   * longer than the crossing it belongs to. On the Dec 1
   * drive, welcomes waited 111–139 s behind single corridor
   * stories — longer than their whole freeway crossings — so
   * the arrival framing was no longer true when the channel
   * freed: the live ones converted in the queue, the shelf
   * one (Bay Park) was judged stale at dequeue and converted
   * there. The Nov 28 batch changed a late welcome's FATE;
   * this changes its form BEFORE the wait is spent.
   *
   * The projection, at offer time: the WAIT (the sounding
   * item's remaining span, plus a waiting story ahead of the
   * welcome in the slot) against the WINDOW (the crossing
   * that remains — the footprint's span less the ground
   * already covered from the entry fix, priced at the
   * judge's smoothed speed). When the wait overruns the
   * window, the frozen arrival form is swapped for the form
   * written to span the whole crossing: the entry-anchored
   * variant where the shelf holds one, else the chosen
   * variant's short cut (shelfIntroItem's fit selection).
   * The story ahead KEEPS its slot throughout — the Nov 28
   * committed-item doctrine is untouched; only the welcome's
   * form changes, never the corridor's commitment. Live
   * welcomes keep their existing rescues (the conversion
   * checkpoints judge them in the queue); a shelf welcome
   * already in the entry register, or already a pass-by,
   * already fits by construction.
   */
  private async fitWelcomeFormToCrossing(
    name: string,
    item: AudibleItem,
    entryPos?: { lat: number; lng: number } | null,
    heardIntro = false,
  ): Promise<AudibleItem> {
    if (item.storySource !== 'library') return item;
    if (item.framing === 'passby' || isEntryWelcomeAngle(item.angleOf)) return item;
    if (!this.position) return item;
    let waitSec = 0;
    const sounding = this.player.current;
    if (sounding) {
      waitSec = this.soundedRemainderSec(sounding);
    }
    const waiting = this.player.waitingStory;
    if (waiting && waiting !== item) waitSec += this.soundedSpanSec(waiting);
    if (waitSec <= 0) return item;
    const judgeSpeed = this.welcomeJudgeSpeedMps();
    if (judgeSpeed < 1) return item;
    const traveledM = entryPos
      ? calculateDistance(entryPos.lat, entryPos.lng, this.position.lat, this.position.lng)
      : 0;
    const windowSec = Math.max(0, 2 * WELCOME_FOOTPRINT_RADIUS_M - traveledM) / judgeSpeed;
    if (waitSec <= windowSec) return item;
    const fitted = await this.shelfIntroItem(name, true, heardIntro, entryPos, true);
    if (!fitted || fitted.angleOf === item.angleOf) return item;
    this.emit('welcome_form_fitted', {
      subject: `welcome:${name.toLowerCase()}`,
      from_angle: item.angleOf ?? null,
      to_angle: fitted.angleOf ?? null,
      wait_s: Math.round(waitSec),
      window_s: Math.round(windowSec),
    });
    return fitted;
  }

  private async serveOwedWelcome(): Promise<void> {
    if (!this.owedWelcome || this.welcomeServing || this.welcomeOffered || !this.position) return;
    if (this.clock.now() < this.owedWelcome.retryAt) return;
    // Welcome dedupe (Dec 30, 2026): an entry welcome inside the
    // window after a sounded welcome defers (not discharges) unless
    // crossing at driving pace — two hellos in six minutes with no
    // landmark between reads as random sequencing.
    if (
      this.owedWelcome.entry &&
      this.counts.storiesPlayed <= 1 &&
      this.lastWelcomeWasMicro &&
      this.lastWelcomeSoundedAt > 0 &&
      this.clock.now() - this.lastWelcomeSoundedAt < WELCOME_DEDUPE_MS &&
      (this.position?.speedMps ?? 0) < FREEWAY_MPS
    ) {
      this.owedWelcome = {
        ...this.owedWelcome,
        retryAt: this.lastWelcomeSoundedAt + WELCOME_DEDUPE_MS,
      };
      return;
    }
    const { name } = this.owedWelcome;
    // The obligation's entry fix (Nov 7), captured before any
    // await can replace the record: a live generation below
    // stamps it onto the welcome item.
    const entryPos = this.owedWelcome.entryPos;
    // Heard discipline (Erik, Oct 30, extended same day): WHY the
    // area's subject is blocked decides the welcome.
    const block = this.subjectBlockReason(backend.placeKeyOf(name), null);
    if (block !== null && block !== 'crossday') {
      // (i) An in-tour state — welcomed or told this tour, in
      // flight, or judge-dropped at this spot: NO welcome of
      // either kind. The area is treated as welcomed and the owed
      // record discharged; silence is correct.
      this.welcomed.add(name.toLowerCase());
      this.owedWelcome = null;
      return;
    }
    // One orientation slot (Nov 1), the vice-versa direction: an
    // entry-born obligation whose area's slot was already filled
    // by a sounded `area:` story on this pass discharges —
    // orientation happened, and a second orientation voice for
    // the same entry is the stacking defect. The opening
    // welcome's failure-retry never carries the entry mark (see
    // the owedWelcome field note): O15's owed first hello is
    // senior to the slot and still serves.
    // The orientationServed half is the rest-of-drive dedupe
    // (Nov 20, 2026 — gate Item 7a): orientationSpent is wiped
    // by the fresh entry that created this obligation, so an
    // orientation that sounded on an EARLIER pass of this
    // drive is visible only in the drive-scoped set — it
    // discharges the obligation the same way.
    if (
      this.owedWelcome?.entry &&
      (this.orientationSpent.has(name.toLowerCase()) ||
        this.orientationServed.has(name.toLowerCase()))
    ) {
      this.welcomed.add(name.toLowerCase());
      this.owedWelcome = null;
      return;
    }
    this.welcomeServing = true;
    try {
      let item: AudibleItem | null;
      // The cross-day ruling includes the welcome's own filing
      // (introHeardCrossDay): a previous day's welcome telling
      // marks the intro heard even though the subject block check
      // keys only the bare area name.
      const crossday = block === 'crossday' || this.introHeardCrossDay(name);
      if (crossday) {
        // (ii) Blocked ONLY by the cross-day heard set: the intro
        // this listener heard was the GREETING variant (or, before
        // variants existed, the single banked row) — it is not
        // re-served. With a greeting variant on the shelf, the
        // re-entry voice is the PLAIN row; without one, the
        // alternate version is a fresh live generation, and if
        // live cannot produce it (failure, tripped breaker), the
        // owed record discharges silently rather than re-arming
        // on a cooldown and minting attempt after attempt.
        item = await this.shelfIntroItem(name, true, true, entryPos);
        if (!item && !this.welcomeWouldLand()) {
          // Fit gate (Nov 2): the live alternate is projected to
          // land beyond its ground — it is not generated at all,
          // and the pass discharges silently, exactly like a
          // failed alternate (no retry, no owed record).
          this.welcomed.add(name.toLowerCase());
          this.owedWelcome = null;
          return;
        }
        if (!item && this.quotaDeadMode()) {
          // Quota-dead (Dec 31, 2026): skip the live alternate;
          // the floor (full/parent intro) is the only honest
          // serve, else the pass discharges as a failed alternate.
          const floor = await this.shelfFloorIntroItem(name, entryPos, true);
          item =
            floor && floor.servedName.toLowerCase() !== name.toLowerCase() ? floor.item : null;
        }
        if (!item && !this.quotaDeadMode()) {
          const gen = await this.generateOwedWelcome(name, entryPos);
          if (gen.kind === 'converted-failed') {
            // Pass-by conversion (Nov 5): the driver exited
            // during generation and the one re-roll failed —
            // the pass discharges silently, exactly like a
            // failed alternate above (no retry, no owed record).
            this.welcomed.add(name.toLowerCase());
            this.owedWelcome = null;
            return;
          }
          if (gen.kind === 'item') item = gen.item;
        }
        if (this.phase !== 'active') return;
        if (!item) {
          this.welcomed.add(name.toLowerCase());
          this.owedWelcome = null;
          return;
        }
      } else {
        // Shelf-first (Erik, Oct 30): the banked intro serves when
        // the shelf holds one; live generation is the fallback for
        // areas the shelf doesn't cover, with its O15 owed/cooldown
        // semantics unchanged. Mid-tour welcomes are the
        // deferrable kind (Nov 1): a Tier-1 newcomer may take
        // their waiting slot without dropping them.
        // Live refit (Dec 1, 2026): an obligation re-armed
        // under stale outcome (b2) skips the shelf — its
        // telling was judged stale from INSIDE this place, and
        // its centroid geometry only worsens as the driver
        // crosses. The live generation below anchors at the
        // driver instead. The fit gate still governs the
        // refit: a telling projected to land beyond its
        // ground discharges like any unlandable welcome.
        item = this.owedWelcome?.refitLive
          ? null
          : await this.shelfIntroItem(name, true, false, entryPos);
        if (!item && !this.welcomeWouldLand()) {
          // Fit gate (Nov 2): a live welcome projected to land
          // beyond its ground is not generated at all — the pass
          // discharges silently (the area counts as welcomed; no
          // re-arm, no retry loop). A welcome that FAILS to
          // generate keeps its O15 owed/cooldown semantics below;
          // a welcome that cannot LAND is a spent pass, not a
          // failure.
          this.welcomed.add(name.toLowerCase());
          this.owedWelcome = null;
          return;
        }
        if (!item && this.quotaDeadMode()) {
          // Quota-dead (Dec 31, 2026): skip live; floor first
          // (full/parent intro), else O15 cooldown below stands
          // and live resumes if the breaker clears.
          item = (await this.shelfFloorIntroItem(name, entryPos, false))?.item ?? null;
        }
        if (!item && !this.quotaDeadMode()) {
          const gen = await this.generateOwedWelcome(name, entryPos);
          if (gen.kind === 'converted-failed') {
            // Pass-by conversion (Nov 5): the driver exited
            // during generation and the one re-roll failed —
            // the pass discharges silently (spent, like the
            // fit-gate discharge above; NOT the O15 cooldown
            // below: the text existed and was deliberately
            // never offered).
            this.welcomed.add(name.toLowerCase());
            this.owedWelcome = null;
            return;
          }
          if (gen.kind === 'item') item = gen.item;
        }
        if (this.phase !== 'active') return;
        if (!item) {
          // O15: an unheard failed WELCOME remains owed, on a cooldown.
          this.owedWelcome = {
            name,
            retryAt: this.clock.now() + WELCOME_COOLDOWN_MS,
            entry: this.owedWelcome?.entry ?? true,
            entryPos: this.owedWelcome?.entryPos,
          };
          return;
        }
      }
      // Q&A discharge race (Nov 1 follow-on): the listener may
      // have asked about this very area while its welcome was
      // generating — the discharge cleared the owed record
      // mid-flight. An obligation that no longer stands is not
      // offered: the item settles silently, uncommitted, exactly
      // like a buffer withdrawal. (Nothing else clears this
      // record mid-flight: area entries and deferral maturity
      // both stand down while welcomeServing.)
      if (!this.owedWelcome || this.owedWelcome.name.toLowerCase() !== name.toLowerCase()) {
        item.silent = true;
        this.player.abandon(item);
        return;
      }
      // Fit the form to the crossing (Dec 1, 2026): if the
      // channel wait ahead of this welcome would overrun the
      // crossing it belongs to, the entry-anchored variant (or
      // the short cut) is offered in the arrival form's place —
      // see fitWelcomeFormToCrossing. The swap happens here,
      // once, at offer: the item the judge later sees is the
      // fitted one, under the same subject and ledger.
      item = await this.fitWelcomeFormToCrossing(name, item, entryPos, crossday);
      if (this.phase !== 'active') return;
      // The fit's read is one more await behind the discharge
      // check above: if the obligation was discharged while it
      // ran, the fitted item abandons exactly as the original
      // would have.
      if (!this.owedWelcome || this.owedWelcome.name.toLowerCase() !== name.toLowerCase()) {
        item.silent = true;
        this.player.abandon(item);
        return;
      }
      // The owed record clears only on a SOUNDED settle (O15): an
      // unheard serve re-arms it from onStorySettle. Until that
      // settle, the offered item IS the owed welcome in flight —
      // the tick must not mint another one behind it.
      this.welcomeOffered = true;
      // Recorded before the offer (Nov 5): the pass-by
      // conversion's queue checkpoint finds the waiting item
      // through this record, and an offer that settles
      // synchronously (a torn-down player) must clear it first.
      this.offeredWelcome = { name, item };
      // Next location story after the current one and promised lines (O14).
      this.player.offerStory(item, true);
    } finally {
      this.welcomeServing = false;
    }
  }

  /**
   * Pass-by conversion, checkpoint 3 (Nov 5): the hook
   * trackNeighborhood fires on every area change. When the
   * offered owed welcome is a LIVE item, not yet converted,
   * and the driver has exited its area at driving pace, the
   * waiting arrival item withdraws silently — the player's
   * existing withdrawWaiting, the Q&A discharge's discipline
   * (never heard, no §8 terminal) — and a pass-by regeneration
   * takes its place. An item no longer waiting (already
   * sounding, or settled) does not convert: withdrawWaiting
   * simply declines, and the sounding telling is never cut.
   * Shelf welcomes never convert (the library path is not this
   * fix's surface), and a converted item never re-converts.
   */
  private maybeConvertWaitingWelcome(): void {
    const offered = this.offeredWelcome;
    if (!offered) return;
    const { name, item } = offered;
    if (item.framing) return;
    if (item.storySource !== 'live') return;
    if (!this.passbyExitApplies(name)) return;
    const subject = item.subject ?? `welcome:${name.toLowerCase()}`;
    // The pack is captured BEFORE the withdrawal: the item's
    // silent settle deletes its retained pack (onStorySettle),
    // and the regeneration re-rolls from that very pack.
    const pack = this.welcomePacks.get(subject);
    if (!this.player.withdrawWaiting(subject)) return;
    void this.regeneratePassbyWelcome(name, item, pack);
  }

  /**
   * The checkpoint-3 regeneration: rebuild the withdrawn
   * welcome under the pass-by framing, from its own retained
   * fact pack when one survives, and re-offer it into the
   * waiting slot — its synthesis then happens in the normal
   * waiting-item presynth, never in a serve path (the channel
   * is occupied by the current story either way). The
   * obligation bookkeeping carries over untouched: the
   * converted item IS the owed welcome still in flight
   * (welcomeOffered never dropped), under the same subject.
   * A failed regeneration discharges the pass silently — the
   * area counts as welcomed, its lead fact banks as fold-in
   * salvage, and the area just entered (whose owed serve stood
   * down behind welcomeOffered) is released to serve. The
   * arrival text is never re-offered.
   */
  private async regeneratePassbyWelcome(
    name: string,
    fromItem: AudibleItem,
    pack?: facts.FactPack,
  ): Promise<void> {
    if (!this.position) return;
    // The converted telling keeps the ORIGINAL entry fix (Nov 7):
    // the withdrawn arrival item carries it, and the pass-by's
    // telemetry must name where the area was entered, not where
    // the conversion happened to fire.
    const built = await this.buildWelcomeItem(
      name,
      this.position,
      true,
      'passby',
      pack,
      fromItem.entryAnchor ?? undefined,
    );
    if (this.phase !== 'active') return;
    if (!built) {
      this.bankPassbySalvage(name, fromItem);
      this.welcomed.add(name.toLowerCase());
      if (this.owedWelcome?.name.toLowerCase() === name.toLowerCase()) {
        this.owedWelcome = null;
      }
      this.welcomeOffered = false;
      if (this.owedWelcome) void this.serveOwedWelcome();
      this.notify();
      return;
    }
    const item = built.item;
    this.offeredWelcome = { name, item };
    this.player.offerStory(item, true);
  }

  /**
   * The late-point conversion (Dec 7, 2026): a point story
   * judgeStory turned away as materially late (fixed reach,
   * rear hemisphere) is offered its short cut in its place —
   * when the shelf holds the twin, the twin is undealt and
   * unheard, and the cut's own span still covers the ground
   * from here (Q9's reach priced on the cut's duration: a
   * cut about ground kilometres gone is no rescue). The
   * conversion files story_late_start with outcome
   * 'converted'; every other path files it 'owed' — the
   * drop stands, the subject stays unheard and unrested,
   * and the debt is acknowledged by name in the field
   * record. Library serves only: a live or cached telling
   * has no shelf twin to convert to.
   */
  private async convertLatePointStory(item: AudibleItem): Promise<void> {
    const subject = item.subject ?? '';
    let converted = false;
    let distM: number | null = null;
    let behindDeg: number | null = null;
    if (this.position && item.anchor) {
      distM = calculateDistance(this.position.lat, this.position.lng, item.anchor.lat, item.anchor.lng);
      if (this.position.headingDeg !== null) {
        behindDeg = headingDelta(
          this.position.headingDeg,
          bearingDegrees(this.position, item.anchor),
        );
      }
    }
    const angle = item.angleOf ?? null;
    if (
      item.storySource === 'library' &&
      angle !== null &&
      !isShortCutAngle(angle) &&
      this.position &&
      item.anchor &&
      distM !== null
    ) {
      const base = baseAngleOf(angle);
      const twinEntry = this.libraryIndex.find(
        e => e.place_key === subject && e.angle === base + SHORT_CUT_SUFFIX,
      );
      if (
        twinEntry &&
        !this.dealtAngles.get(subject)?.has(twinEntry.angle) &&
        !this.entryTaleLocked(twinEntry) &&
        !this.entryGeoFenced(twinEntry) &&
        !this.entryHeardCrossDay(twinEntry)
      ) {
        const cutSec = shortCutDurationSecFor(twinEntry.place_key, twinEntry.angle);
        const speed = Math.max(this.position.speedMps, 0.5);
        if (cutSec !== null && distM <= Math.max(cutSec, 5) * speed) {
          const conv = await this.libraryItemForEntry(twinEntry, item.tier1 ?? false);
          if (conv) {
            // The cut built directly carries no family stamp:
            // its ground window is the dropped telling's.
            conv.fullDurationSec = item.fullDurationSec ?? item.durationSec;
            // The conversion is the re-judgment's sentence:
            // the late-point arm does not judge its own
            // product a second time (see AudibleItem).
            conv.lateConverted = true;
            this.inflight.add(conv.subject as string);
            const landed = this.player.offerStory(conv, item.tier1 ?? false);
            if (landed !== 'buffer') {
              converted = true;
            } else {
              this.inflight.delete(conv.subject as string);
              conv.silent = true;
              this.player.abandon(conv);
            }
          }
        }
      }
    }
    this.emit('story_late_start', {
      subject,
      topic: item.label,
      angle,
      distance_m: distM !== null ? Math.round(distM) : null,
      reach_m: SOUND_START_LATE_REACH_M,
      behind_deg: behindDeg !== null ? Math.round(behindDeg) : null,
      outcome: converted ? 'converted' : 'owed',
    });
  }

  /**
   * The stale shelf welcome's pass-by conversion (Nov 28,
   * 2026): the shelf counterpart of regeneratePassbyWelcome.
   * A library welcome judged stale at dequeue cannot be
   * re-framed — its audio is a frozen arrival telling — so
   * the conversion is a fresh LIVE pass-by generation under
   * the same subject, offered in the stale item's place. It
   * files welcome_converted_passby at the offer, so a drive's
   * telemetry separates converted welcomes (the place was
   * still greeted, in past tense) from truly lost ones (a
   * welcome_stale_dropped with no conversion behind it).
   * Hearing the conversion spends the place's welcome through
   * the ordinary sounded settle (same subject, family-style);
   * a failed generation banks the stale item's lead fact as
   * fold-in salvage when the item is at hand, and the place
   * stays unspent either way.
   */
  private async convertStaleWelcome(
    name: string,
    entryPos?: { lat: number; lng: number } | null,
    fromItem?: AudibleItem,
  ): Promise<void> {
    if (!this.position || this.phase !== 'active') return;
    // The build below is a welcome in flight from this instant
    // (Dec 1, 2026): the post-settle re-evaluation stands down
    // behind it (see welcomeConversionInFlight), exactly as it
    // stands down behind welcomeServing / welcomeOffered.
    this.welcomeConversionInFlight += 1;
    try {
      await this.convertStaleWelcomeBuild(name, entryPos, fromItem);
    } finally {
      this.welcomeConversionInFlight -= 1;
    }
  }

  private async convertStaleWelcomeBuild(
    name: string,
    entryPos?: { lat: number; lng: number } | null,
    fromItem?: AudibleItem,
  ): Promise<void> {
    if (!this.position || this.phase !== 'active') return;
    const built = await this.buildWelcomeItem(
      name,
      this.position,
      true,
      'passby',
      undefined,
      entryPos ?? undefined,
    );
    if (this.phase !== 'active') return;
    if (!built) {
      if (fromItem) this.bankPassbySalvage(name, fromItem);
      return;
    }
    const item = built.item;
    this.welcomePacks.set(`welcome:${name.toLowerCase()}`, built.pack);
    this.welcomeOffered = true;
    this.offeredWelcome = { name, item };
    this.emit('welcome_converted_passby', {
      subject: `welcome:${name.toLowerCase()}`,
      topic: item.label,
      source: 'library',
      distance_m:
        item.anchor && this.position
          ? Math.round(
              calculateDistance(this.position.lat, this.position.lng, item.anchor.lat, item.anchor.lng),
            )
          : null,
    });
    this.player.offerStory(item, true);
    this.notify();
  }

  // ------------------------------------------------------------ corridors (O16, Q11)

  /**
   * Freeway pace (Nov 15, 2026, re-keyed Nov 20, 2026 — gate
   * Item 1): the regime the corridor lane answers to. As built
   * it was the speedometer's verdict alone — at or above
   * FREEWAY_MPS — and Day 14 broke it: freeway traffic sat
   * below the line for a whole drive, the regime judged the
   * car to be at surface pace, and not one corridor story
   * served on a drive that never left the freeway. Erik's
   * ruling re-keys the trigger to the ROAD: a driver matched
   * onto a banked freeway segment (matchCorridor — inside the
   * calibrated buffer, heading in agreement) is at freeway
   * pace at any speed. Speed remains a way in: it also covers
   * freeway ground the bank doesn't carry. The match way in
   * requires a heading — corridors.ts' own doctrine calls a
   * heading-less match provisional (containment alone cannot
   * separate the carriageways, or a freeway from the frontage
   * road paralleling it inside the same buffer), so at crawl
   * with no heading the speed rule stands alone: the status
   * quo, never worse. Failure mode, stated plainly: on a
   * freeway stretch with no banked segment, and on fixes
   * where the GPS heading has dropped out in stop-and-go
   * traffic, the lane behaves exactly as it did before this
   * ruling until a headed fix (or the speed) engages it.
   * `knownMatch` lets a caller that already matched this fix
   * pass its verdict in instead of matching twice.
   */
  private freewayPace(pos: Position, segmentId?: string, knownMatch?: CorridorMatch | null): boolean {
    if (pos.speedMps >= FREEWAY_MPS) return true;
    if (pos.headingDeg === null) return false;
    const match =
      knownMatch !== undefined
        ? knownMatch
        : matchCorridor({ lat: pos.lat, lng: pos.lng, heading: pos.headingDeg });
    if (!match) return false;
    return segmentId === undefined || match.segment.id === segmentId;
  }

  /**
   * The covered segment standing between `segment` and a serve,
   * if any (offset seating rule, Nov 25, 2026): the first
   * sounded/stale-dropped span on the same freeway+direction
   * whose ground intersects this segment's. A segment never
   * covers itself here — its own serve is fenced by
   * corridorConsumed, and the corridor family (corridor /
   * corridor-2 tellings of the ONE segment) rotates within the
   * segment, never against it.
   */
  private corridorCoveredBy(segment: CorridorSegment): CorridorSegment | null {
    for (const covered of this.corridorCovered) {
      if (covered.id === segment.id) continue;
      if (corridorSpansIntersect(segment, covered)) return covered;
    }
    return null;
  }

  /**
   * A sibling segment whose corridor item is COMMITTED but not
   * yet settled — offered, retained, or sounding (its
   * `corridor:<id>` inflight claim is held from the trigger's
   * claim until its settle). While such a sibling stands, an
   * overlapping candidate waits: the sibling's settle will
   * either cover the ground (sounded / stale-dropped — the
   * candidate then stands down for real) or release the claim
   * (a serve that aborted before commitment — the candidate is
   * free again on the next tick). Without this, candidate
   * fall-through would mint the twin's item during the ~90 s
   * the winner's telling sounds over their shared ground, and
   * the two would narrate it back to back. No event files
   * here: nothing has been suppressed yet, only deferred.
   */
  private corridorCommittedSibling(segment: CorridorSegment): CorridorSegment | null {
    for (const key of this.inflight) {
      if (!key.startsWith('corridor:')) continue;
      const id = key.slice('corridor:'.length);
      if (id === segment.id) continue;
      const sibling = CORRIDOR_SEGMENTS.find(s => s.id === id);
      if (sibling && corridorSpansIntersect(segment, sibling)) return sibling;
    }
    return null;
  }

  /**
   * Stand a segment down for the rest of the tour (offset
   * seating rule, Nov 25, 2026): its ground was already
   * narrated by `covering`'s telling. Files
   * corridor_suppressed_covered exactly once per segment per
   * tour — the field's answer to "why did that stretch stay
   * silent" (Erik's standing diagnosis need) — and records the
   * stand-down so the trigger's candidate filter and the
   * pending perishability judge read the same fact.
   */
  private standDownCorridor(segment: CorridorSegment, covering: CorridorSegment): void {
    if (this.corridorStoodDown.has(segment.id) || this.corridorConsumed.has(segment.id)) return;
    this.corridorStoodDown.set(segment.id, covering.id);
    this.emit('corridor_suppressed_covered', {
      segment_id: segment.id,
      covering_segment_id: covering.id,
    });
  }

  private checkCorridorTrigger(pos: Position): void {
    if (this.phase !== 'active') return;
    // Offset seating rule (Nov 25, 2026): the trigger judges
    // EVERY segment containing this fix, not the single nearest
    // winner — a mid-stretch fix sits inside a parent and its
    // offset twin at once, and the old single-match read let
    // the array's earlier entry starve the other forever.
    const candidates = matchCorridorCandidates({ lat: pos.lat, lng: pos.lng, heading: pos.headingDeg });
    // Corridor-pending perishability (Nov 15, 2026; re-keyed
    // Nov 20, 2026; survival grace Dec 2, 2026): the retained
    // item is judged on every fix — corridorPendingSegmentExit
    // is the one test, shared with the promotion edge. "On its
    // segment" is candidate membership (the seating rule's
    // read): the retained segment must still contain the fix,
    // nearest or not — or the survival grace must hold (same
    // freeway and direction, within the judge's overshoot
    // bound). Speed no longer judges it: a driver crawling on
    // the segment in traffic is still on the segment, and the
    // retained story is still the road's story (gate Item 1).
    // Judging at promotion time alone would let a dead item
    // squat through a long story and be discovered only at
    // the transition it was meant to serve.
    if (this.corridorPending && this.corridorPendingSegmentExit(candidates)) {
      this.dropCorridorPending('segment-exit');
    }
    if (candidates.length === 0) return;
    // Opposite-direction suppression + junction preference
    // (Dec 8, 2026 — Erik's ruling, the drive-fixes build).
    // The matcher's heading test is per-leg, and at an
    // interchange a connector leg can momentarily agree with
    // the driver's heading while the segment's RUN opposes
    // it — the Dec 8 field case: SR-163 North seated from
    // the I-5 junction anchor, sounded in full while the
    // driver travelled south on I-5, and displaced the I-5's
    // own next segment at the same second. Opposition is
    // therefore judged on the segment's forward bearing from
    // the driver's projected point (corridorForwardBearingDeg
    // — a span, not a leg): a candidate whose run opposes the
    // driver's travel by more than a right angle may not seat
    // when the anchor is a junction (the fix matches segments
    // of more than one freeway) or whenever an aligned
    // candidate stands in the same set — the driver's own
    // road is present, and an opposing telling may never
    // displace it. With the seat refused, the displacement
    // cannot occur: the item is never minted.
    // Travel direction: the fix's own heading when it
    // carries one; otherwise the position trail's bearing —
    // the field leak's matching fix plausibly had NO heading
    // at all (junction crawl, heading dropped, and the
    // matcher admits heading-less fixes provisionally), so a
    // suppression reading only the instantaneous heading
    // would sleep through exactly that case. The trail read
    // needs real displacement (≥60 m inside the window)
    // before it speaks.
    let heading: number | null =
      pos.headingDeg !== null && pos.headingDeg !== undefined && !Number.isNaN(pos.headingDeg)
        ? pos.headingDeg
        : null;
    if (heading === null) {
      const now = this.clock.now();
      const win = this.posSamples.filter(s => now - s.at <= 45_000);
      if (win.length >= 2) {
        const from = win[0];
        if (calculateDistance(from.lat, from.lng, pos.lat, pos.lng) >= 60) {
          heading = bearingDegrees(from, pos);
        }
      }
    }
    const opposingOf = (c: CorridorMatch): boolean =>
      heading !== null &&
      headingDeltaDeg(corridorForwardBearingDeg(c.segment, pos), heading) > 90;
    const junctionContext = new Set(candidates.map(c => c.segment.freeway)).size >= 2;
    const anyAligned = candidates.some(c => !opposingOf(c));
    const anyOpposing = candidates.some(c => opposingOf(c));
    // Junction preference: at a junction anchor, a junction
    // place row (the production place_key shape — see
    // JUNCTION_KEY_SHAPE) sited at the junction is the
    // ground's own story and seats ahead of the crossing
    // road's corridor segment. The junction signature is a
    // multi-freeway candidate set OR an opposing candidate
    // in the set (the crossing road's run standing against
    // the driver's travel) — the row's own presence at the
    // anchor is the rest of the evidence: production sites
    // these rows at junction coordinates, nowhere else. The
    // serve attempt itself decides (no row in reach, or a
    // row that cannot build, spends the preference for the
    // tour and the corridor lane proceeds in the same tick).
    if ((junctionContext || anyOpposing) && this.tryServeJunctionRow(pos)) return;
    for (const candidate of candidates) {
      if (this.freewayPace(pos, candidate.segment.id, candidate)) {
        this.corridorEligible.add(candidate.segment.id);
      }
    }
    // Winner selection among the surviving candidates:
    //  - consumed segments are spent (Q11);
    //  - a segment whose ground is already covered stands down
    //    (suppression) — and its standing down must not starve
    //    the ground: the next candidate is judged in the same
    //    tick (candidate fall-through);
    //  - among the survivors, ENTRY RECENCY wins: the segment
    //    whose entry the driver passed most recently — the
    //    least along-track distance since its entry
    //    (corridorProgressM's alongM). A through-driver meets
    //    each parent at its entry (alongM ≈ 0) long before the
    //    offset twin can win a tick, and the parent's serve
    //    covers the twin; a mid-stretch joiner's freshest entry
    //    is the offset's own join vertex, so the offset framed
    //    from his join serves him. Nearest-leg distance breaks
    //    exact ties, the discipline matchCorridor always kept.
    let winner: CorridorMatch | null = null;
    let winnerAlongM = Number.POSITIVE_INFINITY;
    for (const candidate of candidates) {
      const segment = candidate.segment;
      if (this.corridorConsumed.has(segment.id)) continue;
      if (this.corridorTaleLockedOut.has(segment.id)) continue;
      // Dec 31, 2026: opposing suppressed ALWAYS when heading
      // known — Dec 31 drive seated lone I-5 South heading north.
      if (opposingOf(candidate)) {
        if (!this.corridorOpposingFiled.has(segment.id)) {
          this.corridorOpposingFiled.add(segment.id);
          this.emit('corridor_opposing_suppressed', {
            segment_id: segment.id,
            freeway: segment.freeway,
            direction: segment.direction,
            junction: junctionContext,
            aligned_rival: anyAligned,
          });
        }
        continue;
      }
      const covering = this.corridorCoveredBy(segment);
      if (covering) {
        this.standDownCorridor(segment, covering);
        continue;
      }
      if (!this.corridorEligible.has(segment.id)) continue;
      if (this.inflight.has(`corridor:${segment.id}`)) continue;
      if (this.corridorCommittedSibling(segment)) continue;
      const alongM = corridorProgressM(segment, pos).alongM;
      if (
        !winner ||
        alongM < winnerAlongM ||
        (alongM === winnerAlongM && candidate.distanceM < winner.distanceM)
      ) {
        winner = candidate;
        winnerAlongM = alongM;
      }
    }
    if (!winner) return;
    const segment = winner.segment;
    // Claim synchronously (before any await): GPS ticks arrive
    // ~1 Hz and must not mint duplicate corridor serves.
    this.inflight.add(`corridor:${segment.id}`);
    void this.serveCorridor(segment);
  }

  /**
   * The junction preference's claim (Dec 8, 2026): a
   * junction place row (place_key of the production shape —
   * isJunctionKey) standing within reach of the fix,
   * unserved this tour, unfenced and unlocked. Claims
   * synchronously (the trigger runs per fix and must not
   * mint duplicates); the build is async. Returns true when
   * a row was claimed — the corridor lane stands down for
   * this tick either way the build lands.
   */
  private tryServeJunctionRow(pos: Position): boolean {
    const entry = this.libraryIndex.find(
      e =>
        isJunctionKey(e.place_key) &&
        !isKidAngle(e.angle) &&
        // Spliced-audio cap: no lane seats a second surprise.
        !(isSplicedAudioAngle(e.angle) && this.splicedAudioCapSpent()) &&
        // Leading-question ration: no lane seats a third
        // quiz open or one adjacent to the last story.
        !(isLeadingQuestionAngle(e.angle) && !this.leadingQuestionSeatOk()) &&
        !this.entryGeoFenced(e) &&
        !this.entryTaleLocked(e) &&
        !this.junctionServed.has(e.place_key) &&
        !this.inflight.has(e.place_key) &&
        calculateDistance(pos.lat, pos.lng, e.lat, e.lng) <= JUNCTION_ROW_REACH_M,
    );
    if (!entry) return false;
    this.inflight.add(entry.place_key);
    void this.serveJunctionRow(entry, pos);
    return true;
  }

  private async serveJunctionRow(
    entry: backend.LibraryIndexEntry,
    pos: Position,
  ): Promise<void> {
    const subject = entry.place_key;
    try {
      const row = await this.seams.fetchLibraryRow(entry.place_key, entry.angle);
      // Any failure to build spends the preference for the
      // tour (the claim releases, the corridor lane resumes
      // next tick): a row that cannot be fetched or is
      // already heard must not starve the crossing's own
      // segment at every fix in the junction window.
      if (!row || !row.audio_path || this.phase !== 'active') {
        this.junctionServed.add(subject);
        this.inflight.delete(subject);
        return;
      }
      if (this.heardStoryTexts.has(row.story_text)) {
        this.junctionServed.add(subject);
        this.inflight.delete(subject);
        return;
      }
      const item = this.makeItem({
        kind: 'story',
        label: row.place_name,
        source: { kind: 'url', url: this.seams.bucketUrl(row.audio_path) },
        durationSec:
          shortCutDurationSecFor(row.place_key, row.angle) ??
          estimateSpeechDurationS(row.story_text),
        onSettle: rec => this.onStorySettle(item, rec),
        tempo: { placeKey: row.place_key, angle: row.angle },
        story: {
          subject,
          angleOf: row.angle,
          storySource: 'library',
          anchor: { lat: row.lat, lng: row.lng },
          regionAnchored: true,
          generatedAt: this.clock.now(),
          text: row.story_text,
          taleId: taleIdForRow(row.place_key, row.angle),
        },
      });
      this.junctionServed.add(subject);
      this.emit('junction_row_served', {
        subject,
        angle: row.angle,
        distance_m: Math.round(calculateDistance(pos.lat, pos.lng, row.lat, row.lng)),
      });
      const inRegime = this.position ? this.freewayPace(this.position) : false;
      const landed = this.player.offerStory(item, false, { priorityClass: inRegime });
      if (landed === 'buffer') {
        item.silent = true;
        this.player.abandon(item);
        this.inflight.delete(subject);
      }
    } catch {
      this.junctionServed.add(subject);
      this.inflight.delete(subject);
    }
  }

  private async serveCorridor(segment: CorridorSegment): Promise<void> {
    const subject = `corridor:${segment.id}`;
    // Corridor serves respect the opening's ordering (O6/O8/O16):
    // a corridor story is never a tour's first story and never
    // jumps the reserved WELCOME. It may slot only once the
    // WELCOME has been handed to the player (so the corridor can
    // only ever wait BEHIND it), or once the opening has completed
    // or failed. The segment's eligibility persists, so a later
    // trigger serves it once the gate opens.
    const welcomeHanded = this.welcomeState === 'handed' || this.welcomeState === 'settled';
    if (!welcomeHanded && this.opening !== 'open' && this.opening !== 'failed') {
      this.inflight.delete(subject);
      return;
    }
    // Portal-or-nothing (Nov 14, 2026): while a house sounds
    // with its payload still owed, a corridor story must not
    // take the waiting slot ahead of the payload — the
    // payload is the very next story, or the house's serve
    // was never licensed. The segment's eligibility persists,
    // so a later trigger serves it once the portal resolves.
    if (
      (this.portalObligation &&
        this.player.current?.subject === this.portalObligation.subject) ||
      this.portalPayloadWaiter
    ) {
      this.inflight.delete(subject);
      return;
    }
    // Corridor multiplicity (Nov 25, 2026): a segment may hold
    // several distinct full tellings — the angle family
    // 'corridor', 'corridor-2', … under the one place_key (the
    // shelf carries only family angles + versions under a
    // segment key, so the exclusion set below and the family
    // are the same set on real data). The lane deals them in
    // family order (base first), skipping any telling whose
    // verbatim text the cross-day ledger already holds, so
    // the next drive on this segment hears the telling it
    // hasn't. When every telling is heard, the base telling
    // serves again: a repeat beats silence, which is what
    // the single-telling shelf always did. Versions stay
    // refused as candidates (woven twins, short cuts):
    // corridor serves keep the presence original at full
    // length — a segment is a sparse, fast context, and the
    // lane's geometry is written against the full telling
    // (short cuts, Nov 12, 2026 — no version decision here).
    const family = this.libraryIndex
      .filter(
        e =>
          e.place_key === backend.placeKeyOf(segment.displayName) &&
          e.angle !== 'filler' && !isSituatingAngle(e.angle) &&
          !INTRO_ANGLES.has(e.angle) &&
          !isKidAngle(e.angle) &&
          !this.entryGeoFenced(e) && // geo-fence (Dec 2, 2026)
          !isWovenTwinAngle(e.angle) &&
          !isShortCutAngle(e.angle),
      )
      .sort((a, b) => corridorAngleRank(a.angle) - corridorAngleRank(b.angle));
    if (family.length === 0) {
      this.inflight.delete(subject);
      // No banked row → no corridor serve — but no longer
      // silently (Nov 28, 2026): this return was the Nov 27
      // drive's unexplained hole (a full highway tour with
      // zero corridor offers and zero corridor telemetry of
      // any kind). corridor_no_banked_row files once per
      // segment per tour so the field can separate "the lane
      // never matched" from "the shelf held nothing for the
      // segment it matched".
      if (!this.corridorNoRowFiled.has(segment.id)) {
        this.corridorNoRowFiled.add(segment.id);
        this.emit('corridor_no_banked_row', { segment_id: segment.id });
      }
      return;
    }
    // Tale lockout (Dec 2, 2026): a telling whose tale already
    // sounded this tour is not a candidate — heard-ness picks
    // WHICH telling of a tale serves; the lockout removes the
    // tale itself. When every telling this segment holds carries
    // a told tale, the segment stands down for the rest of the
    // tour (corridor_tale_locked, filed once) rather than
    // re-telling: the fall-through is the tour's other content,
    // exactly as a consumed segment falls through.
    const unlockedFamily = family.filter(e => !this.entryTaleLocked(e));
    if (family.length > 0 && unlockedFamily.length === 0) {
      this.inflight.delete(subject);
      if (!this.corridorTaleLockedOut.has(segment.id)) {
        this.corridorTaleLockedOut.add(segment.id);
        this.emit('corridor_tale_locked', {
          segment_id: segment.id,
          tale_id: this.entryTaleId(family[0]),
        });
      }
      return;
    }
    let row: backend.LibraryRow | null = null;
    let rowEntry: backend.LibraryIndexEntry | null = null;
    let firstFetched: backend.LibraryRow | null = null;
    let firstEntry: backend.LibraryIndexEntry | null = null;
    for (const entry of unlockedFamily) {
      const fetched = await this.seams.fetchLibraryRow(entry.place_key, entry.angle);
      if (!fetched) continue;
      if (!firstFetched) {
        firstFetched = fetched;
        firstEntry = entry;
      }
      if (!this.heardStoryTexts.has(fetched.story_text)) {
        row = fetched;
        rowEntry = entry;
        break;
      }
    }
    row = row ?? firstFetched;
    rowEntry = rowEntry ?? firstEntry;
    if (!row || !rowEntry || this.phase !== 'active') {
      this.inflight.delete(subject);
      return;
    }
    // Corridor short cuts admitted (Dec 7, 2026 — Erik's A3
    // ruling, amending his Nov 12 full-length rule FOR
    // CORRIDORS ONLY): the rotation above still deals full
    // tellings only, but the picked telling is then priced
    // against the segment's remaining window — the arc to
    // the exit plus the judge's 450 m grace, less the ground
    // the queue wait will cover — and when the full telling's
    // span overruns that window while the segment's standing
    // short cut OF THIS TELLING fits it, the cut seats
    // instead. This is the +579.6 s cure from the Dec 7
    // diagnostics: the I-5 NB telling's refused cut would
    // have freed the channel ~55 s before the pending's exit
    // fix. The landmark/keystone density rule is untouched —
    // this lane's version law is the fit, and only the fit.
    let serveRow = row;
    let serveEntry = rowEntry;
    let serveFullDurationSec: number | undefined;
    const fit = this.corridorFitDecision(segment, row, rowEntry);
    if (fit) {
      const twinRow = await this.seams.fetchLibraryRow(fit.twinEntry.place_key, fit.twinEntry.angle);
      if (twinRow) {
        serveRow = twinRow;
        serveEntry = fit.twinEntry;
        serveFullDurationSec = fit.fullDurationSec;
        this.emit('corridor_cut_seated', {
          segment_id: segment.id,
          from_angle: rowEntry.angle,
          to_angle: fit.twinEntry.angle,
          via: 'serve',
          window_m: Math.round(fit.windowM),
          full_span_m: Math.round(fit.fullDurationSec * Math.max(this.position?.speedMps ?? 0, 0.5)),
          cut_span_m: Math.round(fit.cutDurationSec * Math.max(this.position?.speedMps ?? 0, 0.5)),
        });
      }
    }
    const exit = segment.polyline[segment.polyline.length - 1];
    // Anchor at the driver's nearest point ON the segment, taken
    // now — at offer time, after the row fetch (corridor fix 1,
    // Nov 14, 2026). The anchor used to be the segment's ENTRY
    // (polyline[0]): the 'fresher' displacement test measures a
    // newcomer from its anchor, so mid-segment the item read
    // 1–3 km stale and lost to nearly any nearby waiter. No
    // position (a serve raced ahead of the first fix) keeps the
    // entry anchor as the floor.
    const anchorPoint = this.position
      ? nearestPointOnSegment(segment, this.position)
      : segment.polyline[0];
    const item = this.makeItem({
      kind: 'story',
      label: segment.displayName,
      source: { kind: 'url', url: this.seams.bucketUrl(serveRow.audio_path) },
      durationSec:
        shortCutDurationSecFor(serveEntry.place_key, serveEntry.angle) ??
        estimateSpeechDurationS(serveRow.story_text),
      onSettle: rec => this.onStorySettle(item, rec),
      tempo: { placeKey: serveEntry.place_key, angle: serveEntry.angle },
      story: {
        subject,
        angleOf: serveEntry.angle,
        storySource: 'corridor',
        anchor: { lat: anchorPoint.lat, lng: anchorPoint.lng },
        regionAnchored: true,
        corridorSegmentId: segment.id,
        segmentExit: { lat: exit.lat, lng: exit.lng },
        generatedAt: this.clock.now(),
        text: serveRow.story_text,
        taleId: serveEntry ? this.entryTaleId(serveEntry) : null,
        fullDurationSec: serveFullDurationSec,
      },
    });
    this.inflight.add(subject);
    // First-slot sequencing guard (Dec 8, 2026 — Erik's
    // ruling, the drive-fixes build): a LONG corridor telling
    // may not commit into the tour's FIRST story slot while
    // the opening welcome attempt is still unresolved. The
    // Dec 8 sequence is the field case: the I-5 corridor
    // committed at 05:35:32, the fitted UC welcome landed
    // four seconds later and queued behind the corridor's
    // 207 s, dying at dequeue — the welcome lost a race the
    // ordering should never have run. The guard holds only
    // the first slot (no story sounded, none in hand), only
    // long tellings, and only until the attempt resolves
    // (served, floored, helloed, or owed) or the guard
    // deadline passes (OPENING_WELCOME_GUARD_MS from the
    // attempt's start — a backstop against a hung attempt,
    // not the mechanism). The segment's eligibility persists,
    // so the next trigger serves it once the gate opens,
    // exactly like the welcome-handed gate above.
    {
      const storyInHand = [this.player.current, this.player.waitingStory].some(
        it => it?.kind === 'story',
      );
      if (
        item.durationSec >= FIRST_SLOT_LONG_CORRIDOR_S &&
        this.counts.storiesPlayed === 0 &&
        !storyInHand &&
        !this.openingWelcomeResolved
      ) {
        if (this.firstSlotGuardEngagedAt === 0) {
          this.firstSlotGuardEngagedAt = this.clock.now();
        }
        if (this.clock.now() - this.firstSlotGuardEngagedAt < OPENING_WELCOME_GUARD_MS) {
          this.inflight.delete(subject);
          this.emit('corridor_first_slot_held', {
            segment_id: segment.id,
            duration_s: Math.round(item.durationSec),
            welcome_state: this.welcomeState,
          });
          return;
        }
      }
    }
    // Freeway-pace priority (Erik's ruling, Nov 15, 2026;
    // re-keyed to road class Nov 20, 2026 — gate Item 1): at
    // freeway pace the corridor is the biggest bang-for-buck
    // story on a fast artery, so its offer is priority-class
    // against ordinary waiters, and a 'buffer' landing is
    // RETAINED (corridor-pending) instead of dropped — at the
    // next transition it claims the slot ahead of uncommitted
    // Tier-1 pendings while the driver is still on the
    // segment. Freeway pace is no longer the speedometer's
    // word alone: this serve only ever fires on a matched
    // segment, and a match at any speed is the regime (see
    // freewayPace) — traffic crawling on the freeway gets the
    // freeway's queue. Outside the regime nothing changes:
    // non-priority offer, buffer drops, later ticks retry —
    // Erik's Nov 5 no-corridor-priority ruling survives
    // intact at surface pace, off the freeway.
    // (Nov 24, 2026: Erik ruled the rest of the Nov 15
    // speed-regime sketch — at freeway pace a corridor story
    // holding the waiting slot can no longer be displaced by
    // a Tier-1 or ordinary newcomer. That law lives in
    // mayDisplace, where both items are visible; this lane's
    // offer — and its retention choreography against a
    // Tier-1 waiter — is unchanged.)
    const inRegime = this.position ? this.freewayPace(this.position, segment.id) : false;
    const landed = this.player.offerStory(item, false, { priorityClass: inRegime });
    if (landed === 'buffer') {
      if (inRegime) {
        this.retainCorridorPending(segment, item);
      } else {
        this.inflight.delete(subject);
      }
    }
  }

  /**
   * The corridor fit test (Dec 7, 2026 — Erik's A3 ruling):
   * price the picked full telling against the segment's
   * remaining window — the arc from the driver's position to
   * the exit, plus the dequeue judge's own 450 m grace, less
   * the ground the queue wait (queueWaitSec) will cover
   * before the telling can start. When the full telling's
   * span overruns the window and the segment's standing
   * short cut of this telling fits it, the cut seats: its
   * entry and the full telling's duration (the cut item's
   * ground-window stamp); the caller fetches the twin's row
   * only when a cut actually seats. Null — the full telling
   * serves — when the full fits, when no twin stands on the
   * shelf, or when the cut doesn't fit either (the judge's
   * overshoot law remains the expiry, as it always was).
   * Synchronous by design: the serve path's offer timing is
   * choreography other lanes stage against, so the decision
   * adds no await to the common path — the registry prices
   * the cut, and an unpriced twin is not priced here at all.
   */
  private corridorFitDecision(
    segment: CorridorSegment,
    row: backend.LibraryRow,
    entry: backend.LibraryIndexEntry,
  ): {
    twinEntry: backend.LibraryIndexEntry;
    fullDurationSec: number;
    cutDurationSec: number;
    windowM: number;
  } | null {
    if (!this.position) return null;
    const speed = Math.max(this.position.speedMps, 0.5);
    // Tempo (Dec 7, 2026): the window is priced in sounded
    // seconds — the corridor family's rate divides both
    // versions' spans (the cut is the same telling family,
    // the same coat, the same rate). Rate 1 while parked.
    const rate = tempoRateFor(row.place_key, row.angle);
    const fullDurationSec = estimateSpeechDurationS(row.story_text) / rate;
    const overshoot = this.corridorOvershootM(segment, this.position);
    const windowM = -overshoot + 450 - this.queueWaitSec() * speed;
    if (fullDurationSec * speed <= windowM) return null;
    const twinId = shortCutTwinIdFor(entry.place_key, entry.angle);
    if (!twinId) return null;
    const twinAngle = twinId.slice(entry.place_key.length + 1);
    const twinEntry = this.libraryIndex.find(
      e => e.place_key === entry.place_key && e.angle === twinAngle,
    );
    if (!twinEntry || this.entryGeoFenced(twinEntry) || this.entryTaleLocked(twinEntry)) {
      return null;
    }
    // The registry is the price book: a twin it does not price
    // cannot be fit-priced at this edge, so no swap is priced
    // (the dequeue conversion, where the row is already in
    // hand, keeps its estimate fallback).
    const cutDurationSecRaw = shortCutDurationSecFor(twinEntry.place_key, twinEntry.angle);
    if (cutDurationSecRaw === null) return null;
    const cutDurationSec = cutDurationSecRaw / rate;
    if (cutDurationSec * speed > windowM) return null;
    return { twinEntry, fullDurationSec, cutDurationSec, windowM };
  }

  /**
   * Retain a corridor item whose freeway-pace offer landed
   * 'buffer' (Nov 15, 2026). One deep, newest wins: any
   * previously retained item is dropped as replaced (two
   * corridor serves can be in flight across an interchange;
   * the later buffer landing is the fresher claim). The
   * segment's inflight claim is HELD while retained — the
   * trigger must not mint a duplicate serve for a segment
   * whose story is already built and waiting.
   */
  private retainCorridorPending(segment: CorridorSegment, item: AudibleItem): void {
    if (this.corridorPending) this.dropCorridorPending('replaced');
    this.corridorPending = { segment, item, survived: false };
    this.inflight.add(`corridor:${segment.id}`);
  }

  /**
   * The one segment-exit test for the retained corridor item
   * (Nov 15, 2026; survival grace Dec 2, 2026): true when the
   * item's segment no longer holds the driver AND the grace
   * does not apply. Read by the per-fix eager judgment in
   * checkCorridorTrigger (which passes its already-computed
   * candidates) and by corridorPendingDropReason at the
   * promotion edge (which computes its own), so the two sites
   * can never disagree about where the driver stands.
   *
   * The grace: the driver has crossed the segment's exit but
   * the road honestly continues — the fix still matches SOME
   * segment on the same freeway and direction (the successor
   * stretch of the same run; an exit ramp or a surface street
   * matches none, so leaving the highway kills the item on
   * the same fix as ever) — and the overshoot past the item's
   * own exit is within 450 m, the dequeue judge's bound for
   * corridor items (judgeStory). A survivor is therefore
   * exactly an item the judge would still pass if the channel
   * freed now; whether it passes after a further wait is the
   * judge's business at dequeue, the same exposure any
   * promoted corridor item carries. The first fix judged
   * inside the grace marks the pending survived and files
   * corridor_pending_survived, once per pending, so field
   * logs can count how often the grace is what stands between
   * a fetched corridor story and the segment-exit drop.
   */
  private corridorPendingSegmentExit(knownCandidates?: CorridorMatch[]): boolean {
    const pending = this.corridorPending;
    if (!pending) return false;
    if (!this.position) return true;
    const candidates =
      knownCandidates ??
      matchCorridorCandidates({
        lat: this.position.lat,
        lng: this.position.lng,
        heading: this.position.headingDeg,
      });
    if (candidates.some(c => c.segment.id === pending.segment.id)) return false;
    const onSameLine = candidates.some(
      c =>
        c.segment.freeway === pending.segment.freeway &&
        c.segment.direction === pending.segment.direction,
    );
    if (onSameLine && this.corridorOvershootM(pending.segment, this.position) <= 450) {
      if (!pending.survived) {
        pending.survived = true;
        this.emit('corridor_pending_survived', { segment_id: pending.segment.id });
      }
      return false;
    }
    return true;
  }

  /**
   * Drop the retained corridor item (Nov 15, 2026): the claim
   * is released (the segment may serve again on a later pass)
   * and the never-committed item settles silently, exactly
   * once — it files no §8 terminal, only the
   * corridor_pending_dropped marker, so field logs can verdict
   * the lane's perishability honestly.
   */
  private dropCorridorPending(reason: string): void {
    const pending = this.corridorPending;
    if (!pending) return;
    this.corridorPending = null;
    this.inflight.delete(`corridor:${pending.segment.id}`);
    this.emit('corridor_pending_dropped', { segment_id: pending.segment.id, reason });
    pending.item.silent = true;
    this.player.abandon(pending.item);
  }

  /**
   * Why the retained corridor item may no longer serve, judged
   * on the current fix — or null when it may. Mirrors the
   * per-fix judgments in checkCorridorTrigger (the eager path
   * usually drops first; this is the same law read at the
   * promotion edge, for fixes that arrived while no trigger
   * ran). Speed is not among the reasons (Nov 20, 2026 —
   * gate Item 1): on the segment, at any speed, the item may
   * serve. The stale judge (>450 m past the segment exit) is
   * NOT duplicated here: a promoted item carries its segment
   * geometry into judgeStory at dequeue, which kills it there
   * if it has run too far — and that drop consumes the
   * segment, as a committed corridor drop should.
   */
  private corridorPendingDropReason(): string | null {
    const pending = this.corridorPending;
    if (!pending) return null;
    if (!this.position) return 'segment-exit';
    if (this.corridorConsumed.has(pending.segment.id)) return 'consumed';
    // Segment-exit is corridorPendingSegmentExit's call — the
    // same test the per-fix judgment reads, survival grace
    // included (Dec 2, 2026).
    if (this.corridorPendingSegmentExit()) return 'segment-exit';
    // Tale lockout (Dec 2, 2026): the retained item's tale
    // sounded from another lane while it waited — the claim is
    // spent the same way covered ground spends it. The item was
    // never committed, so dropping it here touches no committed
    // corridor protection; it settles silently like every
    // pending drop.
    if (pending.item.taleId && this.toldTales.has(pending.item.taleId)) return 'tale-locked';
    // Covered ground (offset seating rule, Nov 25, 2026): a
    // sibling's telling sounded over this segment's span while
    // the item waited — the retained claim is spent, and the
    // stand-down files beside the drop so the field can see
    // the suppression, not just the perishability.
    const covering = this.corridorCoveredBy(pending.segment);
    if (covering) {
      this.standDownCorridor(pending.segment, covering);
      return 'covered';
    }
    return null;
  }

  /**
   * The player's priority refill hook (Nov 15, 2026): hand
   * over the retained corridor item for the empty waiting
   * slot, or null. A failed perishability check drops the
   * item here and falls through to the Tier-1 pending lane.
   * While a house's portal payload is owed the next slot, the
   * item stands down WITHOUT dropping (returns null, stays
   * retained) — the payload's claim is the one obligation in
   * the engine that outranks this lane.
   */
  private takeCorridorPendingForRefill(): AudibleItem | null {
    const pending = this.corridorPending;
    if (!pending) return null;
    if (
      (this.portalObligation &&
        this.player.current?.subject === this.portalObligation.subject) ||
      this.portalPayloadWaiter
    ) {
      return null;
    }
    const drop = this.corridorPendingDropReason();
    if (drop) {
      this.dropCorridorPending(drop);
      return null;
    }
    this.corridorPending = null;
    this.emit('corridor_pending_promoted', { segment_id: pending.segment.id });
    return pending.item;
  }

  // ------------------------------------------------------------ serve cycles (§4)

  private storiesGated(): boolean {
    // O6/O8: no location story is handed over while opening debt is
    // outstanding or the reserved WELCOME has not yet been handed.
    if (this.debt.size > 0) return true;
    // O9: once the backstop retires the opening, a still-warming
    // WELCOME no longer gates the tour — it flows as a priority
    // story when it lands, and the tour proceeds meanwhile.
    if (this.opening === 'failed') return false;
    if (this.welcomeState === 'warming' || this.welcomeState === 'ready') return true;
    return false;
  }

  /**
   * The current-events pool, as last refreshed (v16.2 Slice 2).
   * Read-only candidate supply for composition color and the
   * coming suggestion slices; empty until the first refresh
   * lands, and empty forever when Places is unreachable.
   */
  currentEventCandidates(): readonly currentEvents.EventCandidate[] {
    return this.eventPool;
  }

  /**
   * Refresh the current-events pool off the serve cycle —
   * fire-and-forget, gated so the Places stack is asked at
   * most once per 10 minutes inside a 500 m ground cell, with
   * a 60 s hard floor between asks. The refresh never awaits
   * inside the cycle and any failure leaves the previous pool
   * standing: the pool is color, never a drive-visible error.
   */
  private refreshEventPool(): void {
    if (this.phase !== 'active' || !this.position) return;
    const now = this.clock.now();
    if (this.eventPoolPos) {
      // Not the first ask: the cadence gates apply.
      if (now - this.eventPoolAt < 60_000) return;
      if (
        now - this.eventPoolAt < 600_000 &&
        calculateDistance(this.position.lat, this.position.lng, this.eventPoolPos.lat, this.eventPoolPos.lng) < 500
      ) {
        return;
      }
    }
    this.eventPoolAt = now;
    this.eventPoolPos = { lat: this.position.lat, lng: this.position.lng };
    const shelfKeys = new Set(
      this.libraryIndex.filter(e => !isKidAngle(e.angle)).map(e => e.place_key),
    );
    void this.seams
      .discoverEventCandidates([{ lat: this.position.lat, lng: this.position.lng, kind: 'position' }], {
        shelfKeys,
        // Events feed opt-in (Nov 18, 2026 integration): the
        // pool also carries assessEvent-gated feed events as
        // candidates. They are supply and color only — the
        // suggestion composer's verifiably-open-now pick can
        // never select one (a feed candidate has no hours).
        eventsFeed: combinedEventsFeed,
        // Live-spend telemetry (v16.2 Slice 8): the refresh's
        // Places ask, any cap-trip, and any degraded serve
        // file on this engine's emit path.
        onSpendEvent: (type, data) => this.emit(type, data),
      })
      .then(candidates => {
        this.eventPool = candidates;
        this.emit('current_events_pool', {
          count: candidates.length,
          open_now: candidates.filter(c => c.openNow === true).length,
          events: candidates.filter(c => c.event !== null).length,
        });
      })
      .catch(() => {
        /* the pool is color, never a failure */
      });
  }


  // ---- Compelling-first freeform discovery (Erik, Dec 31, 2026) ----
  // Precedence is how compelling the story is, not its source.
  // Coordinate scan surfaces library rows as candidates; they
  // compete with Places/live candidates on one score. Live wins
  // only when its estimate beats the library offer and service
  // (quota/stand-down) allows; library is the fallback; filler last.
  private compellingScoreForEntry(entry: backend.LibraryIndexEntry, distM: number): number {
    let score = typeof entry.compelling_score === 'number'
      ? entry.compelling_score
      : intrinsicCompellingScore({
          placeKey: entry.place_key, placeName: entry.place_name, angle: entry.angle,
        });
    if (this.heardTopics.has(entry.place_key)) score -= 6; // other angles heard: familiarity tax
    if (this.position?.headingDeg !== null && this.position?.headingDeg !== undefined) {
      const delta = Math.abs(headingDelta(this.position.headingDeg, bearingDegrees(this.position, entry)));
      score += delta <= 45 ? 5 : delta <= 90 ? 2 : delta > 135 ? -10 : -6;
    }
    return score - distM / 120;
  }

  private coordinateLibraryCandidates(radiusM: number): facts.Candidate[] {
    if (!this.position) return [];
    const pos = this.position;
    const keys = new Set<string>();
    for (const e of this.libraryIndex) {
      if (e.angle === 'filler' || isSituatingAngle(e.angle) || INTRO_ANGLES.has(e.angle) || isKidAngle(e.angle)) continue;
      if (e.angle.includes('corridor')) continue; // corridor lane owns highway segments
      if (calculateDistance(pos.lat, pos.lng, e.lat, e.lng) <= radiusM) keys.add(e.place_key);
    }
    const out: facts.Candidate[] = [];
    for (const key of keys) {
      if (this.inflight.has(key) || this.subjectBlocked(key, null)) continue;
      const picked = this.eligibleLibraryEntry(key, this.dealtAngles.get(key) ?? new Set());
      if (!picked) continue;
      const e = picked.entry;
      const distM = calculateDistance(pos.lat, pos.lng, e.lat, e.lng);
      if (distM > radiusM) continue;
      const compelling = this.compellingScoreForEntry(e, distM);
      out.push({
        name: key, lat: e.lat, lng: e.lng, source: 'library', types: [],
        rating: null, userRatings: null, address: null,
        tier1: isTier1HouseException(e.place_name), partnerId: null,
        score: compelling, registry: null, distanceM: distM,
        compelling, libraryAngle: e.angle,
      });
    }
    return out;
  }

  /** Merge Places/live candidates with coordinate library candidates
   * on compellingness. A Places candidate with a shelf row scores
   * as its library telling; a live-only candidate carries an
   * uncertainty/service discount, and stands down entirely
   * (score floor) when live generation cannot run. */
  private mergeCompellingCandidates(
    discovered: facts.Candidate[],
    radiusM: number,
  ): facts.Candidate[] {
    // Dated day-bank seat protection: while an unspent bank
    // telling stands, generic coordinate supply yields — the
    // bank's dated beat is the curated compelling offer.
    const bankStanding = this.dayBankOrder.some(
      f => !this.dayBankSpent.has(`${f.placeKey}|${f.angle}`),
    );
    const library = bankStanding ? [] : this.coordinateLibraryCandidates(radiusM);
    const byKey = new Map<string, facts.Candidate>();
    const liveDown = this.quotaDeadMode() || this.liveStandDown();
    for (const c of discovered) {
      const key = backend.placeKeyOf(c.name);
      const picked = this.eligibleLibraryEntry(key, this.dealtAngles.get(key) ?? new Set());
      c.compelling = picked
        ? Math.max(c.score, this.compellingScoreForEntry(picked.entry, c.distanceM))
        : liveDown ? -999 : c.score - 4;
      if (picked) c.libraryAngle = picked.entry.angle;
      byKey.set(key, c);
    }
    // Composition guard: coordinate supply enters when it
    // out-compels the discovered top, when the discovered pool
    // is unservable (0 servable), or when live is down.
    // A rich Places pool keeps its existing composition laws
    // (arc, portal, density) undisturbed by shelf fixtures.
    const topDiscovered = Math.max(-Infinity, ...discovered.map(c => c.compelling ?? c.score));
    const servableDiscovered = discovered.filter(
      c => !this.subjectBlocked(backend.placeKeyOf(c.name), c) &&
        (c.libraryAngle !== undefined || !liveDown),
    ).length;
    const gatedLibrary = library.filter(
      c => liveDown || servableDiscovered < 1 || (c.compelling ?? 0) > topDiscovered,
    );
    // Library fallback seat (Dec 31, 2026 live deadline): the
    // best coordinate library candidate always enters the pool,
    // ordered by compellingness — it serves only if every
    // candidate ahead of it fails or misses the live deadline,
    // so a slow live winner falls to library, not silence.
    if (gatedLibrary.length === 0 && library.length > 0) {
      gatedLibrary.push(
        [...library].sort((a, b) => (b.compelling ?? 0) - (a.compelling ?? 0))[0],
      );
    }
    for (const c of gatedLibrary) {
      const existing = byKey.get(c.name);
      if (!existing || (c.compelling ?? 0) > (existing.compelling ?? 0)) byKey.set(c.name, c);
    }
    const merged = [...byKey.values()].sort(
      (a, b) => (b.compelling ?? b.score) - (a.compelling ?? a.score),
    );
    this.emit('compelling_pool', {
      discovered: discovered.length, library: gatedLibrary.length,
      live_down: liveDown,
      top_subject: merged[0] ? backend.placeKeyOf(merged[0].name) : null,
      top_source: merged[0]?.source ?? null,
      top_score: merged[0] ? Math.round((merged[0].compelling ?? 0) * 10) / 10 : null,
    });
    return merged;
  }

  async runServeCycle(reason: string): Promise<void> {
    void reason;
    if (this.phase !== 'active' || !this.position) return;
    if (this.cycling) {
      this.cycleAgain = true;
      return;
    }
    // A cycle that can serve must not wait passively (S2) — but a
    // cycle cannot hand stories over the opening gate (O6/O8).
    if (this.storiesGated()) return;
    // Storm economies (E3/E6) do NOT gate the cycle itself: banked
    // library/cache serves are PREFERRED while an economy stands.
    // Only live generation stands down, inside serveCandidate.
    this.cycling = true;
    this.lastCyclePos = this.position;
    this.refreshEventPool();
    try {
      // Portal discharge (Nov 14, 2026): while a house
      // sounds, its payload owns the next story slot — the
      // cycle's first business is that debt, ahead of any
      // new candidate.
      if (this.portalObligation && (await this.servePortalTarget())) return;
      // Corridor-pending promotion (Nov 15, 2026): a retained
      // freeway-pace corridor item claims an empty waiting slot
      // ahead of fresh candidates, the same claim the player's
      // refill hook gives it at story transitions. (Refills
      // cover the transitions; a cycle can also find the slot
      // empty mid-story — e.g. the waiter was withdrawn — and
      // the retained item's claim is senior to a new discovery.)
      if (!this.player.waitingStory) {
        const promoted = this.takeCorridorPendingForRefill();
        if (promoted) {
          this.player.offerStory(promoted, false);
          return;
        }
      }
      const pos = this.position;
      let candidates: facts.Candidate[];
      if (this.walkingRegime) {
        // Walking rings (Nov 24, 2026): discovery steps
        // outward ring by ring, and the NEAREST ring holding
        // unserved servable material is the cycle's whole
        // world, ordered by proximity. A wider ring is asked
        // only when every inner ring came back empty of
        // material — material judged by the serve loop's own
        // first test (not subject-blocked), so a ring full of
        // heard or blocked names does not stop the widening.
        candidates = [];
        let materialFound = false;
        for (const ring of WALKING_RING_RADII_M) {
          const found = await this.seams.discoverCandidates(
            { lat: pos.lat, lng: pos.lng },
            ring,
          );
          const inRing = found
            .map(c => ({ c, d: calculateDistance(pos.lat, pos.lng, c.lat, c.lng) }))
            .filter(x => x.d <= ring)
            .sort((a, b) => a.d - b.d);
          // Angle-level block (Dec 7, 2026): the material test
          // below judges heard places by their angles, so the
          // derivation must land before it runs.
          if (inRing.some(x => this.heardTopics.has(backend.placeKeyOf(x.c.name)))) {
            await this.deriveHeardAnglesForCandidates(inRing.map(x => x.c));
          }
          const material = inRing.filter(
            x => !this.subjectBlocked(backend.placeKeyOf(x.c.name), x.c),
          );
          if (material.length > 0) {
            candidates = material.map(x => x.c);
            materialFound = true;
            break;
          }
        }
        // The filler gate's verdict (see fillerTick): it
        // stands only when a full ring sweep found nothing
        // servable in any ring.
        this.walkingRingsEmptyAt = materialFound ? 0 : this.clock.now();
      } else {
        const radius = this.modeName() === 'walking' ? 700 : 1600;
        candidates = this.mergeCompellingCandidates(
          await this.seams.discoverCandidates({ lat: pos.lat, lng: pos.lng }, radius),
          radius,
        );
      }
      let served = false;
      // Pool exhaustion (Dec 13, 2026 — the Point Loma church
      // run): ordering demotion inside a fixed top-6 slice was
      // insufficient in a house-saturated pool, because the
      // slice itself was mostly houses and the bottom of the
      // ordering is what filled the queue. Outside the walking
      // regime the cycle's slice is now composed by class:
      // up to six unblocked STRONG candidates (not drive-
      // demoted — candidateDriveDemoted) from the whole
      // discovery pool, then demoted candidates only to fill
      // the slice, plus at most two demoted tries behind a
      // full strong six. A demoted seat therefore requires
      // the stronger pool in reach to be TRIED first in this
      // very cycle and fail to serve — exhaustion, not mere
      // existence (a strong candidate that cannot serve today,
      // dead live lane and all, does not silence the tour
      // behind a house that could). Tier-1 house exceptions
      // are strong class and keep their standing. On foot the
      // rings' proximity slice stands exactly as before.
      const top = this.walkingRegime
        ? candidates.slice(0, 6)
        : (() => {
            const pool = candidates.filter(
              c => !this.subjectBlocked(backend.placeKeyOf(c.name), c),
            );
            const strong = pool.filter(c => !this.candidateDriveDemoted(c));
            const demoted = pool.filter(c => this.candidateDriveDemoted(c));
            if (demoted.length === 0) return candidates.slice(0, 6);
            const strongSlice = strong.slice(0, 6);
            const demotedSlice = demoted.slice(
              0,
              Math.max(6 - strongSlice.length, Math.min(2, demoted.length)),
            );
            return [...strongSlice, ...demotedSlice];
          })();
      // Angle-level block (Dec 7, 2026): derive the heard
      // angles of the batch's heard places before the gate
      // below judges them — an underived place would judge at
      // place level and the unheard angle would never deal.
      // The heard-place guard is load-bearing, not a shortcut:
      // the await yields the cycle, and an unconditional yield
      // reordered the welcome-vs-area-story offer race on area
      // entry (the DD-1a regression, found in this build's
      // harness runs) — derivation only ever matters for
      // places the ledger actually holds.
      if (top.some(c => this.heardTopics.has(backend.placeKeyOf(c.name)))) {
        await this.deriveHeardAnglesForCandidates(top);
      }
      // Drive-level arc (Dec 7, 2026 — the levers build): a
      // TIE-BREAK among this cycle's candidates, below every
      // fit, queue, and judge law — Erik's Dec 7 drives
      // sounded 14 units, all full-length, four long tellings
      // opening Drive 2 back to back. When the units already
      // committed (the sounding story, the waiting story)
      // share a length class with the candidate the cycle
      // would serve first — the first SERVABLE candidate:
      // the loop's own first test (not subject-blocked)
      // decides who that is, so an already-committed
      // candidate at the head of the slice cannot trigger a
      // preference the loop would never have acted on — and
      // a later servable candidate is predicted (storyShape,
      // off the very pick serveCandidate would make) to
      // serve at a DIFFERENT class, that candidate is
      // preferred — moved ahead of the first servable one,
      // nothing else reordered: discovery's order stands
      // inside each class, every candidate still passes its
      // own gates in serveCandidate, and a preferred
      // candidate that fails to serve simply yields to the
      // next, exactly as an unpreferred one does. No
      // prediction (the library rung stands down for the
      // place) reads as no class, and no class never wins.
      // Driving regimes only: on foot the rings' proximity
      // order is the whole law, and this preference does not
      // touch it.
      if (!this.walkingRegime && top.length > 1) {
        const prevClasses = new Set<LengthClass>();
        for (const it of [this.player.current, this.player.waitingStory]) {
          if (it && it.kind === 'story') prevClasses.add(this.serveLengthClassOf(it));
        }
        if (prevClasses.size > 0) {
          const firstIdx = top.findIndex(
            c => !this.subjectBlocked(backend.placeKeyOf(c.name), c),
          );
          if (firstIdx >= 0) {
            const classes = top.map(c => this.predictedLengthClass(c));
            if (classes[firstIdx] !== null && prevClasses.has(classes[firstIdx])) {
              const altIdx = classes.findIndex(
                (cl, i) =>
                  i > firstIdx &&
                  cl !== null &&
                  !prevClasses.has(cl) &&
                  !this.subjectBlocked(backend.placeKeyOf(top[i].name), top[i]),
              );
              if (altIdx > firstIdx) {
                const [alt] = top.splice(altIdx, 1);
                top.splice(firstIdx, 0, alt);
                this.emit('arc_candidate_preferred', {
                  subject: backend.placeKeyOf(alt.name),
                  length_class: classes[altIdx],
                  prev_classes: [...prevClasses],
                });
              }
            }
          }
        }
      }
      // Register + house demotion (Dec 8, 2026 register class;
      // houses join it Dec 13, 2026 — the old house exclusion
      // is gone, Tier-1 house exceptions excepted): in DRIVE
      // mode, drive-demoted candidates (candidateDriveDemoted:
      // register-class subjects and non-exception houses) sort
      // behind every stronger class in the cycle's slice —
      // they are tried only after the stronger classes within
      // reach are exhausted (the slice composition above
      // already draws the strong six from the whole pool; this
      // partition re-asserts the order after the arc lever) —
      // and the loop below caps register serves at ONE per
      // drive and house commits per rolling window, never
      // while another of the class is in hand (the Dec 8
      // arrival-window cluster and the Dec 13 five-house
      // drive are the same failure in two classes). Ordering
      // here is a stable partition: discovery's order stands
      // inside each class. Walking contexts are untouched —
      // on foot the rings' proximity order is the whole law,
      // exactly as the arc preference above already rules.
      if (!this.walkingRegime && top.length > 1) {
        const strong = top.filter(c => !this.candidateDriveDemoted(c));
        const demoted = top.filter(c => this.candidateDriveDemoted(c));
        if (demoted.length > 0 && strong.length > 0) {
          top.splice(0, top.length, ...strong, ...demoted);
        }
        // Portal-pair ordering (Dec 13, 2026 recalibration):
        // the partition must not demote a portal-licensed
        // house behind its OWN payload. The payload serving
        // first on its own consumes the very story that
        // licenses the house, and the pair — the one legal
        // form of a house serve — can never form. A licensed
        // house therefore moves to immediately ahead of its
        // payload candidate when that candidate stands ahead
        // of it in the slice; every other stronger candidate
        // keeps its place ahead of the house, and the payload
        // still sounds immediately after it. The house-commit
        // cap and register cap in the loop below still bound
        // how often any pair can form.
        if (this.imagabilityContext() === 'driving') {
          for (let i = 0; i < top.length; i++) {
            const candidate = top[i];
            if (!this.candidateIsHouse(candidate)) continue;
            if (this.candidateTier1HouseException(candidate)) continue;
            const target = this.portalTargetFor(candidate);
            if (!target) continue;
            const targetIdx = top.findIndex(
              c => backend.placeKeyOf(c.name) === target.place_key,
            );
            if (targetIdx >= 0 && targetIdx < i) {
              top.splice(i, 1);
              top.splice(targetIdx, 0, candidate);
            }
          }
        }
      }
      for (let i = 0; i < top.length; i++) {
        const candidate = top[i];
        if (this.subjectBlocked(backend.placeKeyOf(candidate.name), candidate)) continue;
        // The register cap + cluster gate (Dec 8, 2026): one
        // register-class serve per drive, and never a second
        // while one is sounding or waiting. A gated candidate
        // is skipped, not blocked — the cycle moves on to
        // ordinary material, and the subject stays unheard
        // for a later drive.
        const isHouse = this.candidateIsHouse(candidate);
        // A house in walking/passenger context stands outside
        // the register cap too (Dec 13, 2026 imagability
        // scope); a non-house register subject keeps the
        // Dec 8 cap in every non-walking context, as before.
        const registerClass =
          !this.walkingRegime &&
          this.candidateRegisterClass(candidate) &&
          !(isHouse && this.imagabilityContext() !== 'driving');
        if (
          registerClass &&
          (this.registerServesThisTour > 0 || this.registerClassInHand())
        ) {
          continue;
        }
        // House-commit cap (Dec 13, 2026 — see
        // HOUSE_COMMIT_WINDOW_MS): driving only, non-exception
        // houses only. A capped house is skipped, not blocked;
        // it stays unheard for a later window or drive.
        if (isHouse && !this.candidateTier1HouseException(candidate) && this.houseCommitCapped()) {
          continue;
        }
        // Portal-or-nothing (Erik's ruling, Nov 14, 2026;
        // imagability widening Dec 13, 2026, recalibrated the
        // same day): a house candidate serves ONLY with its
        // portal payload identified, and so does a
        // designation-led niche subject while driving
        // (imagability.ts isDesignationLedNiche — registry
        // designation, origin/building telling, single-angle
        // shelf, zero canonical topics, no imaginable
        // place-type: several weak signals coinciding). An
        // ordinary landmark with sparse metadata seats on its
        // own; sparse is not niche. The
        // payload is an unheard, non-house shelf story the
        // linkage ties to the subject, in serve range now,
        // clearing the payload strength bar, which the
        // obligation below queues immediately after it. No
        // payload at strength, no serve: the cycle moves on
        // and the slot goes to ordinary material. While
        // another portal is mid-flight — obligation owed or
        // payload already waiting — no second portal subject
        // commits.
        let portalTarget: backend.LibraryIndexEntry | null = null;
        // The portal license binds DRIVING (Dec 13, 2026
        // imagability scope): on foot or as a passenger the
        // subject can be seen, so a house seats on its own
        // there; the Nov 14 portal-or-nothing ruling was a
        // driving doctrine and Erik's imagability principle
        // names its context. Route composition (driving) keeps
        // the full gate through housePortal.ts.
        if (
          (isHouse && this.imagabilityContext() === 'driving') ||
          this.candidateNeedsPortal(candidate)
        ) {
          if (this.portalObligation || this.portalPayloadWaiter) continue;
          portalTarget = this.portalTargetFor(candidate);
          if (!portalTarget) continue;
        }
        // Demoted material never challenges a committed
        // waiter (Dec 13, 2026): a drive-demoted candidate
        // seats into an empty waiting slot only — it must not
        // displace a stronger story already promised the next
        // slot, however fresh or near it is. Strong candidates
        // keep the ordinary displacement contest below.
        if (
          !this.walkingRegime &&
          this.player.waitingStory &&
          (this.candidateDriveDemoted(candidate) ||
          (candidate.source === 'library' && !this.itemIsHouseStory(this.player.waitingStory)))
        ) {
          continue;
        }
        // Every candidate is served and offered: the player's
        // displacement ruling (Q3/Q6) decides what an occupied
        // slot does with it, and a generated item that lands
        // 'buffer' is retained as prefetch text below — minting a
        // challenger is how displacement gets evaluated at all.
        const item = await this.serveCandidate(candidate, top);
        if (!item) continue; // S8: a failed serve refunds its decision
        if (this.phase !== 'active') {
          item.silent = true;
          this.player.abandon(item);
          break;
        }
        this.inflight.add(item.subject as string);
        const landed = this.player.offerStory(item, candidate.tier1);
        if (landed === 'buffer') {
          this.inflight.delete(item.subject as string);
          // The slot is full and this story did not displace it.
          // A generated text is retained as prefetch (S10) instead
          // of being thrown away, and the uncommitted item settles
          // silently, exactly once. Only a Tier-1 candidate further
          // down the list can still change the slot.
          if (item.source.kind === 'synth' && item.text) {
            const key = backend.placeKeyOf(candidate.name);
            this.buffer.set(key, {
              subject: key,
              text: item.text,
              generatedAt: item.generatedAt ?? this.clock.now(),
              candidate,
            });
          }
          item.silent = true;
          this.player.abandon(item);
          if (!top.slice(i + 1).some(c => c.tier1)) break;
          continue;
        }
        if (portalTarget) {
          this.portalObligation = {
            subject: backend.placeKeyOf(candidate.name),
            targetKey: portalTarget.place_key,
            targetAngle: portalTarget.angle,
          };
        }
        if (registerClass) this.registerServesThisTour += 1;
        served = true;
        break;
      }
      // The area fallback fills SILENCE, not the slot behind a
      // playing story: a generic area story must never pre-claim
      // position 2 ahead of named places the next cycle could
      // serve (place-first, S4/S5 — relevancy).
      if (
        !served &&
        !this.player.waitingStory &&
        !this.player.current &&
        this.modeName() !== 'highway'
      ) {
        await this.serveAreaStory();
      }
    } catch (err) {
      /* a failed cycle schedules nothing; triggers keep arriving (S2) */
      this.diag('pipeline', 'serve-cycle', err);
    } finally {
      this.cycling = false;
      if (this.cycleAgain) {
        this.cycleAgain = false;
        void this.runServeCycle('again');
      }
    }
  }

  /** True while either failure economy stands: live generation pauses; banked serves are preferred (E3/E6). */
  private liveStandDown(): boolean {
    const now = this.clock.now();
    return now < this.stormUntil || now < this.synthStandDownUntil;
  }

  /** Quota-dead library-first mode (Dec 30, 2026): when a live
   * lane has tripped (429), stop burning queue time on live
   * attempts; pre-rendered library serves. Logged once per tour. */
  private quotaDeadMode(): boolean {
    const dead = this.seams.storyQuotaTripped() || this.seams.ttsQuotaTripped();
    if (dead && !this.quotaDeadLogged) {
      this.quotaDeadLogged = true;
      this.emit('quota_dead_mode', {
        story_quota: this.seams.storyQuotaTripped(),
        tts_quota: this.seams.ttsQuotaTripped(),
        ms_from_tour_start: this.clock.now() - this.tourStartAt,
      });
    }
    return dead;
  }

  /**
   * Local density for the version decision (short cuts,
   * Nov 12, 2026): canonical library stories inside the
   * serve radius of the current position — twin rows deduped
   * to their base (stories, not rows), heard-blocked places
   * out. Freeform has no forward path to measure a gap
   * along, so its sparse signal IS a low in-radius count;
   * the single term is the whole freeform form of the
   * doctrine, by design (routeMode §density).
   */
  private shortCutDensityHere(): number {
    if (!this.position) return 0;
    const radius = this.modeName() === 'walking' ? 700 : 1600;
    const seen = new Set<string>();
    for (const e of this.libraryIndex) {
      if (e.angle === 'filler' || isSituatingAngle(e.angle) || INTRO_ANGLES.has(e.angle) || isWovenTwinAngle(e.angle)) continue;
      if (isKidAngle(e.angle)) continue; // kid rows are not freeform supply
      if (this.entryGeoFenced(e)) continue; // fenced rows are not servable supply (Dec 2, 2026)
      if (this.entryHeardCrossDay(e)) continue; // angle level (Dec 7, 2026): unheard angles of heard places still supply
      if (calculateDistance(this.position.lat, this.position.lng, e.lat, e.lng) > radius) continue;
      seen.add(`${e.place_key}|${isShortCutAngle(e.angle) ? e.angle.slice(0, -SHORT_CUT_SUFFIX.length) : e.angle}`);
    }
    return seen.size;
  }

  /**
   * The version assignment (short cuts, Nov 12, 2026 —
   * "density sets the cut", freeform form), factored into one
   * helper Nov 15, 2026 so every lane that builds an item from
   * a shelf entry applies the ONE rule: when the index carries
   * the entry's short-cut twin (undealt) and the ground here
   * is dense, the twin serves; on sparse ground — or where no
   * twin exists — the entry itself serves, unchanged. Used by
   * the serve cycle / portal discharge (libraryItemForEntry)
   * and by the welcome lane (shelfIntroItem): before Nov 15
   * the welcome lane built its item straight from the intro
   * rows and could never reach a twin at all (the Nov 15
   * scoring audit's Q6 — 14 of 188 welcome places hold cuts
   * the lane structurally could not use).
   */
  private versionedEntry(entry: backend.LibraryIndexEntry): backend.LibraryIndexEntry {
    const key = entry.place_key;
    const dealt = this.dealtAngles.get(key) ?? new Set<string>();
    const twinEntry = this.libraryIndex.find(
      e => e.place_key === key && e.angle === entry.angle + SHORT_CUT_SUFFIX && !dealt.has(e.angle),
    );
    if (
      twinEntry &&
      // Angle-level block (Dec 7, 2026): a twin whose story the
      // cross-day ledger already holds (heard in either length —
      // the derivation unifies by base angle) never serves.
      !this.crossDayHeardAngles.has(`${key}|${entry.angle}`) &&
      this.shortCutDensityHere() >= SHORT_CUT_DENSE_FREEFORM_MIN
    ) {
      return twinEntry;
    }
    return entry;
  }

  /**
   * Build the audible item for one library index entry. The
   * version assignment rides along via versionedEntry: when
   * the index carries the entry's short cut and the ground
   * here is dense, the cut serves; on sparse ground the full
   * version carries. Null when the row itself cannot be
   * read. Shared by the serve cycle's candidate path and the
   * portal discharge, so a portal payload sounds exactly as
   * it would have sounded on its own serve.
   */
  private async libraryItemForEntry(
    entry: backend.LibraryIndexEntry,
    tier1: boolean,
  ): Promise<AudibleItem | null> {
    // Geo-fence backstop (Dec 2, 2026): every lane that builds an
    // item from a shelf entry passes through here (the serve
    // cycle, the portal discharge), so a fenced entry builds
    // nothing even if a selection path upstream missed the gate.
    if (this.entryGeoFenced(entry)) return null;
    // Tale-lockout backstop (Dec 2, 2026), the geo-fence's twin:
    // an entry whose tale already sounded this tour builds
    // nothing, whichever selection path led here. (The version
    // twin below carries the same tale by registry construction,
    // so the entry's tale is the serve's tale.)
    if (this.entryTaleLocked(entry)) return null;
    const serveEntry = this.versionedEntry(entry);
    const row = await this.seams.fetchLibraryRow(serveEntry.place_key, serveEntry.angle);
    if (!row) return null;
    // A version swap (the twin serves): stamp the FULL
    // telling's duration on the item, so judgeStory's age
    // bound prices the family's ground window, not the cut's
    // own shorter length (Dec 7, 2026 — see ageBoundSec).
    let fullDurationSec: number | undefined;
    if (serveEntry !== entry) {
      const baseRow = await this.seams.fetchLibraryRow(entry.place_key, entry.angle);
      if (baseRow) fullDurationSec = estimateSpeechDurationS(baseRow.story_text);
    }
    const item = this.makeItem({
      kind: 'story',
      label: row.place_name,
      source: { kind: 'url', url: this.seams.bucketUrl(row.audio_path) },
      durationSec:
        shortCutDurationSecFor(row.place_key, row.angle) ?? estimateSpeechDurationS(row.story_text),
      onSettle: rec => this.onStorySettle(item, rec),
      tempo: { placeKey: serveEntry.place_key, angle: serveEntry.angle },
      story: {
        subject: serveEntry.place_key,
        angleOf: serveEntry.angle,
        storySource: 'library',
        anchor: { lat: row.lat, lng: row.lng },
        generatedAt: this.clock.now(),
        text: row.story_text,
        taleId: this.entryTaleId(serveEntry),
        tier1,
        fullDurationSec,
      },
    });
    return item;
  }

  /** The F1 house classification for one library index entry (name signal, or the Architecture topic tag). */
  private isHouseEntry(e: backend.LibraryIndexEntry): boolean {
    return isHouseStory({ placeName: e.place_name, topics: tagsFor(e.place_key, e.angle).topics });
  }

  /**
   * Is this discovery candidate a registry house? By its own
   * name (the F1 freeform signal), or by the shelf row the
   * serve would actually draw — the two names are the same
   * place in different dialects, and the gate judges the
   * place, not the spelling.
   */
  private candidateIsHouse(candidate: facts.Candidate): boolean {
    if (isHousePlaceName(candidate.name)) return true;
    const key = backend.placeKeyOf(candidate.name);
    return this.libraryIndex.some(e => e.place_key === key && !isKidAngle(e.angle) && this.isHouseEntry(e));
  }

  /** Is a committed item a house story (name signal, or its shelf row's Architecture tag)? */
  private itemIsHouseStory(item: AudibleItem): boolean {
    if (isHousePlaceName(item.label)) return true;
    return (
      !!item.subject &&
      this.libraryIndex.some(
        e => e.place_key === item.subject && !isKidAngle(e.angle) && this.isHouseEntry(e),
      )
    );
  }

  /**
   * The register class (Dec 8, 2026 — Erik's ruling, the
   * drive-fixes build): the subjects Erik named from that
   * morning's drive — "local city register stories seem
   * insignificant." The class, from the signals the shelf
   * itself carries: a subject is register-class when its
   * claim on the listener is its DESIGNATION — it stands in
   * the historic registry by name (the sd-historic-registry
   * data the fact packs already read) AND its shelf carries
   * no stronger angle — no people, event, cultural, or
   * legends telling anywhere on the subject. A landmark
   * with a people's story or an event on its shelf (the
   * Hotel del Coronado is registry-listed too) is not
   * register-class: it has a story beyond its plaque.
   * House-class subjects were EXCLUDED from this class until
   * Dec 13, 2026, on the theory that portal-or-nothing was
   * stricter than demotion. The Point Loma drive disproved
   * the theory in practice: the portal gate tested only
   * proximity (98% pass) and ordering demotion inside a
   * house-saturated slice still filled the queue with
   * houses. Houses now stand in this class like every other
   * designation-led subject — same partition, same one-per-
   * drive cap — with ONE exemption: a Tier-1 house exception
   * (the tour-important houses, Nov 15, 2026) keeps its
   * standing and is never register-class. Portal-or-nothing
   * and the house-commit cap stand above this demotion, as
   * before. Computed once per index (the index is replaced
   * wholesale when the shelf reloads; the cache keys on its
   * identity).
   */
  private registerClassKeySet(): Set<string> {
    if (this.registerClassCache?.index === this.libraryIndex) {
      return this.registerClassCache.keys;
    }
    const registryNames = REGISTRY_NAMES;
    const byKey = new Map<string, backend.LibraryIndexEntry[]>();
    for (const e of this.libraryIndex) {
      if (isKidAngle(e.angle)) continue; // kid rows cast no register shadow
      const list = byKey.get(e.place_key) ?? [];
      list.push(e);
      byKey.set(e.place_key, list);
    }
    const keys = new Set<string>();
    for (const [key, entries] of byKey) {
      // A stronger angle anywhere on the subject — on the
      // standing index, or in the shelf's own tags registry
      // (routeTags, generated from the full shelf) — takes
      // the subject out of the class: it has a story beyond
      // its plaque.
      if (STRONGER_TAGGED_KEYS.has(key)) continue;
      if (entries.some(e => STRONGER_ANGLES.has(baseAngleOf(e.angle)))) continue;
      // Tier-1 house exceptions keep their standing (Dec 13,
      // 2026): the curated tour-important houses are not
      // designation-led subjects, whatever register lists
      // them. Judged on the shelf name and the key dialect.
      if (entries.some(e => isTier1HouseException(e.place_name) || isTier1HouseException(key))) {
        continue;
      }
      if (entries.some(e => registryNames.has(normalizeRegistryName(e.place_name)))) {
        keys.add(key);
      }
    }
    this.registerClassCache = { index: this.libraryIndex, keys };
    return keys;
  }

  /** Is this candidate a Tier-1 house exception, on either name it carries? */
  private candidateTier1HouseException(candidate: facts.Candidate): boolean {
    return (
      isTier1HouseException(candidate.name) ||
      (candidate.registry !== null && isTier1HouseException(candidate.registry.name))
    );
  }

  /** Is this discovery candidate a register-class subject? Houses included since Dec 13, 2026. */
  private candidateRegisterClass(candidate: facts.Candidate): boolean {
    // Tier-1 house exceptions keep their standing: never
    // register-class, never drive-demoted, never house-capped.
    // A Tier-1 candidate likewise: curated recognition is the
    // opposite of designation-led (imagability.ts prices tier
    // standing as passing alone), so a Tier-1 registry
    // building is not register-class however its shelf reads.
    if (candidate.tier1) return false;
    if (this.candidateTier1HouseException(candidate)) return false;
    const key = backend.placeKeyOf(candidate.name);
    if (this.registerClassKeySet().has(key)) return true;
    // A Places-only candidate (no shelf at all): a registry
    // name is its whole claim — designation-grade ground,
    // unless the standing shelf knows a stronger angle for
    // it (then the shelf's story is the claim, and the
    // candidate is ordinary material).
    if (!this.libraryIndex.some(e => e.place_key === key && !isKidAngle(e.angle))) {
      if (STRONGER_TAGGED_KEYS.has(key)) return false;
      if (REGISTRY_NAMES.has(normalizeRegistryName(candidate.name))) return true;
    }
    return false;
  }

  /**
   * The spliced-audio cap's verdict (Dec 30, 2026): the
   * tour's one surprise is spent when a spliced telling has
   * sounded this tour OR one is in hand (sounding or
   * waiting) — the register cap's cluster test in spliced
   * form, so a second archival/ambient telling never queues
   * behind the first. Every lane that can seat a shelf
   * telling reads this one predicate: the serve cycle
   * (eligibleLibraryEntry), the portal payload
   * (portalTargetFor), and the day bank.
   */
  private splicedAudioCapSpent(): boolean {
    if (this.splicedServesThisTour > 0) return true;
    return [this.player.current, this.player.waitingStory].some(it =>
      isSplicedAudioAngle(it?.angleOf),
    );
  }

  /**
   * The leading-question ration's verdict (Dec 31, 2026):
   * a leading telling may seat only when the tour's two
   * quiz opens are not spent — sounded plus in hand
   * (sounding or waiting) — AND the story it would sound
   * immediately after is not itself a quiz open. The
   * predecessor is the waiting story when one stands,
   * else the sounding story, else the last sounded story
   * (tissue in hand — a bridge, a filler — does not
   * separate tellings). Every lane that can seat a shelf
   * telling reads this one predicate: the serve cycle
   * (eligibleLibraryEntry), the portal payload
   * (portalTargetFor), the junction row, and the day bank.
   */
  private leadingQuestionSeatOk(): boolean {
    const inHand = [this.player.current, this.player.waitingStory];
    const inHandLeading = inHand.filter(it =>
      isLeadingQuestionAngle(it?.angleOf),
    ).length;
    if (this.leadingServesThisTour + inHandLeading >= LEADING_QUESTION_CAP_PER_TOUR) {
      return false;
    }
    const waiting = this.player.waitingStory;
    if (waiting) return !isLeadingQuestionAngle(waiting.angleOf);
    const current = this.player.current;
    if (current && current.kind === 'story') {
      return !isLeadingQuestionAngle(current.angleOf);
    }
    return !this.lastSoundedStoryWasLeading;
  }

  /** A register-class story is in hand (sounding or waiting): the cluster test. */
  private registerClassInHand(): boolean {
    const keys = this.registerClassKeySet();
    return [this.player.current, this.player.waitingStory].some(
      it => !!it?.subject && keys.has(it.subject),
    );
  }

  /** The imagability context: walking regime, declared passenger, else driving (the screen's binding case). */
  private imagabilityContext(): ImagabilityContext {
    if (this.walkingRegime) return 'walking';
    if (this.declaredModeFn?.() === 'passenger') return 'passenger';
    return 'driving';
  }

  /**
   * Drive-demoted (Dec 13, 2026): the class that sorts behind
   * every stronger candidate and seats only on pool
   * exhaustion — register-class subjects (houses now
   * included) and non-exception houses generally, including
   * houses the register definition misses (a stronger angle
   * on the shelf, or no registry name). In walking/passenger
   * contexts a house is not demoted (eyes can see it); the
   * register demotion's own walking exemption is the cycle's
   * (!walkingRegime at its call sites), unchanged.
   */
  private candidateDriveDemoted(candidate: facts.Candidate): boolean {
    // Tier-1 standing is curated recognition: never demoted,
    // house or register subject alike (the exception list is
    // the house form of the same standing).
    if (candidate.tier1) return false;
    if (this.candidateTier1HouseException(candidate)) return false;
    const isHouse = this.candidateIsHouse(candidate);
    if (isHouse && this.imagabilityContext() !== 'driving') {
      // A passenger/walker house stands on its own; only a
      // non-house register subject keeps the demotion there.
      return false;
    }
    return isHouse || this.candidateRegisterClass(candidate);
  }

  /**
   * The house-commit cap's verdict (Dec 13, 2026 — see
   * HOUSE_COMMIT_WINDOW_MS): driving only; a house already in
   * hand (sounding, waiting, or its payload waiting) bars the
   * next house outright, then the rolling window and the
   * non-house-commit spacing bind. Dropped house commits
   * counted at commitment, so churn cannot re-deal around it.
   */
  private houseCommitCapped(): boolean {
    if (this.imagabilityContext() !== 'driving') return false;
    if (this.portalObligation || this.portalPayloadWaiter) return true;
    const houseInHand = [this.player.current, this.player.waitingStory].some(
      it => !!it && this.itemIsHouseStory(it) && !isTier1HouseException(it.label),
    );
    if (houseInHand) return true;
    if (this.houseCommitsThisTour === 0) return false;
    if (this.clock.now() - this.lastHouseCommitAt < HOUSE_COMMIT_WINDOW_MS) return true;
    return this.nonHouseCommitsSinceHouse < HOUSE_MIN_NON_HOUSE_COMMITS;
  }

  /**
   * The shelf signals imagability judgment reads for one
   * place: every angle and canonical topic the standing
   * index and the tags registry (routeTags, the full shelf)
   * carry for it. The index is the runtime witness, the
   * registry the second — a subject's breadth is a fact
   * about its shelf, not about which rows indexed this tour.
   */
  private shelfSignalsFor(placeKey: string): { shelfAngles: string[]; topics: string[] } {
    if (this.shelfSignalsCache?.index !== this.libraryIndex) {
      const acc = new Map<string, { angles: Set<string>; topics: Set<string> }>();
      const slot = (key: string) => {
        let entry = acc.get(key);
        if (!entry) {
          entry = { angles: new Set(), topics: new Set() };
          acc.set(key, entry);
        }
        return entry;
      };
      for (const e of this.libraryIndex) {
        if (isKidAngle(e.angle)) continue; // kid breadth is not adult recognition
        const entry = slot(e.place_key);
        entry.angles.add(e.angle);
        for (const t of tagsFor(e.place_key, e.angle).topics) entry.topics.add(t);
      }
      for (const id of Object.keys(ROUTE_TAGS)) {
        const cut = id.lastIndexOf('|');
        if (cut < 0) continue;
        if (isKidAngle(id.slice(cut + 1))) continue;
        const entry = slot(id.slice(0, cut));
        entry.angles.add(id.slice(cut + 1));
        for (const t of ROUTE_TAGS[id].topics) entry.topics.add(t);
      }
      const byKey = new Map<string, { shelfAngles: string[]; topics: string[] }>();
      for (const [key, entry] of acc) {
        byKey.set(key, { shelfAngles: [...entry.angles], topics: [...entry.topics] });
      }
      this.shelfSignalsCache = { index: this.libraryIndex, byKey };
    }
    return this.shelfSignalsCache.byKey.get(placeKey) ?? { shelfAngles: [], topics: [] };
  }

  /** The imagability ref for one shelf entry, enriched with every signal the tour holds. */
  private imagabilityRefForEntry(
    entry: backend.LibraryIndexEntry,
    tier1: boolean,
  ): ImagabilityRef {
    const shelf = this.shelfSignalsFor(entry.place_key);
    const presence = presenceFor(entry.place_key, entry.angle);
    return {
      placeKey: entry.place_key,
      placeName: entry.place_name,
      angle: entry.angle,
      topics: shelf.topics,
      shelfAngles: shelf.shelfAngles,
      tier1,
      tier1HouseException: isTier1HouseException(entry.place_name),
      presence: presence?.presence ?? null,
      protectedRegister: presence?.protected ?? false,
      registryDesignated: REGISTRY_NAMES.has(normalizeRegistryName(entry.place_name)),
      houseImportanceVerdict: houseImportanceFor(entry.place_name)?.verdict ?? null,
    };
  }

  /**
   * Does this candidate need a portal payload to seat
   * (Dec 13, 2026 — imagability.ts, recalibrated same day)?
   * Houses always do while driving (portal-or-nothing; the
   * cycle checks them separately). A non-house subject does
   * only when it is designation-led niche — registry
   * designation, origin/building telling, single-angle
   * shelf, zero canonical topics, no imaginable place-type,
   * below the recognition bar (isDesignationLedNiche). An
   * ordinary landmark with sparse metadata — single row, no
   * tags — seats on its own: sparse is not niche, and the
   * register demotion + cap still order designation-led
   * subjects behind stronger material. A live-only Places candidate
   * is not screened here: it carries no shelf unit to judge,
   * its telling is not designation-led by construction, and
   * Places popularity is its recognition evidence — the
   * screen binds the shelf/registry subjects Erik's
   * principle named. Register-class candidates are shelf or
   * registry subjects by definition and are screened through
   * their entry (or, shelf-less registry candidates, through
   * their designation-led name alone).
   */
  private candidateNeedsPortal(candidate: facts.Candidate): boolean {
    const context = this.imagabilityContext();
    if (context !== 'driving') return false;
    if (candidate.tier1) return false;
    const key = backend.placeKeyOf(candidate.name);
    const dealt = this.dealtAngles.get(key) ?? new Set<string>();
    const picked = this.eligibleLibraryEntry(key, dealt);
    if (picked) {
      return imagabilityVerdict(
        this.imagabilityRefForEntry(picked.entry, candidate.tier1),
        context,
      ).needsPortal;
    }
    if (this.candidateRegisterClass(candidate)) {
      // No eligible shelf row (heard/dealt, or registry-only):
      // the serve would be cache/live material on a
      // designation-led subject — judged on its name, topics
      // and registry standing, angle unknown.
      const shelf = this.shelfSignalsFor(key);
      return imagabilityVerdict(
        {
          placeKey: key,
          placeName: candidate.name,
          angle: '',
          topics: shelf.topics,
          shelfAngles: shelf.shelfAngles,
          tier1: candidate.tier1,
          tier1HouseException: this.candidateTier1HouseException(candidate),
          registryDesignated:
            candidate.registry !== null ||
            REGISTRY_NAMES.has(normalizeRegistryName(candidate.name)),
          houseImportanceVerdict: houseImportanceFor(candidate.name)?.verdict ?? null,
          userRatings: candidate.userRatings,
        },
        context,
      ).needsPortal;
    }
    return false;
  }

  /**
   * The portal payload a portal-licensed candidate would owe:
   * the strongest unheard non-house library story in serve
   * range that housePortal's linkage ties to the subject (a
   * subject link first, then the subject's own ground) AND
   * that clears the payload strength bar (Dec 13, 2026 —
   * imagability.ts: proximity alone no longer licenses the
   * serve; Famosa Slough and a high school by distance fail,
   * Liberty Station and a subject-linked person story pass).
   * Null when no payload at strength can follow — and then
   * the subject does not serve (portal-or-nothing, Nov 14,
   * 2026). Payloads are shelf stories: the follow-on must be
   * as certain as the shelf can make it, so the live lane
   * never mints a payload. Each payload ref carries the
   * strength signals the tour holds: shelf breadth and topic
   * union, presence class, national-register tier standing.
   */
  private portalTargetFor(candidate: facts.Candidate): backend.LibraryIndexEntry | null {
    if (!this.position) return null;
    // In the walking regime the payload's serve range is the
    // widest ring — the same ground the judge will honor.
    const radius = this.walkingRegime
      ? WALKING_RING_RADII_M[WALKING_RING_RADII_M.length - 1]
      : this.modeName() === 'walking'
        ? 700
        : 1600;
    const houseRef: PortalStoryRef = {
      placeKey: backend.placeKeyOf(candidate.name),
      placeName: candidate.name,
      angle: '',
      topics: [],
      lat: candidate.lat,
      lng: candidate.lng,
    };
    const refs: { ref: PortalStoryRef; entry: backend.LibraryIndexEntry }[] = [];
    for (const e of this.libraryIndex) {
      if (
        e.angle === 'filler' ||
        isSituatingAngle(e.angle) ||
        INTRO_ANGLES.has(e.angle) ||
        isWovenTwinAngle(e.angle) ||
        isShortCutAngle(e.angle) ||
        isKidAngle(e.angle)
      )
        continue;
      // Spliced-audio cap: a payload never becomes the
      // tour's second surprise.
      if (isSplicedAudioAngle(e.angle) && this.splicedAudioCapSpent()) continue;
      // Leading-question ration: a payload never becomes
      // a third quiz open or an adjacent one.
      if (isLeadingQuestionAngle(e.angle) && !this.leadingQuestionSeatOk()) continue;
      if (calculateDistance(this.position.lat, this.position.lng, e.lat, e.lng) > radius) continue;
      if (this.entryGeoFenced(e)) continue; // geo-fence (Dec 2, 2026): no home rows abroad
      if (this.entryTaleLocked(e)) continue; // tale lockout (Dec 2, 2026): a told tale is no payload
      if (this.entryHeardCrossDay(e)) continue; // angle level (Dec 7, 2026): an unheard angle of a heard place is a lawful payload
      if ((this.toldCount.get(e.place_key) ?? 0) > 0) continue;
      if (this.dealtAngles.get(e.place_key)?.has(e.angle)) continue;
      if (this.subjectBlocked(e.place_key, null)) continue;
      const strengthRef = this.imagabilityRefForEntry(
        e,
        NATIONAL_REGISTRY_NAMES.has(normalizeRegistryName(e.place_name)),
      );
      refs.push({
        ref: {
          ...strengthRef,
          placeKey: e.place_key,
          placeName: e.place_name,
          angle: e.angle,
          lat: e.lat,
          lng: e.lng,
        },
        entry: e,
      });
    }
    const found = findPortalTarget(houseRef, refs.map(r => r.ref));
    if (!found) return null;
    return refs.find(r => r.ref === found.target)?.entry ?? null;
  }

  /**
   * Discharge the portal obligation while the subject sounds:
   * the payload takes the (empty) waiting slot, so it is the
   * very next story. Returns true when this cycle's work is
   * the portal's — either the payload was offered, or the
   * slot is being held for it (another story must not slip
   * in ahead of the payload while the subject still sounds).
   * False when no portal is mid-flight at the sounding edge.
   * A landed payload is recorded as the committed portal
   * payload waiter (Dec 13, 2026): discharge no longer erases
   * the debt's protection at the offer — mayDisplace refuses
   * every newcomer against that waiter until it sounds or
   * settles, so a priority corridor story can no longer take
   * the slot the house's serve was licensed by.
   */
  private async servePortalTarget(): Promise<boolean> {
    const ob = this.portalObligation;
    if (!ob) return false;
    const current = this.player.current;
    if (!current || current.subject !== ob.subject) return false;
    if (this.player.waitingStory) return true; // the slot is spoken for; hold the line
    const entry = this.libraryIndex.find(
      e => e.place_key === ob.targetKey && e.angle === ob.targetAngle,
    );
    if (
      !entry ||
      this.entryGeoFenced(entry) ||
      this.entryTaleLocked(entry) ||
      this.subjectBlocked(ob.targetKey, null)
    ) {
      // The payload became unservable after the subject
      // committed (dealt elsewhere, dropped, row gone, or its
      // tale told by another lane). The gate did its work at
      // commit time; release the slot rather than stall the
      // tour behind a dead debt.
      this.diag('portal', 'payload-unavailable', `${ob.subject} -> ${ob.targetKey}`);
      this.portalObligation = null;
      return false;
    }
    const item = await this.libraryItemForEntry(entry, false);
    if (!item) {
      this.diag('portal', 'payload-unbuildable', `${ob.subject} -> ${ob.targetKey}`);
      this.portalObligation = null;
      return false;
    }
    this.inflight.add(item.subject as string);
    const landed = this.player.offerStory(item, false);
    if (landed === 'buffer') {
      // Raced at the slot: abandon quietly and retry on the
      // next cycle while the house still sounds.
      this.inflight.delete(item.subject as string);
      item.silent = true;
      this.player.abandon(item);
      return true;
    }
    this.diag('portal', 'payload-served', `${ob.subject} -> ${ob.targetKey}`);
    this.portalPayloadWaiter = {
      subject: ob.subject,
      targetKey: ob.targetKey,
      targetAngle: ob.targetAngle,
      itemId: item.id,
    };
    this.portalObligation = null;
    return true;
  }

  /**
   * The library entry a place would serve (Dec 7, 2026 —
   * extracted from serveCandidate for the arc lever's
   * prediction, so the prediction and the serve can never
   * disagree about the pick): place-first at any eligible
   * undealt angle (S5), the partner class's approved telling
   * ahead of the rotation, today's dated telling ahead of
   * the plain find. Null when the library rung stands down
   * for this place. `isDated` reports whether the pick IS
   * the dated entry (the day bank's precedence reads it).
   */
  private eligibleLibraryEntry(
    key: string,
    dealt: Set<string>,
  ): { entry: backend.LibraryIndexEntry; isDated: boolean } | null {
    const eligibleEntry = (e: backend.LibraryIndexEntry): boolean =>
      e.place_key === key &&
      e.angle !== 'filler' && !isSituatingAngle(e.angle) &&
      !INTRO_ANGLES.has(e.angle) &&
      // Kid tranche (Dec 14, 2026): freeform excludes kid
      // rows entirely until rider W3 wires a preset surface
      // here — safe default, no fence fork.
      !isKidAngle(e.angle) &&
      // Spliced-audio cap (Dec 30, 2026): once the tour's
      // one archival/ambient surprise has sounded or is in
      // hand, spliced rows stand down — the find falls to
      // the place's next angle, exactly as a heard angle's
      // does, and the telling stays unheard for a later
      // drive.
      !(isSplicedAudioAngle(e.angle) && this.splicedAudioCapSpent()) &&
      // Leading-question ration (Dec 31, 2026): once the
      // tour's two quiz opens are spent (sounded or in
      // hand), or the previous story was itself a quiz
      // open, leading rows stand down — the find falls to
      // the place's next angle, exactly as a heard
      // angle's does, and the telling stays unheard for a
      // later drive.
      !(isLeadingQuestionAngle(e.angle) && !this.leadingQuestionSeatOk()) &&
      !this.entryGeoFenced(e) && // geo-fence (Dec 2, 2026): home rows never serve abroad
      !isWovenTwinAngle(e.angle) &&
      // A short cut is never picked AS an angle: left in
      // the find, the rotation would deal full and short
      // as two different stories (Nov 12, 2026).
      !isShortCutAngle(e.angle) &&
      !dealt.has(e.angle) &&
      // Angle-level block (Dec 7, 2026): an angle the cross-day
      // ledger already holds is not eligible — the find falls
      // to the place's next angle, and only when every angle
      // is heard does the library rung stand down entirely.
      !this.entryHeardCrossDay(e) &&
      // The day bank's spent discipline (Dec 6, 2026): a
      // telling that already sounded as today's bank
      // filler does not re-serve as a story this tour —
      // a told tale stays told, in whichever lane told it.
      !this.dayBankSpent.has(`${e.place_key}|${e.angle}`) &&
      // Tale lockout (Dec 2, 2026): an entry whose tale already
      // sounded this tour is not eligible — the find falls to
      // the place's next angle, and when every angle carries
      // the told tale, to the cache/buffer/live rungs below
      // (whose live text is briefed with the told tales and
      // checked against them), never to a same-tale re-serve.
      !this.entryTaleLocked(e);
    // Partner class (v16.2 Slice 1): when an ACTIVE partner
    // owns this place, its frozen set's approved telling is
    // the row this place serves — the exact telling the
    // partner signed off on, ahead of the place's rotation.
    // Heard discipline still binds: a dealt approved angle
    // falls back to the ordinary find below. Null while the
    // registry is dormant, so the find is exactly today's.
    const partnerAngle = partnerApprovedAngleFor(key);
    // On This Day (Dec 5, 2026): at a place whose shelf
    // holds today's anniversary telling, the dated telling
    // is the place's serve — the freeform form of the
    // GPS-triggered preference (at the ground, on the
    // date). It picks only among ELIGIBLE entries: heard
    // exclusion, the tale lockout, the geo-fence and the
    // version discipline have all already spoken in
    // eligibleEntry, and the date re-opens none of them.
    // It yields to the partner class above — a partner's
    // approved telling is a commitment; the date is a
    // preference. On a day with nothing keyed for this
    // place the find is the pre-feature find.
    const todayMd = monthDayOf(this.clock.now());
    const datedEntry = this.libraryIndex.find(
      e =>
        eligibleEntry(e) &&
        dateFor(e.place_key, e.angle, todayMd.month, todayMd.day) !== null,
    );
    const entry =
      (partnerAngle !== null
        ? this.libraryIndex.find(e => eligibleEntry(e) && e.angle === partnerAngle)
        : undefined) ??
      datedEntry ??
      this.libraryIndex.find(eligibleEntry);
    if (!entry) return null;
    return { entry, isDated: datedEntry !== undefined && entry === datedEntry };
  }

  /**
   * The length class of a serve, read off the item's own
   * sounded span (Dec 7, 2026 — the arc lever): the bands
   * are the audits', the span is the one the fit pricing
   * already stands on.
   */
  private serveLengthClassOf(item: AudibleItem): LengthClass {
    return lengthClassOfSec(this.soundedSpanSec(item));
  }

  /**
   * The length class a candidate WOULD serve at (Dec 7,
   * 2026 — the arc lever's prediction): the class of the
   * registry entry for the very pick serveCandidate would
   * make (eligibleLibraryEntry — one pick, two readers).
   * Null when the library rung would stand down for the
   * place: cache/live serves carry no prediction, and an
   * unpredicted candidate simply never wins the preference.
   */
  private predictedLengthClass(candidate: facts.Candidate): LengthClass | null {
    const key = backend.placeKeyOf(candidate.name);
    const dealt = this.dealtAngles.get(key) ?? new Set<string>();
    const picked = this.eligibleLibraryEntry(key, dealt);
    if (!picked) return null;
    return storyShapeFor(picked.entry.place_key, picked.entry.angle).lengthClass;
  }

  /** library → on-device/shared cache → buffered prefetch text → live (S4/S5). */
  private async serveCandidate(
    candidate: facts.Candidate,
    nearby: facts.Candidate[] = [],
  ): Promise<AudibleItem | null> {
    const key = backend.placeKeyOf(candidate.name);
    // Angle-level block (Dec 7, 2026): the find below refuses
    // the place's heard angles, so the derivation lands first.
    if (this.heardTopics.has(key)) await this.deriveHeardAngles(key);
    // Library, place-first at any eligible undealt angle (S5).
    const dealt = this.dealtAngles.get(key) ?? new Set<string>();
    const picked = this.eligibleLibraryEntry(key, dealt);
    const entry = picked?.entry ?? null;
    if (entry) {
      const item = await this.libraryItemForEntry(entry, candidate.tier1);
      if (item) {
        // Serve-time queue+span pricing (Dec 7, 2026 — the
        // diagnostics' fix, generalising the first-intro fit
        // test's queue+span pricing to mid-tour serves): the
        // item is priced against the window the QUEUE leaves
        // it — projected sound start (the sounding unit's
        // remainder plus the waiting unit whole) carried along
        // the driver's heading, judged by judgeStory's own
        // geometry there. A full telling that no longer fits
        // serves as its short cut when the cut fits; when
        // neither version fits, the item still serves as
        // built — the pricing chooses the VERSION, and the
        // dequeue judge (with the corrected age bound,
        // ageBoundSec) remains the only killer. (A refusal
        // form of this pricing stood here during the build
        // and was removed on harness evidence: it stranded
        // committed waiters the judge itself passes — see
        // landsWithinGround. The Derby-Pendleton death,
        // Dec 7, 2026, is cured by the age bound pricing the
        // full telling's span, replayed in LK-40.) The
        // cache/live rungs below are not
        // fallbacks for a misfit shelf telling: live carries
        // the same projection in generationWouldLand, and a
        // cached telling would face the same geometry older.
        const fitted = await this.fitLibraryServeToQueue(item, entry, candidate.tier1);
        if (!fitted) return null;
        // The day bank's precedence (Dec 6, 2026): a dated
        // telling serving at its own ground is the day's
        // date beat — the bank stands down for the rest of
        // the tour.
        if (picked?.isDated) this.groundDateServedToday = true;
        return fitted;
      }
      // The row vanished between the index and the fetch:
      // fall through to the cache / live lanes, as before.
    }
    // Shared on-device/ephemeral cache (tour_stories via the backend function).
    const cached = await this.seams
      .findCachedStory(candidate.lat, candidate.lng, 300, LEO_PERSONA_VERSION)
      .catch(() => null);
    // Portal-or-nothing (Nov 14, 2026): the cache lane is a
    // re-serve of generated material — a cached telling whose
    // subject is a house is a standalone house serve wearing
    // another candidate's coat, and it does not serve either.
    if (
      cached &&
      !this.subjectBlocked(backend.placeKeyOf(cached.topic), candidate) &&
      !isHousePlaceName(cached.topic) &&
      // Tale lockout (Dec 2, 2026): a cached telling of a tale
      // told this tour does not re-serve — the lane falls
      // through to the buffer/live rungs.
      !this.liveTextLockedTale(cached.story_text)
    ) {
      const cachedAt = cached.created_at ? Date.parse(cached.created_at) : NaN;
      const item = this.makeItem({
        kind: 'story',
        label: cached.topic,
        source: { kind: 'synth', text: cached.story_text },
        durationSec: estimateSpeechDurationS(cached.story_text),
        onSettle: rec => this.onStorySettle(item, rec),
        story: {
          subject: backend.placeKeyOf(cached.topic),
          writebackAngle: this.generatedAngle('landmark_live', cached.story_text),
          storySource: 'cache',
          anchor: { lat: candidate.lat, lng: candidate.lng },
          // Q9: a cache serve carries the row's real generation
          // timestamp — never a re-stamp at serve time.
          generatedAt: Number.isFinite(cachedAt) ? cachedAt : this.clock.now(),
          text: cached.story_text,
          tier1: candidate.tier1,
        },
      });
      this.stampLiveTale(item);
      return item;
    }
    // Buffered prefetch text (S10: an option, re-entering through every gate).
    const buffered = this.buffer.get(key);
    if (buffered) {
      this.buffer.delete(key);
      // Tale lockout (Dec 2, 2026): a buffered telling of a tale
      // told since it was banked does not serve; the entry is
      // spent either way (a locked text must not re-offer on a
      // later cycle), and the lane falls through to live.
      if (!this.liveTextLockedTale(buffered.text)) {
        return this.liveStoryItem(
          candidate,
          buffered.text,
          buffered.generatedAt,
          buffered.fetchMs ?? null,
          buffered.signatureFact ?? null,
          buffered.angle,
        );
      }
    }
    // Houses are shelf-only (Nov 16, 2026 — Day-12 field fix):
    // the live lane never commissions a house telling. A house
    // candidate that reaches this point has no undealt shelf
    // row (the library lane above dealt it, portal obligation
    // and all); minting its telling live was pure churn in the
    // field — two houses generated in the Day-12 drive's first
    // minutes and displaced within seconds — and every other
    // generated lane already refuses to stand a house up alone
    // (the cache lane above, the prefetch bank). The candidate
    // is simply skipped as a live candidate; the cycle moves
    // on. Portal-or-nothing continues to govern the shelf
    // serve, unchanged.
    if (this.candidateIsHouse(candidate)) return null;
    // Compelling-first fallback (Dec 31, 2026): quota-dead live
    // never burns queue time; the cycle falls to library offers.
    if (this.quotaDeadMode()) return null;
    // Live generation stands down while a failure economy stands
    // (E3/E6): banked material above is the tour's voice meanwhile.
    if (this.liveStandDown()) return null;
    // Fit check (Nov 1): do not spend a generation on a story
    // whose projected start already fails the freshness geometry
    // — it would be minted only to be dropped at dequeue. The
    // cycle prefers the next candidate.
    if (!this.generationWouldLand(candidate)) return null;
    // Live generation with a full fact pack (S7).
    const isRetell = candidate.tier1 && (this.toldCount.get(key) ?? 0) === 1;
    // A generation already in flight from a missed deadline:
    // never commission a duplicate. At queue head it cannot
    // help this cycle (library fallback speaks); behind a
    // playing story, await it as ordinary prefetch.
    const silenceRisk = !this.player.current && !this.player.waitingStory;
    const pending = this.pendingLive.get(key);
    if (pending) {
      if (silenceRisk) return null;
      await pending.catch(() => undefined);
      const banked = this.buffer.get(key);
      if (banked && !this.liveTextLockedTale(banked.text)) {
        this.buffer.delete(key);
        return this.liveStoryItem(candidate, banked.text, banked.generatedAt, banked.fetchMs ?? null, banked.signatureFact ?? null, banked.angle);
      }
      return null;
    }
    try {
      const area = this.area;
      const generate = async (): Promise<{ text: string; fetchMs: number }> => {
        const pack = await this.seams.buildFactPack(
          candidate,
          area,
          nearby.filter(c => c.name !== candidate.name),
        );
        const prompt = this.storyPrompt(candidate, pack, isRetell);
        const fetchStart = this.clock.now();
        const text = await this.seams.generateStory(prompt);
        const fetchMs = this.clock.now() - fetchStart;
        this.sampleLatency(this.fetchSamples, fetchMs);
        return { text, fetchMs };
      };
      const generation = generate();
      let result: { text: string; fetchMs: number } | null;
      if (silenceRisk) {
        let timer: unknown = null;
        const deadline = new Promise<null>(resolve => {
          timer = this.clock.setTimeout(() => resolve(null), LIVE_QUEUE_HEAD_DEADLINE_MS);
        });
        try {
          result = await Promise.race([generation, deadline]);
        } finally {
          if (timer !== null) this.clock.clearTimeout(timer);
        }
        if (result === null) {
          // Deadline missed: library fallback speaks this cycle.
          // The generation continues in background; on landing it
          // banks into the prefetch buffer if still relevant
          // (not blocked, geometry still lands, tale unlocked).
          this.emit('live_deadline_missed', { subject: key, deadline_ms: LIVE_QUEUE_HEAD_DEADLINE_MS });
          const bank = generation.then(({ text, fetchMs }) => {
            if (this.liveTextLockedTale(text)) return;
            const angle = this.generatedAngle('landmark_live', text);
            this.writeBackGeneratedText({
              placeName: candidate.name, angle,
              lat: candidate.lat, lng: candidate.lng, text, source: 'late',
            });
            if (this.phase !== 'active') return;
            if (this.subjectBlocked(key, candidate)) return;
            if (!this.generationWouldLand(candidate)) return;
            this.buffer.set(key, {
              subject: key, text, angle, generatedAt: this.clock.now(), candidate,
              fetchMs, signatureFact: leadFactFromText(text),
            });
            this.emit('live_deadline_banked', { subject: key, fetch_ms: fetchMs });
          }).catch(() => undefined).finally(() => this.pendingLive.delete(key));
          this.pendingLive.set(key, bank);
          return null;
        }
      } else {
        result = await generation;
      }
      const { text, fetchMs } = result;
      // Tale lockout (Dec 2, 2026): a live telling that retells
      // a tale told this tour is refused BEFORE it can enter
      // the shared cache — the cache must never become the
      // lockout's back door on a later cycle or drive.
      const lockedTale = this.liveTextLockedTale(text);
      if (lockedTale) {
        this.emit('story_tale_rejected', { subject: key, tale_id: lockedTale });
        return null;
      }
      void this.seams.putCachedStory(
        this.sessionId,
        candidate.name,
        text,
        candidate.lat,
        candidate.lng,
        LEO_PERSONA_VERSION,
      );
      const angle = this.generatedAngle('landmark_live', text);
      this.writeBackGeneratedText({
        placeName: candidate.name, angle,
        lat: candidate.lat, lng: candidate.lng, text, source: 'live',
      });
      return this.liveStoryItem(candidate, text, this.clock.now(), fetchMs, leadFactFromText(text), angle);
    } catch (err) {
      this.diag('text', 'generation-failed', err);
      // Q14: a retell generation that cannot produce a complete,
      // distinct story declines — the generator signals it with
      // an empty response, which the seam surfaces as the
      // empty-text failure. That decline spends the retell slot
      // (no second retell attempt this tour). A network/quota
      // failure is not a decline: it refunds under S8 like any
      // other failed serve.
      if (isRetell && err instanceof Error && /empty/.test(err.message)) {
        this.retellUsed.add(key);
      }
      return null;
    }
  }

  private liveStoryItem(
    candidate: facts.Candidate,
    text: string,
    generatedAt: number,
    fetchMs: number | null = null,
    signatureFact: string | null = null,
    angle: string = this.generatedAngle('landmark_live', text),
  ): AudibleItem {
    const item = this.makeItem({
      kind: 'story',
      label: candidate.name,
      source: { kind: 'synth', text },
      durationSec: estimateSpeechDurationS(text),
      onSettle: rec => this.onStorySettle(item, rec),
      story: {
        subject: backend.placeKeyOf(candidate.name),
        writebackAngle: angle,
        storySource: 'live',
        anchor: { lat: candidate.lat, lng: candidate.lng },
        generatedAt,
        text,
        tier1: candidate.tier1,
        fetchMs,
        signatureFact,
      },
    });
    // Stamp the telling's tale (identified at the STAMP bar) so
    // its settle locks the tale for the shelf lanes (Dec 2, 2026).
    this.stampLiveTale(item);
    return item;
  }

  /**
   * Does the shelf hold an intro row for this area (either
   * variant)? Read from the tour's library index: the index is
   * fetched once at tour start and carries the intro rows keyed
   * by area name (the same rows fetchIntroRows would return —
   * the INTRO_ANGLES note at the top of this file), so the
   * area-story path can ask without a network round trip on a
   * hot serve path, and without consulting the welcome lane's
   * seam during a nested-area deferral (SL-04's invariant). An
   * empty index (backend unconfigured, fetch failed) answers
   * no — the live area-story lane keeps its long-tail behavior.
   */
  private areaHasShelfIntro(name: string): boolean {
    // Geo-fence (Dec 2, 2026): abroad, the shelf intro cannot
    // serve (shelfIntroItem is gated), so it must not stand the
    // live area story down either — the answer is "no shelf
    // intro can serve here", and the live lane keeps the ground.
    if (this.geoFenced()) return false;
    const written = backend.normalizePlaceKey(name);
    const spoken = backend.placeKeyOf(name);
    return this.libraryIndex.some(
      e => (e.place_key === written || e.place_key === spoken) && INTRO_ANGLES.has(e.angle),
    );
  }

  private async serveAreaStory(): Promise<void> {
    if (!this.position) return;
    const name = this.area.neighborhood ?? this.area.city;
    const subject = name ? `area:${name.toLowerCase()}` : 'area:the road';
    if (this.subjectBlocked(subject, null)) return;
    // One orientation slot (Nov 1): if this area's WELCOME already
    // sounded on this pass, the generic area story is the same act
    // in a second voice — the stacking the field drive reported.
    // Stand down; named places and the filler lane own the gap.
    if (name && this.orientationSpent.has(name.toLowerCase())) return;
    // Rest-of-drive dedupe (Nov 20, 2026 — gate Item 7a): the
    // per-pass slot above re-opens on re-entry; the drive's
    // memory does not. If this place's orientation sounded at
    // ANY earlier point in the drive — welcome or area story —
    // the generic area story stands down for good, banked
    // text included (the Nov 19 evening Bay Ho double).
    if (name && this.orientationServed.has(name.toLowerCase())) return;
    // No generic area story for a shelf-intro area (Nov 2): the
    // banked intro IS that area's overview, and the welcome path
    // owns it in every heard state (first entry → greeting
    // variant, re-entry → plain, cross-day → live alternate).
    // The generic live area story duplicating it was the
    // Clairemont field defect — two overviews of the same
    // neighborhood back to back — and this path is not a back
    // door around the welcome doctrine. Zero generation spend
    // here for such areas; areas with NO intro row keep the
    // live area story (the long-tail lane working as intended).
    if (name && this.areaHasShelfIntro(name)) return;
    // Banked orientation text (Nov 2): an area story discharged
    // at dequeue by the orientation race was salvaged into the
    // private buffer unheard (see onStorySettle); on a later
    // pass whose slot is open again it serves from the bank
    // instead of spending a second generation — the SL-06
    // salvage contract, area lane. (For a shelf-intro area the
    // stand-down above wins: the banked text simply never
    // re-serves, which is correct — it should never have been
    // generated. Since Nov 20, 2026 the rest-of-drive dedupe
    // guard above stands this path down in practice: banked
    // area text exists only where an orientation already
    // sounded this drive, which is exactly the guard's
    // condition. The path stays as the salvage contract's
    // shape, behind the guard.)
    if (name) {
      const banked = this.buffer.get(subject);
      if (banked) {
        this.buffer.delete(subject);
        // Tale lockout (Dec 2, 2026): banked text telling a tale
        // told since it was banked does not serve — the lane
        // falls through to a fresh, briefed generation.
        if (!this.liveTextLockedTale(banked.text)) {
          const item = this.makeItem({
            kind: 'story',
            label: `The story of ${name}`,
            source: { kind: 'synth', text: banked.text },
            durationSec: estimateSpeechDurationS(banked.text),
            onSettle: rec => this.onStorySettle(item, rec),
            story: {
              subject,
              storySource: 'buffered',
              anchor: null,
              regionAnchored: true,
              generatedAt: banked.generatedAt,
              text: banked.text,
              fetchMs: banked.fetchMs ?? null,
            },
          });
          this.stampLiveTale(item);
          this.inflight.add(subject);
          const landed = this.player.offerStory(item, false);
          if (landed === 'buffer') {
            this.inflight.delete(subject);
            item.silent = true;
            this.player.abandon(item);
          }
          return;
        }
      }
    }
    try {
      const pseudo: facts.Candidate = {
        name: name ?? 'the road from here',
        lat: this.position.lat,
        lng: this.position.lng,
        source: 'places',
        types: ['area'],
        rating: null,
        userRatings: null,
        address: null,
        tier1: false,
        partnerId: null,
        score: 0,
        registry: null,
        distanceM: 0,
      };
      const pack = await this.seams.buildFactPack(pseudo, this.area, []);
      const rural = this.modeName() === 'rural';
      const threadBlock = this.tourThreadBlock();
      const prompt = [
        `MODE: ${this.modeName()}`,
        rural
          ? 'RURAL MODE: there is no landmark here. Talk about the road, the county, the terrain — per your rural instructions.'
          : `AREA STORY: tell the story of ${name ?? 'this stretch of road'} itself — the neighborhood scale, not a single pin.`,
        `FACT PACK:\n${facts.factPackText(pack)}`,
        ...(threadBlock ? [threadBlock] : []),
        this.exclusionsLine(),
        ...(this.toldTales.size > 0 ? [this.toldTalesLine()] : []),
      ].join('\n\n');
      const fetchStart = this.clock.now();
      const text = await this.seams.generateStory(prompt);
      // Tale lockout (Dec 2, 2026): a generated area story that
      // retells a told tale is refused — this lane's failure
      // mode is designed silence, and the filler lane owns the
      // gap exactly as it does for a generation failure.
      const lockedTale = this.liveTextLockedTale(text);
      if (lockedTale) {
        this.emit('story_tale_rejected', { subject, tale_id: lockedTale });
        return;
      }
      const areaAngle = this.generatedAngle('landmark_live', text);
      if (name) {
        this.writeBackGeneratedText({
          placeName: name, angle: areaAngle,
          lat: this.position.lat, lng: this.position.lng, text, source: 'area',
        });
      }
      const item = this.makeItem({
        kind: 'story',
        label: name ? `The story of ${name}` : 'The road from here',
        source: { kind: 'synth', text },
        durationSec: estimateSpeechDurationS(text),
        onSettle: rec => this.onStorySettle(item, rec),
        story: {
          subject,
          writebackAngle: areaAngle,
          storySource: 'live',
          anchor: { lat: this.position.lat, lng: this.position.lng },
          regionAnchored: true,
          generatedAt: this.clock.now(),
          text,
          fetchMs: this.clock.now() - fetchStart,
        },
      });
      this.stampLiveTale(item);
      this.inflight.add(subject);
      const landed = this.player.offerStory(item, false);
      if (landed === 'buffer') {
        this.inflight.delete(subject);
        item.silent = true;
        this.player.abandon(item);
      }
    } catch {
      /* designed silence: the filler lane owns the gap (§7) */
    }
  }

  /**
   * The thread as a prompt block (P3 salvage, A's tourThreadBlock
   * contract): delivered tellings in order, ~40 tokens each, hard
   * cap ~1900 chars with the oldest lines dropped first. '' until
   * the first telling is delivered — so a tour's first-story prompt
   * is byte-identical to the pre-thread prompt.
   */
  private tourThreadBlock(limit = 10): string {
    const entries = this.thread.slice(-limit);
    if (entries.length === 0) return '';
    const MAX_THREAD_LINE_CHARS = 1900;
    const lines: string[] = [];
    let used = 0;
    for (let i = entries.length - 1; i >= 0; i--) {
      const e = entries[i];
      const angle = e.angle ? e.angle.replace(/^landmark_/, '').replace(/_/g, ' ') : null;
      const line =
        `${e.subject}` +
        (angle ? ` — ${angle}` : '') +
        (e.signatureFact ? ` — "${e.signatureFact}"` : '');
      if (lines.length > 0 && used + line.length > MAX_THREAD_LINE_CHARS) break;
      lines.unshift(line);
      used += line.length;
    }
    return (
      'TOUR THREAD SO FAR — the stories this listener has actually heard this tour, in order. ' +
      'This is continuity material, not content: you may weave AT MOST ONE line of callback or contrast drawn from it into this story. ' +
      'This story stays about the ground in front of you — nothing in the thread is retold or re-explained, and a fact listed under another place belongs to THAT place; never attribute it to the place you are telling now.\n' +
      lines.map((l, i) => `${i + 1}. ${l}`).join('\n')
    );
  }

  private storyPrompt(candidate: facts.Candidate, pack: facts.FactPack, isRetell = false): string {
    const parts = [
      `MODE: ${this.modeName()}`,
      `Tell the story of ${candidate.name}.`,
      `FACT PACK:\n${facts.factPackText(pack)}`,
    ];
    if (this.lastSubject) {
      parts.push(
        `The previous story was about ${this.lastSubject}. Write your own one-sentence transition if a genuine one exists; never force a connection.`,
      );
    }
    const threadBlock = this.tourThreadBlock();
    if (threadBlock) parts.push(threadBlock);
    if (isRetell) {
      // Q14: a retell must be genuinely distinct material at a new
      // angle. If the fact pack cannot support that, the generator
      // declines with an empty response rather than repeating —
      // an empty generation is a failed serve (S8 refund), and the
      // retell slot is spent only if a telling is committed.
      parts.push(
        `RETELL: ${candidate.name} was already told once this tour. Tell a SECOND, genuinely different story about it — new material, new angle, nothing repeated from a first telling. If the fact pack cannot support a complete, distinct story, return an empty response instead of repeating.`,
      );
    }
    parts.push(this.exclusionsLine(isRetell ? candidate.name : null));
    // Tale lockout (Dec 2, 2026): live story generation is
    // briefed with the tour's told tales, not just told places —
    // a tale can live under another place's name.
    if (this.toldTales.size > 0) parts.push(this.toldTalesLine());
    return parts.join('\n\n');
  }

  private exclusionsLine(excludeName: string | null = null): string {
    const told = [...this.toldCount.keys()]
      .filter(k => k !== (excludeName ? backend.placeKeyOf(excludeName) : ''))
      .slice(0, 12);
    if (told.length === 0) return '';
    return `Already told this tour (do not retell or re-center these): ${told.join('; ')}.`;
  }

  // ------------------------------------------------------------ tale lockout (Dec 2, 2026)

  /** The registry tale a shelf row carries (null for singleton
   * tales, which the subject machinery already governs). */
  private entryTaleId(entry: { place_key: string; angle: string }): string | null {
    return taleIdForRow(entry.place_key, entry.angle);
  }

  private entryTaleLocked(entry: { place_key: string; angle: string }): boolean {
    const tale = this.entryTaleId(entry);
    return tale !== null && this.toldTales.has(tale);
  }

  private rowTaleLocked(row: { place_key: string; angle: string }): boolean {
    const tale = taleIdForRow(row.place_key, row.angle);
    return tale !== null && this.toldTales.has(tale);
  }

  /** The prompt briefing for live generation: the tales told this
   * tour, by subject and signature terms — not just place names.
   * The Dec 2 field failure was a live welcome briefed by place
   * that retold the corridor lane's tale; place-name exclusions
   * (exclusionsLine) cannot catch that, because the tale's subject
   * is not the welcome's place. */
  private toldTalesLine(): string {
    if (this.toldTales.size === 0) return '';
    const list = [...this.toldTales.values()].slice(0, 12).join('; ');
    return `Tales already told this tour — do not retell any of these, under any place's name or framing: ${list}. If the place you are telling is known for one of these tales, tell a DIFFERENT story about the place instead.`;
  }

  /** Does this live-generated text retell a tale told this tour?
   * (Signature-term identification at the REJECT bar, consulted
   * only against the told tales.) Returns the locked tale id. */
  private liveTextLockedTale(text: string): string | null {
    if (this.toldTales.size === 0 || !text) return null;
    const id = identifyTaleInText(text, TALE_REJECT_BAR, new Set(this.toldTales.keys()));
    return id ? id.taleId : null;
  }

  /** Stamp a live telling with the registry tale it tells, when
   * the text identifies one at the stricter STAMP bar — so its
   * settle locks that tale for the shelf lanes too. Returns the
   * stamped tale id (or the one already carried). */
  private stampLiveTale(item: AudibleItem): string | null {
    if (item.taleId) return item.taleId;
    if (!item.text) return null;
    const id = identifyTaleInText(item.text, TALE_STAMP_BAR);
    if (id) item.taleId = id.taleId;
    return item.taleId ?? null;
  }

  // ------------------------------------------------------------ telling ledger (§3)

  /**
   * WHY a subject is blocked, when it is (Erik, Oct 30): the
   * welcome lane treats a block from the cross-day heard set
   * differently from every in-tour state (see serveOwedWelcome),
   * so the composition is named rather than collapsed to a bit.
   * The story lane keeps using subjectBlocked, whose verdict this
   * decomposition preserves exactly — check order, the drop-spot
   * expiry side effect, and the Q14 exception included.
   */
  private subjectBlockReason(
    subject: string,
    candidate: facts.Candidate | null,
  ): 'inflight' | 'crossday' | 'drop' | 'told' | null {
    if (this.inflight.has(subject)) return 'inflight';
    // P4 (cross-day heard ledger): a subject this device heard on a
    // previous day is blocked for ordinary serves. This is the
    // no-repeat discipline a local commuter feels: yesterday's
    // stories do not re-serve today. The guard (nothing told THIS
    // tour) keeps the in-tour Tier-1 retell exception below
    // reachable: subjects settle into the heard set as they deliver,
    // but a subject with an in-tour telling is judged by the in-tour
    // rules, not the cross-day one.
    // Angle level (Dec 7, 2026 — Erik's ruling on the drive
    // diagnostics): the block spends the place only when every
    // seatable ANGLE is heard — a place with an unheard angle
    // left is not 'crossday' at all, and serveCandidate deals
    // the unheard angle (its eligibleEntry refuses the heard
    // ones). Places with no seatable shelf angles, and places
    // whose derivation hasn't landed, judge at place level
    // exactly as before (see placeCrossDayFullyHeard).
    if (
      this.heardTopics.has(subject) &&
      (this.toldCount.get(subject) ?? 0) === 0 &&
      this.placeCrossDayFullyHeard(subject)
    )
      return 'crossday';
    // Q12: queueing commits a subject temporarily; an unheard
    // settle RELEASES it (the corridor Q11 consumption is the one
    // exception, tracked in corridorConsumed). A subject that
    // failed or was displaced unsounded is simply available to
    // the next serve cycle on the same evidence (S8).
    const dropSpot = this.judgeDropSpots.get(subject);
    if (dropSpot && this.position) {
      if (calculateDistance(this.position.lat, this.position.lng, dropSpot.lat, dropSpot.lng) <= 250) {
        return 'drop';
      }
      this.judgeDropSpots.delete(subject);
    }
    const told = this.toldCount.get(subject) ?? 0;
    if (told >= 1) {
      // Q14: a Tier-1 place may be retold exactly once, at an undealt
      // angle, and only if genuinely distinct material exists — the
      // generator is instructed to decline rather than repeat.
      if (candidate?.tier1 && told === 1 && !this.retellUsed.has(subject)) return null;
      return 'told';
    }
    return null;
  }

  private subjectBlocked(subject: string, candidate: facts.Candidate | null): boolean {
    return this.subjectBlockReason(subject, candidate) !== null;
  }

  /**
   * §8 commitment: a location story files story_played exactly once,
   * when it takes the waiting slot (or the element). (Q14's retell
   * slot is spent by a DELIVERED retell or a material decline —
   * never by a queue-level drop: an unheard settle releases the
   * subject, retell eligibility included, per Q12.)
   */
  private onStoryCommitted(item: AudibleItem): void {
    const subject = item.subject ?? item.label;
    // House-commit cap bookkeeping (Dec 13, 2026 — see
    // HOUSE_COMMIT_WINDOW_MS): counted HERE, at commitment,
    // whichever lane committed it and whether it later sounds
    // or drops — churn (three of Dec 13's five houses dropped
    // unsounded and the next house dealt minutes later) must
    // not reset the cap. Tier-1 house exceptions neither
    // spend nor reset the spacing; every other story commit
    // (payload, corridor, welcome, landmark) counts toward
    // the non-house spacing.
    if (this.itemIsHouseStory(item) && !isTier1HouseException(item.label)) {
      this.houseCommitsThisTour += 1;
      this.lastHouseCommitAt = this.clock.now();
      this.nonHouseCommitsSinceHouse = 0;
    } else if (!this.itemIsHouseStory(item)) {
      this.nonHouseCommitsSinceHouse += 1;
    }
    // P1 salvage: commit stamp for the settle record (queue wait,
    // horizon, subject distance at serve), and the first-serve
    // audit — was the tour's first story the welcome, a landmark,
    // or an area story (A's first_serve, filed once per tour).
    const stampDistanceM =
      item.anchor && this.position
        ? Math.round(
            calculateDistance(this.position.lat, this.position.lng, item.anchor.lat, item.anchor.lng),
          )
        : null;
    this.commitStamps.set(item.id, {
      at: this.clock.now(),
      horizonS: this.horizonSec(),
      distanceM: stampDistanceM,
    });
    if (!this.firstServeFiled) {
      this.firstServeFiled = true;
      this.emit('first_serve', {
        source: subject.startsWith('welcome:')
          ? 'welcome'
          : subject.startsWith('area:')
            ? 'area'
            : 'landmark',
      });
    }
    // §8 payload enriched Oct 29, 2026 (B instrumentation gap found on
    // the first graded drive): topic / distance / queue / anchor keys
    // match A's vocabulary so the shared analytics view grades both
    // builds identically. subject + angle ride along for the raw log.
    this.emit('story_played', {
      subject,
      topic: item.label,
      source: item.storySource ?? 'live',
      angle: item.angleOf ?? null,
      tale_id: item.taleId ?? null,
      framing: item.framing ?? null,
      subject_lat: item.anchor?.lat ?? null,
      subject_lng: item.anchor?.lng ?? null,
      // Entry fix (Nov 7): where the driver was when this
      // welcome's area was resolved — pairs with the
      // generation-time subject anchor above. Live welcomes
      // only; null everywhere else.
      entry_lat: item.entryAnchor?.lat ?? null,
      entry_lng: item.entryAnchor?.lng ?? null,
      distance_m:
        item.anchor && this.position
          ? Math.round(
              calculateDistance(this.position.lat, this.position.lng, item.anchor.lat, item.anchor.lng),
            )
          : null,
      queue_depth: (this.player.current ? 1 : 0) + (this.player.waitingStory ? 1 : 0),
    });
    // A committed story never waits on commentary.
    this.yieldCommentary();
    this.notify();
  }

  private onStorySettle(item: AudibleItem, rec: SettleRecord): void {
    const subject = item.subject ?? '';
    this.inflight.delete(subject);
    // Portal-or-nothing (Nov 14, 2026): the obligation dies
    // with its subject's settle, discharged or not — a
    // subject that settled unsounded owes nothing, and one
    // whose payload was queued handed the debt to the
    // committed-payload record at the offer. A debt still
    // live at this point is a miss worth seeing in the field
    // logs: the payload never took the slot (occupied at
    // every edge, or the subject never sounded).
    if (this.portalObligation && subject === this.portalObligation.subject) {
      this.diag('portal', 'payload-missed', `${subject} -> ${this.portalObligation.targetKey}`);
      this.portalObligation = null;
    }
    // The committed payload settled (Dec 13, 2026): sounded,
    // or expired at the dequeue judge — either way its
    // displacement protection ends with it.
    if (this.portalPayloadWaiter?.itemId === item.id) {
      this.portalPayloadWaiter = null;
    }
    // Pass-by conversion records (Nov 5) die with the item's
    // settle — any settle, sounded or silent: the offered-
    // welcome record must never point at an item the player no
    // longer holds, and a retained fact pack belongs to a
    // welcome still in flight.
    if (this.offeredWelcome?.item === item) this.offeredWelcome = null;
    if (subject.startsWith('welcome:')) this.welcomePacks.delete(subject);
    // Uncommitted items (withdrawn to the prefetch buffer, orphaned
    // at teardown) settle silently: §8's terminal pair binds
    // committed stories only — never both, never neither, and
    // nothing at all for a story that was never committed.
    if (item.silent || !item.committed) {
      this.notify();
      return;
    }
    if (rec.sounded) this.fillersSinceStory = 0; // Dec 31 filler ration
    // Corridor consumption (Q11/Q12's one release exception).
    if (
      item.corridorSegmentId &&
      (rec.sounded || rec.dropReason === 'stale_highway' || rec.dropReason === 'stale-behind' || rec.dropReason === 'stale-opposing')
    ) {
      this.corridorConsumed.add(item.corridorSegmentId);
      // Covered ground (offset seating rule, Nov 25, 2026):
      // the same settle that consumes the segment covers its
      // span — sounded, or dropped stale after commitment, the
      // stretch has had its telling for this tour, and every
      // overlapping sibling stands down (see
      // checkCorridorTrigger's winner selection).
      const coveredSegment = CORRIDOR_SEGMENTS.find(s => s.id === item.corridorSegmentId);
      if (coveredSegment && !this.corridorCovered.some(s => s.id === coveredSegment.id)) {
        this.corridorCovered.push(coveredSegment);
      }
    }
    // Synthesis stand-down bookkeeping (the resolve-path economy).
    if (!rec.sounded && rec.failKind === 'synthesis') {
      this.synthFailStreak += 1;
      if (this.synthFailStreak === 3) this.tripSynthStandDown();
    }
    // O15: an unheard WELCOME remains owed, on the 180 s cooldown.
    if (subject.startsWith('welcome:')) {
      this.welcomeOffered = false;
      if (rec.sounded) this.welcomeSoundedThisTour = true;
      if (
        !rec.sounded &&
        (rec.dropReason === 'welcome-outrun' || rec.dropReason === 'welcome-stale')
      ) {
        // The floor's dequeue jurisdiction (Dec 8, 2026 —
        // Erik's ruling, the drive-fixes build): when the
        // OPENING welcome — from any path: live, fitted
        // shelf, or the floor itself — is stale-dropped at
        // dequeue, the floor re-fires AT THAT EDGE with the
        // micro-hello in pass-by framing. The Dec 8 field
        // case is the shape: the fitted UC welcome waited
        // behind a 207 s corridor telling, died at 7,605 m,
        // and the live pass-by conversion behind it never
        // sounded — the drive simply never got its hello.
        // The hello is a deterministic templated line: it
        // cannot lose a generation race, and its pass-by
        // framing ("that was {name} going by") is honest at
        // any distance, the conversion machinery's own
        // exemption. Dec 13, 2026: it CAN lose a synthesis
        // outage — that day it did — so the rescue's voice
        // is chosen by lane health (serveOpeningRescue): a
        // current-area shelf re-fit or the stored greeting
        // clip when synthesis is known dead.
        // The place is NOT marked welcomed here; the hello's
        // own sounded settle spends it through the ordinary
        // path. Mid-tour welcomes are untouched — their
        // conversion / re-arm / watch outcomes below stand.
        if (item.id === this.openingWelcomeItemId && !item.microHello) {
          this.openingWelcomeItemId = null;
          const name = subject.slice('welcome:'.length);
          const displayName = item.label.startsWith('Welcome to ')
            ? item.label.slice('Welcome to '.length)
            : name;
          this.owedWelcome = null;
          this.commitStamps.delete(item.id);
          this.soundStamps.delete(item.id);
          if (this.welcomeState === 'handed') this.welcomeState = 'none';
          // The drop still files its own record (the Nov 16
          // discipline: a stale welcome is never silent in
          // the logs) — the rescue is what follows it.
          this.emit('welcome_stale_dropped', {
            subject,
            topic: item.label,
            source: item.storySource ?? 'live',
            distance_m:
              item.anchor && this.position
                ? Math.round(
                    calculateDistance(
                      this.position.lat,
                      this.position.lng,
                      item.anchor.lat,
                      item.anchor.lng,
                    ),
                  )
                : null,
          });
          // The rescue offers asynchronously (cache check /
          // shelf re-fit); welcomeOffered stands from this
          // edge so no other welcome lane races it, and the
          // reserved offer displaces an ordinary waiter that
          // seated in the meantime — the welcome keeps its
          // first-story seniority (Dec 8 sequencing guard).
          this.welcomeOffered = true;
          void this.serveOpeningRescue(displayName, subject);
          this.maybeOpenTour();
          return;
        }
        // Fit discharge (Nov 2): a live welcome turned away by
        // the play-time fit gate (judgeStory 'welcome-outrun')
        // is DISCHARGED, not re-armed — the driver has left the
        // ground it was generated for, so the pass is spent: the
        // area counts as welcomed, the owed record clears, and
        // the settle returns before the generic unsounded branch
        // can file a story_dropped or count a drop. A handed
        // OPENING welcome discharges the same way (its play-time
        // staleness is judged like any other live welcome): the
        // tour opens without its first hello rather than
        // sounding it a mile behind.
        // Staleness discharge (Nov 16, 2026): the Day-12 gate's
        // 'welcome-stale' discharges identically — with one
        // difference: it FILES. welcome_stale_dropped is
        // the field's record that the gate fired, with the
        // distance that condemned the telling; the discharge
        // itself still files no story_dropped, counts no drop,
        // and marks nothing heard.
        if (rec.dropReason === 'welcome-stale') {
          this.emit('welcome_stale_dropped', {
            subject,
            topic: item.label,
            source: item.storySource ?? 'live',
            distance_m:
              item.anchor && this.position
                ? Math.round(
                    calculateDistance(
                      this.position.lat,
                      this.position.lng,
                      item.anchor.lat,
                      item.anchor.lng,
                    ),
                  )
                : null,
          });
          // Stale no longer spends the place (Nov 28, 2026 —
          // Erik's ruling, the welcome-fix batch): the Nov 16
          // discharge below burned the neighborhood's welcome
          // for the whole drive on a judgment the Nov 27 drive
          // proved unsound (centroid geometry, instantaneous
          // speed), and a burned place got no second chance
          // that drive. A LIBRARY welcome judged stale now
          // lands in exactly one of four outcomes (three since
          // Nov 28; (b2) joined Dec 1, 2026), none of which
          // marks the place welcomed:
          //  (a) the driver has ALREADY exited at driving pace
          //      (the live lane's pass-by gate reads true):
          //      convert now — a short pass-by telling takes
          //      the stale welcome's place, mirroring the live
          //      rescue (convertStaleWelcome). Hearing the
          //      conversion spends the welcome through the
          //      ordinary sounded settle.
          //  (b) the crossing is still in progress (the area
          //      still resolves to the place, anchor not
          //      astern beyond the footprint): the welcome
          //      stays OWED on the O15 cooldown — the queue
          //      that condemned it may clear while the driver
          //      is still inside, and the re-offer is judged
          //      under the boundary law like any other.
          //  (b2) the area still resolves to the place but the
          //      anchor IS astern beyond the footprint (Dec 1,
          //      2026 — the tail-fix batch): the driver is
          //      INSIDE, deep past the centroid pin, at surface
          //      pace — the Dec 1 Downtown shape, where the
          //      pin went astern while he was still inside the
          //      neighborhood and every other arm dead-ended
          //      (arrival judged on centroid geometry, pass-by
          //      gated to an exit that hadn't happened). The
          //      welcome stays OWED on the cooldown, flagged
          //      for a LIVE refit: the re-armed serve skips the
          //      shelf telling — its centroid only gets farther
          //      as he crosses — and generates live, anchored
          //      where he is. No place a driver physically
          //      enters produces zero tellings merely because
          //      he slowed down inside it.
          //  (c) the driver is beyond the footprint with the
          //      anchor astern, but the area has not resolved
          //      onward at driving pace yet: the obligation
          //      discharges WITHOUT burning, and the
          //      stale-conversion watch arms — when the area
          //      resolves onward at driving pace, the pass-by
          //      conversion fires from the watch. A later
          //      genuine re-entry re-owes the full welcome,
          //      because the place was never marked welcomed.
          // (Only library items can carry 'welcome-stale' —
          // the live arm's verdict is 'welcome-outrun' — so
          // the branch below is the shelf's alone; any other
          // source falls through to the historical discharge.)
          if (item.storySource === 'library') {
            const name = subject.slice('welcome:'.length);
            const displayName = item.label.startsWith('Welcome to ')
              ? item.label.slice('Welcome to '.length)
              : name;
            const standing =
              this.owedWelcome?.name.toLowerCase() === name ? this.owedWelcome : null;
            const entryPos = item.entryAnchor ?? standing?.entryPos;
            if (this.passbyExitApplies(displayName)) {
              this.owedWelcome = null;
              void this.convertStaleWelcome(displayName, entryPos, item);
            } else if (this.welcomeStillCrossing(name, item.anchor)) {
              this.owedWelcome = {
                name,
                retryAt: this.clock.now() + WELCOME_COOLDOWN_MS,
                entry: standing?.entry ?? false,
                entryPos,
              };
            } else if (
              // (b2) Inside at surface pace (Dec 1, 2026): the
              // resolved area still names the place — only the
              // crossing test's astern clause failed — so the
              // driver is inside, and the live refit is the
              // honest rescue (see the outcome note above).
              !!this.area.neighborhood &&
              this.area.neighborhood.toLowerCase() === displayName.toLowerCase()
            ) {
              this.owedWelcome = {
                name,
                retryAt: this.clock.now() + WELCOME_COOLDOWN_MS,
                entry: standing?.entry ?? false,
                entryPos,
                refitLive: true,
              };
            } else {
              this.owedWelcome = null;
              this.staleConversionWatch = { name: displayName, entryPos };
            }
            this.commitStamps.delete(item.id);
            this.soundStamps.delete(item.id);
            if (this.welcomeState === 'handed') this.welcomeState = 'none';
            this.maybeOpenTour();
            // Post-settle re-evaluation (Dec 1, 2026): the
            // settle just freed the lane — if the driver
            // entered a new area during this welcome's
            // occupation, its obligation is created now. In
            // outcome (a) a conversion is in flight and the
            // re-evaluation stands down behind it; the
            // conversion's own settle re-asks.
            this.reevaluateCurrentAreaWelcome();
            return;
          }
        }
        const name = subject.slice('welcome:'.length);
        this.welcomed.add(name);
        this.owedWelcome = null;
        this.commitStamps.delete(item.id);
        this.soundStamps.delete(item.id);
        if (this.welcomeState === 'handed') this.welcomeState = 'none';
        this.maybeOpenTour();
        // Post-settle re-evaluation (Dec 1, 2026), as above.
        this.reevaluateCurrentAreaWelcome();
        return;
      }
      // The hello's second chance (Dec 13, 2026): a SYNTH
      // micro-hello that died unsounded — synthesis failed
      // without the lane being known dead ahead — takes the
      // stored greeting clip at this edge, so the floor's
      // greeting sounds regardless. Once only: the clip
      // item's own unsounded settle falls through to the
      // ordinary O15 re-arm below. The dead hello's own
      // drop record still files in the generic path.
      let helloClipRescued = false;
      if (!rec.sounded && item.microHello && item.source.kind === 'synth') {
        const name = subject.slice('welcome:'.length);
        const displayName = item.label.startsWith('Welcome to ')
          ? item.label.slice('Welcome to '.length)
          : name;
        const clip = this.microHelloClipItem(displayName, item.framing ?? 'arrival');
        if (item.id === this.openingWelcomeItemId) this.openingWelcomeItemId = clip.id;
        this.owedWelcome = null;
        this.welcomeOffered = true;
        this.offeredWelcome = { name, item: clip };
        this.emit('welcome_floor_served', {
          subject,
          angle: null,
          form: 'hello_clip',
          rescue: 'synth-failed',
          heard_crossday: false,
          freeway_pace: this.welcomeJudgeSpeedMps() >= FREEWAY_MPS,
          tale_lockout_overridden: false,
        });
        this.player.offerStory(clip, true);
        helloClipRescued = true;
      }
      // Dec 31, 2026: welcome AUDIO failure (attempts exhausted /
      // blocked / synthesis) gets ONE hello-clip floor, then the
      // place is spent — never verbatim re-queued (Dec 31 drive:
      // UC welcome failed, re-committed 6 min later, dropped).
      const audioFailed =
        !rec.sounded &&
        !helloClipRescued &&
        rec.failKind !== 'synthesis' &&
        (rec.dropReason === 'attempts-exhausted' || rec.exhausted || rec.failKind !== 'none');
      if (audioFailed) {
        const name = subject.slice('welcome:'.length);
        const fails = (this.welcomeAudioFailures.get(name) ?? 0) + 1;
        this.welcomeAudioFailures.set(name, fails);
        this.owedWelcome = null;
        if (this.welcomeState === 'handed') this.welcomeState = 'none';
        if (fails === 1 && !item.microHello) {
          const displayName = item.label.startsWith('Welcome to ')
            ? item.label.slice('Welcome to '.length)
            : name;
          const clip = this.microHelloClipItem(displayName, 'arrival');
          if (item.id === this.openingWelcomeItemId) this.openingWelcomeItemId = clip.id;
          this.welcomeOffered = true;
          this.offeredWelcome = { name, item: clip };
          this.emit('welcome_floor_served', {
            subject, angle: null, form: 'hello_clip',
            rescue: 'audio-failed', heard_crossday: false,
            freeway_pace: this.welcomeJudgeSpeedMps() >= FREEWAY_MPS,
            tale_lockout_overridden: false,
          });
          this.player.offerStory(clip, true);
        } else {
          this.welcomed.add(name); // spent: no verbatim re-queue
          this.emit('welcome_audio_failed_spent', { subject, failures: fails });
        }
        this.maybeOpenTour();
      } else if (!rec.sounded && !helloClipRescued) {
        const name = subject.slice('welcome:'.length);
        this.owedWelcome = {
          name,
          retryAt: this.clock.now() + WELCOME_COOLDOWN_MS,
          // The re-arm preserves the standing record's origin (an
          // entry-born obligation stays entry-born; the opening
          // welcome's retry stays senior to the orientation slot).
          entry:
            this.owedWelcome?.name.toLowerCase() === name ? this.owedWelcome.entry : false,
          // …and its entry fix (Nov 7): the settled item carries
          // its own; the standing record is the fallback.
          entryPos:
            item.entryAnchor ??
            (this.owedWelcome?.name.toLowerCase() === name
              ? this.owedWelcome.entryPos
              : undefined),
        };
        if (this.welcomeState === 'handed') this.welcomeState = 'none';
        this.maybeOpenTour();
      }
    }
    if (!rec.sounded) {
      this.counts.storiesDropped += 1;
      // Sound-start re-judgment conversion (Dec 7, 2026): a
      // 'late-point' drop attempts its short-cut conversion
      // from here (the welcome-stale pattern — the judge
      // names the verdict, the settle does the work). The
      // story stays OWED either way: the subject is never
      // marked heard, and the drop-spot memo below rests it
      // only HERE — a later approach from genuinely different
      // ground (≥250 m on) re-serves the place, exactly as
      // for the other judge drops. (The memo is not optional
      // for this reason: unmemoed, the same spot re-serves
      // and re-drops deterministically and spins the serve
      // cycle — the harness's LK-40 late world minted events
      // until the process died.)
      if (rec.dropReason === 'late-point') void this.convertLatePointStory(item);
      // Judge drops memoize their serve context (see the field
      // note): the same story at the same spot would re-drop
      // deterministically and spin the serve cycle.
      if (
        (rec.dropReason === 'stale-age' ||
          rec.dropReason === 'stale-behind' ||
          rec.dropReason === 'out-of-reach' ||
          rec.dropReason === 'late-point') &&
        this.position
      ) {
        this.judgeDropSpots.set(subject, { lat: this.position.lat, lng: this.position.lng });
        // Salvage (Nov 1): a judge-dropped LIVE story's text is
        // banked in the private prefetch buffer, keyed by subject
        // — the same shape the serve cycle's 'buffer' retention
        // writes. The spend already happened; on a later approach
        // serveCandidate's buffered gate re-serves the text
        // instead of regenerating it. The subject stays unheard:
        // this settle files no telling, and the drop-spot memo
        // above still rests the subject HERE, so the salvage only
        // becomes reachable once the driver has genuinely moved
        // (≥250 m) and the subject unblocks — memo and salvage
        // compose. Never the shared cache (the Miles containment
        // in backend.ts forbids the write-back) and never a
        // library/corridor item: the shelf is its own durable
        // copy, and corridor consumption is Q11's separate rule.
        if (item.storySource === 'live' && item.text && item.anchor) {
          this.buffer.set(subject, {
            subject,
            text: item.text,
            generatedAt: item.generatedAt ?? this.clock.now(),
            candidate: {
              name: item.label,
              lat: item.anchor.lat,
              lng: item.anchor.lng,
              source: 'places',
              types: [],
              rating: null,
              userRatings: null,
              address: null,
              tier1: item.tier1 ?? false,
              partnerId: null,
              score: 0,
              registry: null,
              distanceM: 0,
            },
            fetchMs: item.fetchMs ?? null,
            signatureFact: item.signatureFact ?? null,
          });
        }
      }
      // Orientation discharge salvage (Nov 2): a live AREA story
      // turned away at dequeue because its area's welcome spent
      // the orientation slot (judgeStory 'orientation-spent')
      // banks its text in the private buffer under the area
      // subject, unheard — the same salvage contract as the
      // judge-drop bank above, in the shape area items allow:
      // they carry no anchor (region-anchored), so there is no
      // drop-spot memo (the slot ledger, not geography, governs
      // re-serving) and the banked candidate stands at the
      // driver's settle-time position, the area's own ground.
      // serveAreaStory voices the banked text on a later pass
      // whose slot is open instead of regenerating. Never the
      // shared cache.
      if (
        rec.dropReason === 'orientation-spent' &&
        item.storySource === 'live' &&
        item.text &&
        this.position
      ) {
        this.buffer.set(subject, {
          subject,
          text: item.text,
          generatedAt: item.generatedAt ?? this.clock.now(),
          candidate: {
            name: item.label.startsWith('The story of ')
              ? item.label.slice('The story of '.length)
              : item.label,
            lat: this.position.lat,
            lng: this.position.lng,
            source: 'places',
            types: ['area'],
            rating: null,
            userRatings: null,
            address: null,
            tier1: false,
            partnerId: null,
            score: 0,
            registry: null,
            distanceM: 0,
          },
          fetchMs: item.fetchMs ?? null,
          signatureFact: item.signatureFact ?? null,
        });
      }
      // Playback-failure rest (Nov 1 follow-on): an attempts-
      // exhausted drop is not a freshness judgment — the audio
      // simply would not play — but an unrested subject is
      // re-served by the very next cycle and fails the same way
      // (the field drive served Alice Clark House three times in
      // ~2.5 minutes, two of them attempts-exhausted drops). It
      // rests on the same drop-spot memo, same 250 m semantics:
      // near the spot the cycle picks other candidates; beyond
      // it the subject is eligible again, so a transient failure
      // can recover after moving on. The subject stays unheard
      // and untold — this files no telling. Synthesis-exhausted
      // settles surface under the same reason at this layer and
      // rest identically.
      if (rec.dropReason === 'attempts-exhausted' && this.position) {
        this.judgeDropSpots.set(subject, { lat: this.position.lat, lng: this.position.lng });
      }
      // §8: reason verbatim from the closed vocabulary. P1 salvage:
      // attempts + queue wait ride along (A's settle depth).
      const dropCommit = this.commitStamps.get(item.id);
      this.emit('story_dropped', {
        reason: rec.dropReason ?? 'attempts-exhausted',
        subject,
        topic: item.label,
        source: item.storySource ?? 'live',
        angle: item.angleOf ?? null,
        attempts: item.attempts,
        time_in_queue_s: dropCommit
          ? Math.round(((this.clock.now() - dropCommit.at) / 1000) * 10) / 10
          : null,
        distance_m:
          item.anchor && this.position
            ? Math.round(
                calculateDistance(this.position.lat, this.position.lng, item.anchor.lat, item.anchor.lng),
              )
            : null,
      });
      this.commitStamps.delete(item.id);
      this.soundStamps.delete(item.id);
      this.notify();
      return;
    }
    this.synthFailStreak = 0;
    this.stormTrips = 0;
    if (rec.completed) {
      // Commentary gate: the lane may only speak after the first
      // LANDMARK story has completed (the welcome: and area:
      // stories are the opener sequence, not landmarks), and keeps
      // a breath after every story.
      const now = this.clock.now();
      if (!subject.startsWith('welcome:') && !subject.startsWith('area:')) {
        if (this.firstStoryCompletedAt === null) this.firstStoryCompletedAt = now;
        this.lastStoryCompletedAt = now;
      }
    }
    // Telling-moment telemetry, end edge (Dec 31, 2026).
    this.emit('story_telling', tellingPayload({
      phase: 'end', mode: 'freeform',
      subject, topic: item.label, angle: item.angleOf ?? null,
      storyId: item.id, listener: this.position,
      anchor: item.anchor ?? null,
      completed: rec.completed, soundedMs: rec.soundedMs,
    }));
    this.emit('story_playback', {
      sounded: rec.sounded,
      completed: rec.completed,
      sounded_ms: Math.round(rec.soundedMs),
      subject,
      topic: item.label,
      source: item.storySource ?? 'live',
      angle: item.angleOf ?? null,
      tale_id: item.taleId ?? null,
      framing: item.framing ?? null,
      subject_lat: item.anchor?.lat ?? null,
      subject_lng: item.anchor?.lng ?? null,
      entry_lat: item.entryAnchor?.lat ?? null,
      entry_lng: item.entryAnchor?.lng ?? null,
      distance_m:
        item.anchor && this.position
          ? Math.round(
              calculateDistance(this.position.lat, this.position.lng, item.anchor.lat, item.anchor.lng),
            )
          : null,
      // P1 salvage — A's settle/lateness family: attempt count,
      // engine, settle-time geometry (bearing offset / speed /
      // heading), the queue wait, lateness judged at sound start,
      // and the horizon the serve aimed with. (A also files an
      // end-of-tell geometry judgment; its keys have no home in the
      // shared view's payload allowlist, so it is not filed here.)
      attempts: item.attempts,
      engine: rec.sounded ? 'gemini' : 'none',
      bearing_offset_deg:
        item.anchor && this.position && this.position.headingDeg !== null
          ? Math.round(
              headingDelta(
                this.position.headingDeg,
                bearingDegrees(this.position, item.anchor),
              ),
            )
          : null,
      speed_mps: this.position ? Math.round(this.position.speedMps * 10) / 10 : null,
      heading_deg:
        this.position && this.position.headingDeg !== null
          ? Math.round(this.position.headingDeg)
          : null,
      time_in_queue_s:
        this.soundStamps.get(item.id) !== undefined
          ? Math.round((this.soundStamps.get(item.id)?.queueS ?? 0) * 10) / 10
          : null,
      told_late: this.soundStamps.get(item.id)?.toldLate ?? false,
      horizon_s: this.commitStamps.get(item.id)?.horizonS ?? null,
    });
    // Inference (Nov 13, 2026): a library story's settle is a
    // taste signal for the on-device profile — its tag topics
    // gain (completed) or lose (a real listen cut short) a
    // little confidence. Best-effort and fully fenced: the
    // observation can never disturb playback, live-generated
    // stories carry no shelf tags and teach nothing, and the
    // profile module itself no-ops while paused.
    if (rec.sounded && (item.storySource === 'library' || item.storySource === 'corridor') && item.angleOf) {
      try {
        const baseAngle = isShortCutAngle(item.angleOf)
          ? item.angleOf.slice(0, -SHORT_CUT_SUFFIX.length)
          : item.angleOf;
        const topics = tagsFor(backend.placeKeyOf(subject), baseAngle).topics;
        if (topics.length > 0) {
          observeStoryOutcome({ topics, completed: rec.completed, soundedMs: rec.soundedMs });
        }
      } catch {
        /* inference is a nicety — never a playback failure */
      }
    }
    // P1 salvage — story_timing: the story's latency truth (A's
    // per-story timing row). fetchTextS = text generation, synthS =
    // synthesis, cacheHit = audio came from the on-device cache,
    // gapS = the silence between the previous sounded story's
    // settle and this story's sound start.
    {
      const soundStamp = this.soundStamps.get(item.id);
      const fetchTextS = item.fetchMs != null ? Math.round((item.fetchMs / 1000) * 1000) / 1000 : null;
      const synthS = item.synthMs != null ? Math.round((item.synthMs / 1000) * 1000) / 1000 : null;
      const gapS =
        soundStamp && this.lastSoundedSettleAt !== null
          ? Math.round(((soundStamp.at - this.lastSoundedSettleAt) / 1000) * 1000) / 1000
          : null;
      if (fetchTextS !== null || synthS !== null || gapS !== null) {
        this.emit('story_timing', {
          fetchTextS,
          synthS,
          cacheHit: item.audioCacheHit ?? null,
          gapS,
          model: item.storySource === 'live' ? LEO_MODEL_ID : null,
          story_id: item.id,
          horizon_s: this.commitStamps.get(item.id)?.horizonS ?? null,
          center_offset_m: this.commitStamps.get(item.id)?.distanceM ?? null,
        });
      }
      this.lastSoundedSettleAt = this.clock.now();
      this.commitStamps.delete(item.id);
      this.soundStamps.delete(item.id);
    }
    {
      this.counts.storiesPlayed += 1;
      // Spliced-audio cap (Dec 30, 2026): a sounded
      // archival/ambient telling spends the tour's one
      // surprise — counted here, at the sounded settle, so
      // a displaced or dropped surprise keeps the tour's
      // one unspent.
      if (isSplicedAudioAngle(item.angleOf)) this.splicedServesThisTour += 1;
      // Leading-question ration (Dec 31, 2026): a sounded
      // quiz open spends one of the tour's two — counted
      // here, at the sounded settle, so a displaced or
      // dropped quiz open keeps the ration unspent. Every
      // sounded story also sets the adjacency memory.
      if (isLeadingQuestionAngle(item.angleOf)) this.leadingServesThisTour += 1;
      this.lastSoundedStoryWasLeading = isLeadingQuestionAngle(item.angleOf);
      // The bank seat arms (Dec 8, 2026): the day bank may
      // fire only after a story has sounded — the opening
      // welcome or the local opener — never into the first
      // silence ahead of the tour's own hello.
      this.bankSeatArmed = true;
      this.sampleLatency(this.durationSamples, rec.soundedMs / 1000);
      const told = (this.toldCount.get(subject) ?? 0) + 1;
      this.toldCount.set(subject, told);
      // P4: a delivered subject joins the heard set immediately —
      // the same set tomorrow's hydration rebuilds from the
      // backend's record (recordHeard, below) of this very telling.
      if (subject) this.heardTopics.add(subject);
      // And its verbatim text joins the text set, so the corridor
      // rotation (and any text-keyed judge) sees this tour's own
      // deliveries exactly as tomorrow's hydration will.
      if (item.text) this.heardStoryTexts.add(item.text);
      // Tale lockout (Dec 2, 2026): a sounded telling locks its
      // tale for the rest of the tour, in every lane. The label is
      // kept for the live-generation briefing (toldTalesLine).
      if (item.taleId) {
        this.toldTales.set(item.taleId, taleLabel(item.taleId) ?? item.label);
      }
      if ((item.tier1 ?? false) && told >= 2) this.retellUsed.add(subject);
      if (item.storySource === 'library' && item.angleOf) {
        const set = this.dealtAngles.get(subject) ?? new Set<string>();
        set.add(item.angleOf);
        // Short cuts (Nov 12, 2026): the two lengths are one
        // story — dealing either deals BOTH, or the angle
        // rotation would serve the other length later this
        // same tour as if it were a fresh telling.
        if (isShortCutAngle(item.angleOf)) {
          set.add(item.angleOf.slice(0, -SHORT_CUT_SUFFIX.length));
        } else {
          set.add(item.angleOf + SHORT_CUT_SUFFIX);
        }
        this.dealtAngles.set(subject, set);
      }
      if (subject.startsWith('welcome:')) {
        const name = subject.slice('welcome:'.length);
        this.welcomed.add(name);
        this.lastWelcomeSoundedAt = this.clock.now();
        this.lastWelcomeWasMicro = item.microHello === true;
        // A delivered WELCOME discharges its owed record (O15).
        // (Subjects are lowercased keys; the owed record carries
        // the display name — compare case-insensitively or the
        // record never clears and the welcome re-serves forever.)
        if (this.owedWelcome && this.owedWelcome.name.toLowerCase() === name) {
          this.owedWelcome = null;
        }
        if (this.welcomeState === 'handed') {
          this.welcomeState = 'settled';
          if (this.opening === 'covered' || this.opening === 'welcoming') {
            this.opening = 'open';
            if (this.backstopTimer !== null) this.clock.clearTimeout(this.backstopTimer);
          }
        }
        // One orientation slot (Nov 1): a sounded WELCOME spends
        // this pass's orientation for its area — the generic
        // `area:` fallback for the same area stands down in
        // serveAreaStory.
        this.orientationSpent.set(name, this.clock.now());
        // Rest-of-drive dedupe (Nov 20, 2026 — gate Item 7a):
        // the sounded welcome also closes the place's
        // orientation for the WHOLE drive, across surfaces
        // and across re-entries (see orientationServed).
        this.orientationServed.add(name);
        // Nested-area anchor (Nov 1): a sounded ENTRY welcome
        // (deferrable — the mid-tour kind) is the child whose
        // footprint later parent entries are judged against in
        // trackNeighborhood. The opening welcome never anchors,
        // by the same ruling that exempts its owed record from
        // the orientation slot's discharge.
        if (item.deferrable && item.anchor) {
          this.entryWelcomeAnchor = { name, lat: item.anchor.lat, lng: item.anchor.lng };
        }
      }
      if (subject.startsWith('area:')) {
        // One orientation slot (Nov 1): a sounded `area:` story
        // spends this pass's orientation for its area exactly as
        // a sounded welcome does — and satisfies any parent
        // welcome deferred for it (orientation happened; the
        // deferred welcome's maturity check finds nothing owed).
        const name = subject.slice('area:'.length);
        this.orientationSpent.set(name, this.clock.now());
        // Rest-of-drive dedupe (Nov 20, 2026 — gate Item 7a):
        // vice versa — a sounded area story closes the place's
        // owed welcome for the whole drive too.
        this.orientationServed.add(name);
        if (this.deferredWelcome?.name.toLowerCase() === name) {
          this.deferredWelcome = null;
        }
      }
      this.lastStoryItem = item;
      this.lastSubject = item.label;
      // Planned silence (Nov 11, 2026, R1): a sounded, completed
      // story on a corridor stretch may earn the tour one
      // composed 3 s beat before the next telling.
      this.maybeSeatPlannedSilence(rec);
      // P3 thread ledger: a sounded settle is a DELIVERED telling —
      // the only entries the thread ever gains. Welcome and area
      // subjects stay out (A's rule: the thread is place tellings;
      // intros/area live in the last-topic material, above).
      if (!subject.startsWith('welcome:') && !subject.startsWith('area:')) {
        this.thread.push({
          subject: item.label,
          angle: item.angleOf ?? null,
          signatureFact: item.signatureFact ?? null,
        });
        if (this.thread.length > 24) this.thread.splice(0, this.thread.length - 24);
      }
      this.chainCount = 0; // a real story ends a filler episode (F7)
      void this.seams.recordHeard(
        this.sessionId,
        this.userKey,
        item.label,
        item.text ?? null,
        item.anchor?.lat ?? null,
        item.anchor?.lng ?? null,
      );
      this.persistDayState(subject);
    }
    // Unsolicited proposals (v16.2 Slice 5): a committed
    // story settle that actually sounded is a story
    // boundary — the one spoken seam the proposal engine
    // judges. (A story dropped unsounded is an internal
    // queue event, not a seam the listener experienced.)
    if (this.phase === 'active' && rec.sounded) this.evaluateProposalSeam(item);
    // Post-settle re-evaluation (Dec 1, 2026): the welcome
    // paths that fall through to here — sounded settles and
    // the generic O15 re-arm — re-ask where the driver is
    // now, so an area entered during this welcome's
    // occupation gets its obligation at the settle. (The
    // stale and discharge paths return early above and call
    // it on their own branches.)
    if (subject.startsWith('welcome:')) this.reevaluateCurrentAreaWelcome();
    // Immediate post-welcome commit (Dec 31, 2026): in
    // quota-dead mode a sounded welcome is followed at once by
    // a widened library serve — no silence accumulation, no
    // filler race behind the situating beat.
    if (
      subject.startsWith('welcome:') &&
      rec.sounded &&
      this.phase === 'active' &&
      this.quotaDeadMode() &&
      !this.player.current &&
      !this.player.waitingStory
    ) {
      void this.serveWidenedLibrary('welcome-settle');
    }
    this.notify();
  }

  private persistDayState(subject: string): void {
    const today = new Date().toISOString().slice(0, 10);
    const state = backend.lsJson<{ date: string; told: string[] }>('dayState');
    const told = state && state.date === today ? state.told : [];
    if (!told.includes(subject)) told.push(subject);
    backend.lsJsonSet('dayState', { date: today, told: told.slice(-200) });
    const topics = backend.lsJson<string[]>('toldTopics') ?? [];
    if (!topics.includes(subject)) topics.push(subject);
    backend.lsJsonSet('toldTopics', topics.slice(-500));
    const recent = backend.lsJson<string[]>('recentSubjects') ?? [];
    recent.push(subject);
    backend.lsJsonSet('recentSubjects', recent.slice(-50));
  }

  // ------------------------------------------------------------ player hooks: freshness & displacement

  /**
   * The welcome judge's speed (Nov 28, 2026): a SMOOTHED read
   * of the position trail — the greater of the recent median
   * sample speed and the trail's path speed (ground covered
   * over the window's span) — never the instantaneous GPS
   * value alone. A standing start reads ≈0 for seconds after
   * the car begins to move; a merge dips the instantaneous
   * read while the car is plainly at freeway pace around it;
   * either one used to be able to zero a welcome's reach
   * window at the single instant of judgment (the Nov 27
   * University City kill: offered and judged the same second,
   * 14 s after the tap, speed ≈0). Until this tour's first
   * welcome has sounded, the floor WELCOME_JUDGE_FLOOR_MPS
   * stands under the smoothed read (the opening phase is
   * where a drive is getting underway); afterwards the
   * historical 0.5 m/s floor is the only floor. With too
   * little trail to smooth, the instantaneous read — floored
   * the same way — is the honest fallback.
   */
  private welcomeJudgeSpeedMps(): number {
    const floor = this.welcomeSoundedThisTour ? 0.5 : WELCOME_JUDGE_FLOOR_MPS;
    if (!this.position) return floor;
    const now = this.clock.now();
    const win = this.posSamples.filter(s => now - s.at <= WELCOME_JUDGE_WINDOW_MS);
    let smoothed = Math.max(this.position.speedMps, 0.5);
    if (win.length >= 2) {
      const spanS = (win[win.length - 1].at - win[0].at) / 1000;
      if (spanS >= 3) {
        let path = 0;
        for (let i = 1; i < win.length; i++) {
          path += calculateDistance(win[i - 1].lat, win[i - 1].lng, win[i].lat, win[i].lng);
        }
        const speeds = win.map(s => s.speedMps).sort((a, b) => a - b);
        const median = speeds[Math.floor(speeds.length / 2)];
        smoothed = Math.max(median, path / spanS, 0.5);
      }
    }
    return Math.max(smoothed, floor);
  }

  /**
   * Is this welcome's crossing still in progress (Nov 28,
   * 2026)? The resolved area still names the place — the
   * app's own geocoding places the driver inside it — and the
   * anchor is not astern beyond the footprint (a driver who
   * has run past the footprint with the place behind him has
   * finished the crossing, whatever the geocoder's lag).
   * judgeStory's boundary arm and onStorySettle's stale
   * outcomes both read this one test, so the serve law and
   * the discharge law can never disagree about where the
   * driver stands.
   */
  private welcomeStillCrossing(
    name: string,
    anchor?: { lat: number; lng: number } | null,
  ): boolean {
    const current = this.area.neighborhood;
    if (!current || current.toLowerCase() !== name.toLowerCase()) return false;
    if (!anchor || !this.position || this.position.headingDeg === null) return true;
    const delta = headingDelta(this.position.headingDeg, bearingDegrees(this.position, anchor));
    if (
      delta > 100 &&
      calculateDistance(this.position.lat, this.position.lng, anchor.lat, anchor.lng) >
        WELCOME_FOOTPRINT_RADIUS_M
    ) {
      return false;
    }
    return true;
  }

  private judgeStory(item: AudibleItem): { ok: true } | { ok: false; reason: string } {
    if (!this.position) return { ok: true };
    const now = this.clock.now();
    const speed = Math.max(this.position.speedMps, 0.5);
    // Corridor expiry is segment geometry, never elapsed time (Q11).
    if (item.corridorSegmentId && item.segmentExit) {
      const segment = CORRIDOR_SEGMENTS.find(s => s.id === item.corridorSegmentId);
      if (segment) {
        const overshoot = this.corridorOvershootM(segment, this.position);
        if (overshoot > 450) {
          return { ok: false, reason: speed >= FREEWAY_MPS ? 'stale_highway' : 'stale-behind' };
        }
        // Dec 31, 2026 sound-time revalidation: corridor run
        // opposing travel >100° at dequeue never sounds.
        if (this.position.headingDeg !== null && this.position.headingDeg !== undefined) {
          const delta = headingDeltaDeg(
            corridorForwardBearingDeg(segment, this.position),
            this.position.headingDeg,
          );
          if (delta > 100) return { ok: false, reason: 'stale-opposing' };
        }
        // No fit re-pricing at this edge (Dec 7, 2026): the
        // A3 admission is a SERVE-TIME decision
        // (corridorFitDecision), and the overshoot law above
        // remains the corridor's only dequeue expiry, exactly
        // as before this build. A dequeue 'corridor-fit'
        // verdict stood here briefly during the build and was
        // removed on harness evidence: it killed committed
        // full tellings the standing law sounds (the SR-1
        // chain, the TL-1 corridor tale), and its conversion
        // raced the next serve for the freed slot and lost.
        return { ok: true };
      }
    }
    const subject = item.subject ?? '';
    // Welcome reach gate — ONE geometry for every welcome,
    // judged at dequeue, piercing the reserved exemption below
    // for welcome items only. The test is this judge's own
    // reach: the item's duration at the current speed is the
    // ground a telling may span from its anchor (the same
    // expression the reach test below applies to anchored
    // stories, with the same duration floor). No parallel
    // thresholds.
    //
    // Live welcomes (Nov 2 fit gate): a LIVE welcome (a
    // zero-row area, or the cross-day alternate) was generated
    // for the ground the driver stood on when generation
    // began, and a slow pipeline plus a fast driver strands
    // it — the Bay Ho field case sounded 1,616 m past its
    // subject at 21.6 m/s. Beyond its reach it discharges
    // 'welcome-outrun' (onStorySettle: silent — the pass is
    // spent, no filing).
    //
    // Shelf welcomes (Nov 16, 2026 — Day-12 correction): the
    // reserved return below exempts welcomes on the theory
    // that a SHELF welcome is "instant and anchored", but a
    // held shelf welcome is neither: the Day-12 drive held
    // Old Town's library welcome ~4 min in the waiting slot
    // and sounded it 7,525 m past its subject (93 s in queue,
    // 35 m/s, a ~150 s telling — a ~5,250 m reach it had long
    // outrun), cutting the corridor story behind it. So the
    // same reach test pierces the exemption for non-live
    // welcomes: beyond reach it discharges 'welcome-stale'
    // (onStorySettle: the place is NOT heard — and it FILES
    // welcome_stale_dropped with the distance, the one
    // discharge that is not silent, because the Day-12 harm
    // was a stale welcome nobody could see in the logs).
    // Since Nov 28, 2026 the stale discharge no longer spends
    // the pass either — see the settle branch for the
    // conversion / re-arm / watch outcomes. A welcome is
    // judged once, by the arm its source selects; the two
    // arms share this block, so no welcome can be judged
    // twice.
    //
    // Correction (Nov 16, 2026, Erik's ruling): the Day-12 fix
    // as first built (391e470) tested shelf welcomes against a
    // flat 1,600 m — but 1,600 m is the serve cycle's
    // candidate-DISCOVERY radius, not a serve window; no such
    // constant existed, and the flat cut discharged the
    // deferral doctrine's own case (a welcome owed behind two
    // long stories at surface pace: SL-01's shape, D12-4's
    // sim). The flat gate is gone; duration × speed governs
    // both arms.
    //
    // Ceiling (Nov 20, 2026, Erik's ruling — gate Item 6b):
    // at freeway pace the reach is capped at
    // WELCOME_REACH_CEILING_M. This is NOT the flat gate
    // returning: the cap binds only where the Nov 19 harm
    // lived (freeway speed inflating the reach to 2–3 km),
    // and below FREEWAY_MPS the duration × speed reach is
    // the whole law, so D12-4's surface-pace deferral serve
    // is untouched. Both arms share the capped reach, as
    // they share everything in this block.
    //
    // Pass-by exemption (Nov 5, mechanism — not
    // recalibration): a CONVERTED welcome (framing 'passby')
    // is true at any distance — "you passed this place" does
    // not expire as the driver continues — so neither arm may
    // kill it. The conversion checkpoint acts on waiting live
    // items before dequeue; since Nov 28, 2026 a shelf
    // welcome judged stale converts through the settle path
    // instead (see onStorySettle) — the exemption's reason is
    // unchanged: a pass-by telling cannot be stale.
    //
    // Welcome-fix batch (Nov 28, 2026 — Erik's ruling after
    // the Nov 27 drive lost all four library welcomes to this
    // test): three changes, all inside this block.
    //  (1) BOUNDARY JUDGING for the library arm: the test
    //      measures BOUNDARY distance (dist to the centroid
    //      anchor minus WELCOME_FOOTPRINT_RADIUS_M, floored
    //      at 0) while the crossing is in progress — the
    //      resolved area still names the place and the anchor
    //      is not astern beyond the footprint — with NO
    //      freeway ceiling: a welcome is owed on entry, and
    //      the telling's own span from the boundary is the
    //      whole law while the driver is entering or inside.
    //      The exited arm (anchor astern beyond the
    //      footprint, or the area resolved onward) keeps the
    //      Nov 16/20 law verbatim: centroid distance against
    //      the ceiling-capped reach.
    //  (2) SMOOTHED SPEED: both arms price the reach at
    //      welcomeJudgeSpeedMps — the position trail's recent
    //      median / path speed, floored for a tour whose
    //      first welcome has not sounded — never the
    //      instantaneous GPS read, which is ≈0 at a standing
    //      start and dips in every merge.
    //  (3) The entry-anchored variant (Half-2 contract,
    //      ENTRY_WELCOME_ANGLE): judged in its own register —
    //      boundary distance to its ENTRY anchor against the
    //      uncapped reach, in any area state. Its anchor moves
    //      with the crossing's start, so the test spans the
    //      whole crossing window by construction.
    // The LIVE arm keeps its Nov 2 geometry (centroid
    // distance, ceiling-capped reach): a live welcome was
    // generated for the ground the driver stood on, not for a
    // footprint — only its speed input is smoothed now.
    if (subject.startsWith('welcome:') && item.anchor && item.framing !== 'passby') {
      const dist = calculateDistance(
        this.position.lat,
        this.position.lng,
        item.anchor.lat,
        item.anchor.lng,
      );
      const judgeSpeed = this.welcomeJudgeSpeedMps();
      const reach = Math.max(this.soundedSpanSec(item), 5) * judgeSpeed;
      const cappedReach =
        judgeSpeed >= FREEWAY_MPS ? Math.min(reach, WELCOME_REACH_CEILING_M) : reach;
      // Walking regime (Nov 24, 2026): presence, not arrival
      // time — inside the presence bound the welcome serves
      // however slow the approach, so the Nov 24 stale-drop
      // (a centroid anchor 1,504 m from a walker inside the
      // neighborhood) cannot recur on foot. Regime-only: both
      // driving arms above keep their reach exactly as ruled.
      // The library arm measures the bound from the boundary,
      // as it now measures everything.
      if (this.walkingRegime) {
        const limit = Math.max(cappedReach, WALKING_WELCOME_BOUND_M);
        const judged = item.storySource === 'live' ? dist : Math.max(0, dist - WELCOME_FOOTPRINT_RADIUS_M);
        if (judged > limit) {
          return item.storySource === 'live'
            ? { ok: false, reason: 'welcome-outrun' }
            : { ok: false, reason: 'welcome-stale' };
        }
      } else if (item.storySource === 'live') {
        if (dist > cappedReach) return { ok: false, reason: 'welcome-outrun' };
      } else {
        // Opening-welcome boundary law (Dec 13, 2026): the
        // fitted Midway greet committed 11 s after the tap
        // and stale-dropped the same second at 1,756 m from
        // its centroid pin — the exited arm's freeway
        // ceiling condemning a welcome for ground the tour
        // STARTED on, boundary distance only ~556 m. The
        // opening welcome is a crossing in progress by
        // construction, so it judges by the boundary law
        // like the entry variant; the Dec 8 shape (held
        // behind a long corridor telling, kilometres out)
        // still exceeds the boundary reach and takes the
        // rescue. Mid-tour law unchanged (shelfWelcomeStale).
        const name = subject.slice('welcome:'.length);
        const stale = shelfWelcomeStale({
          isOpeningWelcome: item.id === this.openingWelcomeItemId,
          isEntryVariant: isEntryWelcomeAngle(item.angleOf),
          crossingInProgress: this.welcomeStillCrossing(name, item.anchor),
          distM: dist,
          footprintRadiusM: WELCOME_FOOTPRINT_RADIUS_M,
          reachM: reach,
          cappedReachM: cappedReach,
        });
        if (stale) return { ok: false, reason: 'welcome-stale' };
      }
    }
    // Orientation race discharge (Nov 2): a LIVE area story
    // generated BEFORE its area's orientation slot was spent by
    // a sounded welcome still reaches this judge queued behind
    // it — the Clairemont field case (the area story was
    // enqueued 146 s before the welcome served, then played
    // anyway: the same overview twice). Serve-time checks
    // cannot see this race; at dequeue the slot ledger is the
    // truth. If the welcome spent this pass's slot, the area
    // story stands down; its text is salvaged unheard in
    // onStorySettle.
    // The orientationServed half (Nov 20, 2026 — gate Item
    // 7a) widens the ledger from this pass to the whole
    // drive: a re-entry between the story's generation and
    // its dequeue wipes orientationSpent, and without the
    // drive-scoped set the doubled orientation would sound.
    if (
      item.storySource === 'live' &&
      subject.startsWith('area:') &&
      (this.orientationSpent.has(subject.slice('area:'.length)) ||
        this.orientationServed.has(subject.slice('area:'.length)))
    ) {
      return { ok: false, reason: 'orientation-spent' };
    }
    if (item.reserved) return { ok: true };
    // Walking regime (Nov 24, 2026): an anchored story is
    // judged by DISTANCE alone. Inside the widest ring it is
    // servable, and it stays servable while the walker is in
    // its ground — no age bound, no behind-cut, no
    // duration × speed reach — so lingering, stopping and
    // doubling back never stale a story on foot. Beyond the
    // widest ring it is not the walker's ground yet; the
    // serve cycle's rings find it when he arrives.
    if (this.walkingRegime && item.anchor && !item.regionAnchored) {
      const dist = calculateDistance(
        this.position.lat,
        this.position.lng,
        item.anchor.lat,
        item.anchor.lng,
      );
      return dist <= WALKING_RING_RADII_M[WALKING_RING_RADII_M.length - 1]
        ? { ok: true }
        : { ok: false, reason: 'out-of-reach' };
    }
    const duration = Math.max(this.soundedSpanSec(item), 5);
    const ageS = (now - (item.generatedAt ?? now)) / 1000;
    // Region-anchored stories are exempt from the point-story age
    // bound as they are from the behind-cut (Q10's principle): a
    // story about the region the driver is still inside does not
    // expire by the clock. The bound itself prices the FULL
    // telling's span (Dec 7, 2026 — ageBoundSec): a short cut
    // queued behind a long blocker is not killed by a bound
    // its own full telling would have survived.
    if (!item.regionAnchored && ageS > this.ageBoundSec(item)) {
      return { ok: false, reason: 'stale-age' };
    }
    if (item.anchor && !item.regionAnchored) {
      const dist = calculateDistance(this.position.lat, this.position.lng, item.anchor.lat, item.anchor.lng);
      // Behind allowance (Q9): an anchor astern is relevant only
      // within duration × speed of road behind.
      if (this.position.headingDeg !== null) {
        const bearing = bearingDegrees(this.position, item.anchor);
        const delta = headingDelta(this.position.headingDeg, bearing);
        if (delta > 100 && dist > duration * speed) {
          return { ok: false, reason: 'stale-behind' };
        }
      }
      if (dist > duration * speed) return { ok: false, reason: 'out-of-reach' };
    }
    // Sound-start re-judgment (Dec 7, 2026 — Erik's ruling on
    // the drive diagnostics): the arms above price lateness
    // in units of the telling's own length, so a long story
    // could sound kilometres behind its subject and pass
    // every one of them (Serra: 185 s × 29.6 m/s = 5.5 km of
    // reach). This arm prices the ground instead: an anchor
    // in the rear hemisphere beyond the FIXED reach
    // (SOUND_START_LATE_REACH_M) is materially late, whatever
    // the telling's duration. The verdict is 'late-point';
    // the settle converts the serve to its short cut when
    // the cut still fits the ground, else the story drops
    // still OWED (see convertLatePointStory). Region-anchored
    // items never reach here (exempt, as in computeToldLate);
    // welcomes keep their own arms above and the reserved
    // return; pass-by tellings are true at any distance.
    if (!subject.startsWith('welcome:') && item.framing !== 'passby' && !item.lateConverted) {
      const lateness = this.soundStartLateness(item);
      if (lateness?.late) return { ok: false, reason: 'late-point' };
    }
    return { ok: true };
  }

  private corridorOvershootM(segment: CorridorSegment, pos: Position): number {
    // Projected arc length of the position along the polyline, minus
    // the segment's total length: positive only past the exit.
    const pts = segment.polyline;
    let total = 0;
    const cumulative: number[] = [0];
    for (let i = 1; i < pts.length; i++) {
      total += calculateDistance(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng);
      cumulative.push(total);
    }
    let bestDist = Infinity;
    let bestArc = 0;
    let bestLeg = -1;
    let bestT = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1];
      const b = pts[i];
      const segLen = cumulative[i] - cumulative[i - 1];
      const tRaw = segLen === 0 ? 0 : this.projectionT(pos, a, b);
      const t = Math.min(1, Math.max(0, tRaw));
      const projLat = a.lat + (b.lat - a.lat) * t;
      const projLng = a.lng + (b.lng - a.lng) * t;
      const d = calculateDistance(pos.lat, pos.lng, projLat, projLng);
      if (d < bestDist) {
        bestDist = d;
        bestArc = cumulative[i - 1] + segLen * t;
        bestLeg = i;
        bestT = tRaw;
      }
    }
    // Past the exit: the unclamped projection on the final leg
    // measures how far beyond it the listener has run. (Clamping t
    // before this check would make overshoot identically zero —
    // the exit must be crossable in the math for Q11 to exist.)
    if (bestLeg === pts.length - 1 && bestT > 1) {
      const segLen = cumulative[bestLeg] - cumulative[bestLeg - 1];
      return (bestT - 1) * segLen;
    }
    return bestArc - total;
  }

  private projectionT(pos: Position, a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
    const ax = (pos.lat - a.lat) * 111_320;
    const ay = (pos.lng - a.lng) * 96_500;
    const bx = (b.lat - a.lat) * 111_320;
    const by = (b.lng - a.lng) * 96_500;
    const denom = bx * bx + by * by;
    if (denom === 0) return 0;
    return (ax * bx + ay * by) / denom;
  }

  private mayDisplace(
    waiter: AudibleItem,
    newcomer: AudibleItem,
    kind: 'priority' | 'fresher',
  ): boolean {
    // Q6's full condition set, opening-complete included. No
    // exception is needed for the WELCOME's handover: with corridor
    // serves gated on the opening (O16), no ordinary story can be
    // waiting during 'covered', so the reserved WELCOME always
    // finds the slot empty and never needs to displace.
    if (this.opening !== 'open' && this.opening !== 'failed') return false;
    if (this.player.latch !== 'earned') return false;
    if (this.qaPhase !== 'idle') return false;
    // Committed portal-payload protection (Dec 13, 2026 —
    // the Point Loma church run): the payload waiter is the
    // story the sounding house's serve was licensed by; the
    // payload is the very next story, or the house's serve
    // was never licensed. NO newcomer displaces it — not a
    // priority-class corridor story (the Dec 13 field case:
    // I-8 West displaced Ada Hunt's Famosa payload while Ada
    // was still sounding), not a Tier-1, not a welcome, on
    // either displacement kind. Corridor priority is
    // otherwise untouched: the corridor offer lands 'buffer',
    // is retained as corridor-pending, and claims the slot at
    // the next refill once the payload has sounded — senior
    // to ordinary pendings, junior only to this one debt.
    // The payload still expires honestly: judgeStory at
    // dequeue is its expiry, exactly as for a protected
    // corridor waiter.
    if (
      this.portalPayloadWaiter &&
      waiter.id === this.portalPayloadWaiter.itemId
    ) {
      return false;
    }
    // Committed corridor protection (Nov 28, 2026 — Erik's
    // ruling, the welcome-fix batch): a corridor item that
    // has been COMMITTED to the waiting slot cannot be
    // displaced by a WELCOME newcomer, on either displacement
    // kind, at any pace. The Nov 27 field case: the SR-52
    // East corridor story was displaced-priority twice in
    // 18 s by live welcomes (Alcott Estates, then its
    // re-serve), and the third landing died 'segment-exit' —
    // the segment's telling never sounded although the driver
    // never left the segment. A committed corridor item now
    // holds its slot until it plays or genuinely expires
    // (judgeStory's overshoot law is the expiry); the welcome
    // keeps its own seniority everywhere else — it still
    // takes the slot ahead of ordinary and Tier-1 waiters,
    // and an owed welcome displaced FROM nothing simply waits
    // the one story out, owed record intact. The opening
    // welcome is untouched: corridor serves are gated on the
    // opening (O16), so it never meets a corridor waiter.
    if (
      (waiter.storySource === 'corridor' || waiter.corridorSegmentId) &&
      (newcomer.subject ?? '').startsWith('welcome:')
    ) {
      return false;
    }
    // Freeway-pace ordering (Erik's ruling, Nov 24, 2026 —
    // the freeform limb of his Nov 15 speed-regime sketch,
    // ruled at last): at freeway pace the queue order is
    // welcome → corridor → Tier-1 → everything else. The
    // consequence that lands HERE is the corridor WAITER's
    // protection: a corridor story holding the waiting slot
    // outranks every non-welcome, non-corridor newcomer, on
    // either displacement kind (the Nov 24 field case: a
    // Tier-1 offer displaced the I-15 North: Rancho
    // Peñasquitos to Rancho Bernardo corridor story 411 m
    // from its anchor, 11.8 s into its wait —
    // displaced-priority, at freeway pace, by the class the
    // corridor now outranks).
    // The reverse contest — a corridor NEWCOMER against a
    // Tier-1 waiter — does NOT land here, deliberately: it
    // already has a settled choreography from the Nov 15
    // ruling (the offer lands 'buffer', the item is retained
    // as corridor-pending, and at the next refill it claims
    // the empty slot ahead of uncommitted Tier-1 pendings —
    // FP-5's pins). A Tier-1 story already committed to the
    // slot keeps it; the corridor's rank over Tier-1
    // expresses against the pendings, which is what
    // "competitive" has meant in this lane since Nov 15.
    // Untouched, deliberately: corridor succession (a
    // corridor newcomer may still displace a corridor waiter
    // — the segment behind yields to the segment under the
    // car, and judgeStory's overshoot law kills a stale
    // waiter at dequeue either way), and EVERYTHING below
    // freeway pace — this block
    // runs only inside the regime, so the Nov 5
    // no-corridor-priority ruling survives intact at surface
    // pace, off the freeway.
    if (this.position && this.freewayPace(this.position)) {
      const waiterCorridor = waiter.storySource === 'corridor';
      const newcomerCorridor = newcomer.storySource === 'corridor';
      if (
        waiterCorridor &&
        !newcomerCorridor &&
        !newcomer.reserved &&
        !(newcomer.subject ?? '').startsWith('welcome:')
      ) {
        return false;
      }
    }
    if (waiter.reserved || waiter.tier1) return false;
    if (kind === 'priority') return true;
    // Fresher: materially closer or materially newer.
    if (!this.position || !waiter.anchor || !newcomer.anchor) {
      return (newcomer.generatedAt ?? 0) > (waiter.generatedAt ?? 0) + 30_000;
    }
    const dw = calculateDistance(this.position.lat, this.position.lng, waiter.anchor.lat, waiter.anchor.lng);
    const dn = calculateDistance(this.position.lat, this.position.lng, newcomer.anchor.lat, newcomer.anchor.lng);
    return dn + 150 < dw || (newcomer.generatedAt ?? 0) > (waiter.generatedAt ?? 0) + 30_000;
  }

  private mayDefer(waiter: AudibleItem, newcomer: AudibleItem): boolean {
    // Deferral (Nov 1): the mid-tour WELCOME yields its waiting
    // slot to a Tier-1 newcomer under Q6's own discipline —
    // opening complete, no Q&A lock (the player adds the hold
    // gate). The OPENING welcome never defers: its items are not
    // deferrable, and while the opening stands, storiesGated
    // keeps location stories from being offered at all — so the
    // opening gate's behavior is untouched by this path.
    if (this.opening !== 'open' && this.opening !== 'failed') return false;
    if (this.qaPhase !== 'idle') return false;
    if (!waiter.deferrable) return false;
    const subject = newcomer.subject ?? '';
    return !subject.startsWith('welcome:');
  }

  /**
   * The player deferred a waiting WELCOME for a Tier-1 newcomer
   * (its silent settle follows in the player's hands): the
   * welcome was never heard, so it stays OWED — re-armed for
   * immediate eligibility, no cooldown (nothing failed; it was
   * outranked). The tick re-serves it behind the landmark that
   * took its slot, if the listener is still in the area. If a
   * different area's owed record already stands, that record is
   * senior — the move answered this welcome's question, and the
   * deferred area discharges with it.
   */
  private onWelcomeDeferred(item: AudibleItem): void {
    const subject = item.subject ?? '';
    if (!subject.startsWith('welcome:')) return;
    const name = item.label.startsWith('Welcome to ')
      ? item.label.slice('Welcome to '.length)
      : subject.slice('welcome:'.length);
    this.welcomeOffered = false;
    if (this.owedWelcome && this.owedWelcome.name.toLowerCase() !== name.toLowerCase()) {
      return; // another area's record stands — this one discharges
    }
    this.owedWelcome = {
      name,
      retryAt: this.clock.now(),
      entry: this.owedWelcome?.entry ?? true,
      entryPos: item.entryAnchor ?? this.owedWelcome?.entryPos,
    };
    if (this.welcomeState === 'handed') this.welcomeState = 'none';
    this.maybeOpenTour();
  }

  /**
   * Welcome fit projection (Nov 2): the pre-generation half of
   * the live-welcome fit gate. It runs generationWouldLand's
   * exact tests — the Q10 age bound and the Q9 reach bound, on
   * the same latency samples and the same duration floor — but
   * composed for a SELF-anchored item: a welcome's anchor is the
   * driver's position at the moment generation STARTS
   * (generateWelcome anchors there), so the queue ahead of the
   * serve delays the generation, not the anchor, and cannot
   * strand the telling. What strands a live welcome before it
   * exists is its own PIPELINE: the fetch + synth the driver
   * outruns while the item is being made (the Bay Ho case:
   * ~53 s of pipeline at 21.6 m/s). The wait AFTER generation
   * (behind a playing story) is the play-time half's
   * jurisdiction (judgeStory 'welcome-outrun'), where the
   * anchor is real and the reach test measures true distance.
   * Folding the queue in here would discharge every welcome
   * owed behind two long stories at any speed — the deferral
   * design (SL-01) exists precisely so that welcome still
   * serves. No position yet → nothing to project against.
   */
  private welcomeWouldLand(): boolean {
    if (!this.position) return true;
    // Walking regime (Nov 24, 2026): the welcome is generated
    // for the area the walker is standing in — presence is
    // the whole test, and judgeStory applies it at dequeue.
    // Projecting a pipeline against walking speed would only
    // discharge owed welcomes the judge would have served.
    if (this.walkingRegime) return true;
    const pos = this.position;
    const speed = Math.max(pos.speedMps, 0.5);
    const durationEst = Math.max(
      this.durationSamples.length ? this.median(this.durationSamples) : 0,
      FIT_DURATION_FLOOR_S,
    );
    const fetchS = this.median(this.fetchSamples) / 1000;
    const synthS = this.median(this.synthSamples) / 1000;
    const pipelineS = fetchS + synthS;
    // The age bound (Q10) at the projected start, as in
    // generationWouldLand: age counts from text completion.
    if (pipelineS - fetchS > durationEst * 1.5) return false;
    const projected = this.projectAhead(pos, pipelineS);
    const dist = calculateDistance(projected.lat, projected.lng, pos.lat, pos.lng);
    if (dist > durationEst * speed) return false;
    return true;
  }

  /**
   * The span an item actually SOUNDS for (Dec 7, 2026 — the
   * tempo lever): durationSec is the file's estimated span;
   * at playback rate r the sounded span is durationSec / r.
   * Every priced consumer below reads spans through these
   * two helpers, so the division the levers audit prescribed
   * exists exactly once per shape (whole span / remainder).
   * While the tempo park stands every rate is 1 and every
   * number here is the pre-lever number.
   */
  private soundedSpanSec(item: AudibleItem): number {
    return item.durationSec / (item.playbackRate ?? 1);
  }

  /** The sounding item's remaining span, from its sound stamp. */
  private soundedRemainderSec(item: AudibleItem): number {
    const stamp = this.soundStamps.get(item.id);
    return stamp
      ? Math.max(0, this.soundedSpanSec(item) - (this.clock.now() - stamp.at) / 1000)
      : this.soundedSpanSec(item);
  }

  /**
   * The queue wait a new serve prices against (Dec 7, 2026):
   * the sounding unit's remaining span (from its sound stamp;
   * its whole duration when no stamp stands) plus the waiting
   * unit whole — the first-intro fit test's own arithmetic
   * (fitOpeningWelcomeForm), factored out for the mid-tour
   * generalisation below.
   */
  private queueWaitSec(exclude?: AudibleItem): number {
    let waitSec = 0;
    const sounding = this.player.current;
    if (sounding && sounding !== exclude) {
      waitSec += this.soundedRemainderSec(sounding);
    }
    const waiting = this.player.waitingStory;
    if (waiting && waiting !== exclude) waitSec += this.soundedSpanSec(waiting);
    return waitSec;
  }

  /**
   * The age bound a waiter is judged against (Dec 7, 2026):
   * 1.5× the FULL telling's span. The bound prices the
   * subject's GROUND WINDOW — the ground the full telling
   * may span (Q9's reach is the full telling's duration ×
   * speed) — never the served version's own length. The
   * inversion it replaces: Derby-Pendleton served as its
   * 82 s short cut, so its bound was 123 s, and it died
   * 'stale-age' at 158.8 s queued behind Serra's 185 s
   * telling; its full telling (136 s, bound 204 s) would
   * have survived the same queue. A cut is a version of the
   * same story on the same ground, and the ground does not
   * shrink because the shorter version was chosen.
   */
  private ageBoundSec(item: AudibleItem): number {
    return Math.max(item.durationSec, item.fullDurationSec ?? 0, 5) * 1.5 / (item.playbackRate ?? 1);
  }

  /**
   * Would this built item LAND within its ground (Dec 7,
   * 2026)? The first-intro fit test's own arithmetic —
   * queue + span priced against the window — generalised to
   * a point story: the ground the driver will cover before
   * the telling ENDS (the queue wait it must sit out, priced
   * by queueWaitSec, plus its own span) must not carry the
   * anchor past the fixed late reach (SOUND_START_LATE_REACH_M,
   * the sound-start re-judgment's yardstick): the window is
   * the anchor's signed distance along the heading — ahead
   * positive, behind negative — plus that reach. A telling
   * that fails this lands past its ground: it would still be
   * sounding when its subject is materially behind, the
   * drive-by failure the Dec 7 diagnostics measured. This
   * prices the VERSION choice only (fitLibraryServeToQueue);
   * it never refuses a serve — the dequeue judge, with the
   * corrected age bound (ageBoundSec), remains the only
   * killer, exactly as before this build. (An earlier form
   * of this test also refused serves on a projected start
   * geometry and a projected age; the harness's tier-1
   * staging — CS-1's Alpha behind a long welcome — proved
   * the refusal form strands committed waiters the judge
   * itself would pass, so the refusal is gone.) Walking
   * regime: presence is the law there — always lands.
   */
  private landsWithinGround(item: AudibleItem): boolean {
    if (!this.position || !item.anchor || item.regionAnchored) return true;
    if (this.walkingRegime) return true;
    if (this.position.headingDeg === null) return true;
    const pos = this.position;
    const speed = Math.max(pos.speedMps, 0.5);
    // The wait priced is the wait the item will actually
    // face: a newcomer that may displace the current waiter
    // (mayDisplace, either kind) never waits behind it, so
    // the waiter's span comes out of the price — pricing it
    // in would fail the fit before the displacement the
    // player exists to make could happen (the S-08 shape).
    // A newcomer that cannot displace prices the full queue,
    // exactly as the first-intro test does.
    const waiting = this.player.waitingStory;
    const displaceable =
      waiting !== null &&
      waiting !== item &&
      (this.mayDisplace(waiting, item, 'fresher') || this.mayDisplace(waiting, item, 'priority'));
    const waitS = this.queueWaitSec(displaceable ? waiting : item);
    const dist = calculateDistance(pos.lat, pos.lng, item.anchor.lat, item.anchor.lng);
    const delta = headingDelta(pos.headingDeg as number, bearingDegrees(pos, item.anchor));
    const alongM = dist * Math.cos((delta * Math.PI) / 180);
    return (waitS + Math.max(this.soundedSpanSec(item), 5)) * speed <= alongM + SOUND_START_LATE_REACH_M;
  }

  /**
   * Fit a built library serve to the ground it must land on
   * (Dec 7, 2026): the item as built when it lands within
   * its ground; its short-cut twin when the full telling
   * lands past its ground and the twin lands within it.
   * This is the landmark mirror of the corridor admission
   * (Erik's A3 ruling, extended to the landmark lane by his
   * Dec 7 17:06 ruling — the drive-by short-twin admission
   * the famous-food scope named): on fast ground a lone
   * landmark's full telling can land past its ground while
   * its short twin stands refused by the density rule; the
   * mirror seats the twin on the fit, and only on the fit.
   * The density rule is untouched (versionedEntry already
   * chose this serve's version by composition; the mirror
   * is the serve-time exception, never a composition rule),
   * the swap never lengthens a serve, and when neither
   * version lands within, the item serves as built — the
   * dequeue judge is the law, as it was before this build.
   * Null only when the item itself cannot be built onward
   * (kept for the caller's shape; the fitted paths return
   * the item or its twin).
   */
  /**
   * The arc's version preference (Dec 7, 2026 — the levers
   * build): a LONG telling offered behind a LONG committed
   * unit (sounding or waiting) prefers its short cut — the
   * variety the drive arc exists to buy, at the one moment
   * the choice is free. It fires only inside
   * fitLibraryServeToQueue's twin path, where both versions
   * have already passed the fit pricing: fit chooses first,
   * arc chooses among what fit allows, and the dequeue judge
   * remains the only killer either way.
   */
  private arcPrefersCut(item: AudibleItem): boolean {
    if (this.serveLengthClassOf(item) !== 'long') return false;
    for (const it of [this.player.current, this.player.waitingStory]) {
      if (it && it !== item && it.kind === 'story' && this.serveLengthClassOf(it) === 'long') {
        return true;
      }
    }
    return false;
  }

  private async fitLibraryServeToQueue(
    item: AudibleItem,
    entry: backend.LibraryIndexEntry,
    tier1: boolean,
  ): Promise<AudibleItem | null> {
    const fullLands = this.landsWithinGround(item);
    if (fullLands && !this.arcPrefersCut(item)) return item;
    if (isShortCutAngle(item.angleOf ?? '')) return item; // already the cut — nothing shorter to seat
    const twinEntry = this.libraryIndex.find(
      e => e.place_key === entry.place_key && e.angle === entry.angle + SHORT_CUT_SUFFIX,
    );
    if (!twinEntry) return item;
    if (this.dealtAngles.get(entry.place_key)?.has(twinEntry.angle)) return item;
    if (this.entryGeoFenced(twinEntry) || this.entryTaleLocked(twinEntry)) return item;
    if (this.entryHeardCrossDay(twinEntry)) return item;
    const twinItem = await this.libraryItemForEntry(twinEntry, tier1);
    if (!twinItem) return item;
    // The twin built directly carries no family stamp (no
    // version swap happened inside its own build): the full
    // telling it abbreviates is the item being fitted.
    twinItem.fullDurationSec = item.fullDurationSec ?? item.durationSec;
    if (!this.landsWithinGround(twinItem)) return item;
    if (!fullLands) return twinItem; // the standing fit swap: the full did not land, the cut does
    // The arc swap: the full landed too — the cut serves
    // because a long telling was already committed ahead of
    // it (arcPrefersCut), and variety is the preference
    // among fit-passing versions.
    this.emit('arc_cut_preferred', {
      subject: item.subject ?? null,
      from_angle: item.angleOf ?? null,
      to_angle: twinItem.angleOf ?? null,
    });
    return twinItem;
  }

  /**
   * Fit check (Nov 1): judgeStory's geometry, run BEFORE a
   * generation spend instead of only at dequeue. Project when
   * the story would start — the rest of the current story, the
   * waiting story whole (never cut), and the median fetch +
   * synth the latency model already keeps — carry the listener
   * along their heading to that moment, and ask whether the
   * anchor still passes the reach test (Q9/Q10: duration ×
   * speed; the behind-cut and out-of-reach share it) and the
   * age bound there. A candidate that fails would be minted
   * only to be dropped at dequeue; the caller prefers the next
   * candidate instead. Pure arithmetic on samples already
   * maintained — no new network calls, top candidates only.
   * judgeStory itself is untouched: this moves its math
   * upstream, nothing is loosened. `extraDelayS` is the
   * caller's own depth (prefetch banks one story deeper, S9).
   */
  private generationWouldLand(candidate: facts.Candidate, extraDelayS = 0): boolean {
    if (!this.position) return true;
    // Walking regime (Nov 24, 2026): the fit question is the
    // ring question — is the candidate on the walker's ground
    // at all? Projection and duration × speed have no meaning
    // at walking pace; judgeStory's distance judgment is the
    // serve-time half of the same test.
    if (this.walkingRegime) {
      return (
        calculateDistance(
          this.position.lat,
          this.position.lng,
          candidate.lat,
          candidate.lng,
        ) <= WALKING_RING_RADII_M[WALKING_RING_RADII_M.length - 1]
      );
    }
    const pos = this.position;
    const speed = Math.max(pos.speedMps, 0.5);
    const durationEst = Math.max(
      this.durationSamples.length ? this.median(this.durationSamples) : 0,
      FIT_DURATION_FLOOR_S,
    );
    const fetchS = this.median(this.fetchSamples) / 1000;
    const synthS = this.median(this.synthSamples) / 1000;
    let queueS = 0;
    const current = this.player.current;
    if (current && this.player.isPlaying()) {
      const stamp = this.soundStamps.get(current.id);
      const elapsedS = stamp ? (this.clock.now() - stamp.at) / 1000 : 0;
      queueS += Math.max(0, this.soundedSpanSec(current) - elapsedS);
    }
    if (this.player.waitingStory) queueS += this.soundedSpanSec(this.player.waitingStory);
    const startS = queueS + fetchS + synthS + extraDelayS;
    // The age bound (Q10) at the projected start: a story's age
    // counts from its text completion, i.e. the start delay
    // minus the fetch that produces the text.
    if (startS - fetchS > durationEst * 1.5) return false;
    const projected = this.projectAhead(pos, startS);
    const dist = calculateDistance(projected.lat, projected.lng, candidate.lat, candidate.lng);
    if (dist > durationEst * speed) return false;
    return true;
  }

  private onCommit(item: AudibleItem): void {
    void item;
    this.notify();
  }

  // ------------------------------------------------------------ audio resolution & presynth

  private async resolveUrl(item: AudibleItem): Promise<string> {
    if (item.source.kind === 'url') {
      // F4: bridges and fillers play from the pinned on-device copy.
      if (item.kind === 'bridge' || item.kind === 'filler') {
        const path = item.source.url.split('/tts-audio/')[1];
        if (path) {
          const blob = await this.seams.audioCacheGet(path);
          if (blob) return this.objectUrlFor(path, blob);
        }
      }
      return item.source.url;
    }
    const text = item.source.text;
    // The key carries persona + TTS model + voice (a model bump
    // must not silently reuse old-model audio) and a dual hash to
    // keep the collision tail negligible over a long-lived cache.
    const cacheKey = this.synthCacheKeyFor(text);
    // Concurrent resolutions of the same text share ONE synthesis:
    // a presynth that starts moments before the item's own drive
    // resolve (the common case when the slot turns over quickly)
    // must not double-spend synthesis on the same story.
    const inFlight = this.resolving.get(cacheKey);
    if (inFlight) return inFlight;
    const work = (async () => {
      const cached = await this.seams.audioCacheGet(cacheKey);
      if (cached) {
        this.writeBackLiveStory(item, text, cached);
        // P1 salvage: story_timing stamps — the audio was already
        // on-device (a presynth or an earlier tour minted it).
        item.audioCacheHit = true;
        return this.objectUrlFor(cacheKey, cached);
      }
      const synthStart = this.clock.now();
      const blob = await this.seams.synthesize(text);
      item.audioCacheHit = false;
      item.synthMs = this.clock.now() - synthStart;
      this.sampleLatency(this.synthSamples, item.synthMs);
      await this.seams.audioCachePut(cacheKey, blob);
      this.writeBackLiveStory(item, text, blob);
      return this.objectUrlFor(cacheKey, blob);
    })();
    this.resolving.set(cacheKey, work);
    try {
      return await work;
    } finally {
      this.resolving.delete(cacheKey);
    }
  }

  /**
   * The synth cache key for a text (see resolveUrl): persona +
   * TTS model + voice + a dual hash. Shared by the resolver and
   * the hook commission's pre-render lane, so a pre-rendered
   * line is exactly the entry the resolver looks up.
   */
  private synthCacheKeyFor(text: string): string {
    return `synth-${hashString(
      `${LEO_PERSONA_VERSION}|${gemini.TTS_MODEL_ID}|Puck|${text}`,
    )}-${hashString(`${text}::b`)}`;
  }

  private objectUrlFor(key: string, blob: Blob): string {
    const existing = this.objectUrls.get(key);
    if (existing) return existing;
    const url = URL.createObjectURL(blob);
    this.objectUrls.set(key, url);
    return url;
  }

  /**
   * S11: warm the single waiting location story's audio; nothing
   * else. Invoked when a story ENTERS the waiting slot (the
   * player's onWaiting hook) — that is the moment warming must
   * happen; waiting until the current story commits is too late,
   * because the slot is usually empty at that instant.
   */
  /** Hash angle preserving every generated telling as its own row. */
  private generatedAngle(base: string, text: string): string {
    return `${base}-${hashString(text).slice(0, 8)}`;
  }

  /**
   * Async write-back of every generated text (Erik, Dec 31):
   * fire-and-forget at bank time — text + coords + tags + score
   * land in Supabase immediately; audio attaches on synth
   * (writeBackLiveStory). Never blocks or fails the tour.
   */
  private writeBackGeneratedText(args: {
    placeName: string;
    angle: string;
    lat: number;
    lng: number;
    text: string;
    source: string;
  }): void {
    const placeKey = backend.normalizePlaceKey(args.placeName);
    const key = `${placeKey}|${args.angle}`;
    if (this.generatedTextWriteBackDone.has(key)) return;
    this.generatedTextWriteBackDone.add(key);
    void backend.writeGeneratedStoryText({
      placeKey,
      placeName: args.placeName,
      angle: args.angle,
      lat: args.lat,
      lng: args.lng,
      storyText: args.text,
      source: args.source,
    }).catch(() => undefined);
    this.emit('generated_text_writeback', { subject: placeKey, angle: args.angle, source: args.source });
  }

  private writeBackLiveStory(item: AudibleItem, text: string, blob: Blob): void {
    // Live-story Supabase write-back (Erik Dec 31): text+speech+coords
    // entered once speech exists; ignore-duplicates on (place,angle).
    // Tags + intrinsic compellingness score persist on the row
    // (storyMetadata, Dec 31 schema) for future users/areas.
    if (item.kind !== 'story' || !item.subject || !item.anchor) return;
    if (!['live','buffered','cache'].includes(item.storySource ?? '')) return;
    if (item.microHello) return;
    const placeName = item.subject.startsWith('welcome:')
      ? item.subject.slice('welcome:'.length)
      : item.subject.startsWith('area:')
        ? item.subject.slice('area:'.length)
        : item.subject;
    const angle = item.writebackAngle ?? this.generatedAngle('landmark_live', text);
    const key = `${placeName}|${angle}`;
    if (this.liveWriteBackDone.has(key)) return;
    this.liveWriteBackDone.add(key);
    void backend.ingestRouteGapStory({
      placeKey: backend.normalizePlaceKey(placeName),
      placeName,
      angle,
      lat: item.anchor.lat, lng: item.anchor.lng,
      storyText: text, audio: blob, source: 'live',
    }).catch(() => undefined);
  }


  /**
   * Situating opener splice (Jan 1, 2027 pilot): when a library
   * story takes the waiting slot and the listener is unoriented
   * (place unheard cross-day AND neighborhood not yet oriented
   * this tour), enqueue the place's pre-rendered neutral opener
   * on the promised FIFO — it sounds after the current item,
   * before the waiting story. Neutral relation only, no
   * direction claim. Telemetry: situating_opener.
   */
  private async maybeSituatingOpener(item: AudibleItem): Promise<void> {
    try {
      if (item.kind !== 'story' || item.storySource !== 'library' || !item.subject) return;
      if (this.openerQueuedFor.has(item.id)) return;
      if (INTRO_ANGLES.has(item.angleOf ?? '')) return;
      const wantAngle = isKidAngle(item.angleOf ?? '') ? 'situating_opener_kids' : 'situating_opener';
      const entry = this.libraryIndex.find(
        e => e.place_key === item.subject && e.angle === wantAngle,
      );
      if (!entry) return;
      const hood = (entry.tags ?? []).find(t => t.startsWith('neighborhood:'))?.slice(13) ?? '';
      const unoriented = !this.heardTopics.has(item.subject) && !this.orientedNeighborhoods.has(hood);
      if (!unoriented) return;
      this.openerQueuedFor.add(item.id);
      const row = await this.seams.fetchLibraryRow(entry.place_key, entry.angle);
      if (!row?.audio_path) return;
      // Story must still be waiting (not displaced/dropped/sounding).
      if (this.player.waitingStory !== item) return;
      if (hood) this.orientedNeighborhoods.add(hood);
      const opener = this.makeItem({
        kind: 'bridge',
        label: `Bearings — ${row.place_name}`,
        source: { kind: 'url', url: this.seams.bucketUrl(row.audio_path) },
        durationSec: estimateSpeechDurationS(row.story_text),
        onSettle: rec => {
          if (rec.sounded) {
            this.emit('situating_opener', {
              subject: entry.place_key, neighborhood: hood, angle: entry.angle,
              story_angle: item.angleOf ?? null,
            });
          }
        },
      });
      this.player.enqueuePromised(opener);
    } catch { /* tissue never breaks the tour */ }
  }

  /**
   * Neighborhood bridge seat (Jan 1, 2027 pilot): in the filler
   * lane, before generic region fillers, a bridge keyed to the
   * listener's neighborhood (nearest bridge anchor within
   * 2.5 km) may sound — max 1 per neighborhood per tour, never
   * displacing a candidate (filler lane only fires in true
   * silence). Telemetry: neighborhood_bridge. Returns true if
   * a bridge was enqueued.
   */
  private async maybeNeighborhoodBridge(): Promise<boolean> {
    try {
      if (!this.position) return false;
      const pos = this.position;
      let best: backend.LibraryIndexEntry | null = null;
      let bestD = 2500;
      for (const e of this.libraryIndex) {
        if (!e.angle.startsWith('neighborhood_bridge')) continue;
        if (this.bridgeSpentNeighborhoods.has(e.place_key)) continue;
        const d = calculateDistance(pos.lat, pos.lng, e.lat, e.lng);
        if (d < bestD) { bestD = d; best = e; }
      }
      if (!best) return false;
      const entry = best;
      const row = await this.seams.fetchLibraryRow(entry.place_key, entry.angle);
      if (!row?.audio_path) return false;
      if (!this.trueSilence()) return false;
      this.bridgeSpentNeighborhoods.add(entry.place_key);
      const bridgeItem = this.makeItem({
        kind: 'filler',
        label: `${row.place_name} — bridge`,
        source: { kind: 'url', url: this.seams.bucketUrl(row.audio_path) },
        durationSec: estimateSpeechDurationS(row.story_text),
        onSettle: rec => {
          this.counts.fillersPlayed += rec.sounded ? 1 : 0;
          if (rec.sounded) this.fillersSinceStory += 1;
          if (rec.sounded) {
            this.emit('neighborhood_bridge', {
              neighborhood: entry.place_key, angle: entry.angle, distance_m: Math.round(bestD),
            });
            this.emit('filler_played', { title: row.place_name, region: null, matched: 'neighborhood-bridge' });
          }
          this.pairOutstanding = false;
          this.silenceMs = 0;
          this.notify();
        },
      });
      this.player.enqueuePromised(bridgeItem);
      this.chainCount += 1;
      return true;
    } catch { return false; }
  }

  private presynthWaiting(waiting: AudibleItem): void {
    if (waiting.source.kind !== 'synth') return;
    if (this.seams.ttsQuotaTripped()) return;
    if (this.liveStandDown()) return;
    if (this.warming.has(waiting.id)) return;
    this.warming.add(waiting.id);
    this.resolveUrl(waiting)
      .catch(() => {
        // A failed presynth clears its dedupe mark (S11).
        this.warming.delete(waiting.id);
      })
      .finally(() => undefined);
  }

  private pickStall(): { url: string; durationSec: number } | null {
    const unused = STALL_CLIPS.filter(p => !this.stallSessionUsed.has(p.id));
    if (unused.length === 0) return null;
    const played = backend.lsJson<Record<string, number>>('stallPhrasesPlayed') ?? {};
    const now = Date.now();
    const fresh = unused.filter(p => !(played[p.id] && now - played[p.id] < 7 * 24 * 3600_000));
    const candidates = fresh.length > 0 ? fresh : unused;
    const pick = candidates[Math.floor(Math.random() * candidates.length)];
    this.stallSessionUsed.add(pick.id);
    played[pick.id] = now;
    backend.lsJsonSet('stallPhrasesPlayed', played);
    void this.seams.pinBucketAudio(pick.path);
    return { url: this.seams.bucketUrl(pick.path), durationSec: pick.durationSec };
  }

  // ------------------------------------------------------------ prefetch & latency model (S9/S10)

  private sampleLatency(samples: number[], value: number): void {
    samples.push(value);
    if (samples.length > 24) samples.shift();
  }

  private median(samples: number[]): number {
    if (samples.length === 0) return 0;
    const sorted = [...samples].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  }

  private horizonSec(): number {
    const fetchS = this.median(this.fetchSamples) / 1000;
    const synthS = this.median(this.synthSamples) / 1000;
    const durS = this.median(this.durationSamples);
    const raw = fetchS + synthS + durS;
    return Math.min(240, Math.max(20, raw || 45));
  }

  private async prefetchTick(): Promise<void> {
    if (this.phase !== 'active' || !this.position) return;
    // Walking regime (Nov 24, 2026): the projected prefetch is
    // a driving lane — it banks text for ground the driver
    // will reach in a latency horizon. A walker's discovery
    // is the serve cycle's rings, here and now; the lane
    // stands down (and keeps its reschedule) while it lasts.
    if (this.walkingRegime) {
      this.clock.setTimeout(() => void this.prefetchTick(), 25_000);
      return;
    }
    try {
      if (this.buffer.size < 4 && !this.seams.storyQuotaTripped()) {
        const pos = this.position;
        const horizon = this.horizonSec();
        // S9's buffer-depth anchor: one median story duration
        // beyond the latency horizon (default 60 s before any
        // story has sounded — an empty sample set must not
        // collapse the anchor to zero).
        const depthS = this.durationSamples.length ? this.median(this.durationSamples) : 60;
        const ahead = this.projectAhead(pos, horizon + depthS);
        const candidates = await this.seams.discoverCandidates(ahead, 1400);
        const nearby = candidates.slice(0, 4);
        for (const candidate of candidates.slice(0, 3)) {
          const key = backend.placeKeyOf(candidate.name);
          if (this.buffer.has(key) || this.subjectBlocked(key, candidate)) continue;
          // Portal-or-nothing (Nov 14, 2026): prefetch never
          // banks a house telling — banked text re-enters the
          // serve path as a standalone serve, which is exactly
          // what the ruling forbids.
          if (isHousePlaceName(candidate.name)) continue;
          if (this.libraryIndex.some(e => e.place_key === key && !isKidAngle(e.angle) && !this.entryGeoFenced(e))) continue; // banked beats generated — unless the banked row is geo-fenced here (Dec 2, 2026)
          // Fit check (Nov 1): banked text is a generation spend
          // too — do not bank a story whose projected start (one
          // story deeper than the serve path, S9's depth) already
          // fails the freshness geometry.
          if (!this.generationWouldLand(candidate, depthS)) continue;
          try {
            const pack = await this.seams.buildFactPack(
              candidate,
              this.area,
              nearby.filter(c => c.name !== candidate.name),
            );
            const fetchStart = this.clock.now();
            const text = await this.seams.generatePrefetch(this.storyPrompt(candidate, pack));
            const angle = this.generatedAngle('landmark_live', text);
            this.writeBackGeneratedText({
              placeName: candidate.name, angle,
              lat: candidate.lat, lng: candidate.lng, text, source: 'prefetch',
            });
            this.buffer.set(key, {
              subject: key,
              text,
              angle,
              generatedAt: this.clock.now(),
              candidate,
              fetchMs: this.clock.now() - fetchStart,
              signatureFact: leadFactFromText(text),
            });
          } catch {
            /* prefetch is speculative; failures are free (S10) */
          }
          if (this.buffer.size >= 4) break;
        }
      }
    } finally {
      this.clock.setTimeout(() => void this.prefetchTick(), 25_000);
    }
  }

  private projectAhead(pos: Position, seconds: number): { lat: number; lng: number } {
    if (pos.headingDeg === null || pos.speedMps < 0.5) return { lat: pos.lat, lng: pos.lng };
    const distM = pos.speedMps * seconds;
    const rad = (pos.headingDeg * Math.PI) / 180;
    return {
      lat: pos.lat + (distM * Math.cos(rad)) / 111_320,
      lng: pos.lng + (distM * Math.sin(rad)) / (111_320 * Math.cos((pos.lat * Math.PI) / 180)),
    };
  }

  // ------------------------------------------------------------ economies (§5)

  private tripStorm(): void {
    const now = this.clock.now();
    // A trip while a storm already stands is ignored: re-tripping
    // on every subsequent failure would push the window out
    // indefinitely (the rolling-silence failure). Doubling applies
    // to a genuine re-trip after expiry (E3).
    if (now < this.stormUntil) return;
    this.stormTrips += 1;
    this.lastStormTripAt = now;
    const duration = Math.min(600_000, STORM_BASE_MS * Math.pow(2, this.stormTrips - 1));
    this.stormUntil = now + duration;
    void this.lastStormTripAt;
    this.notify();
  }

  /** The synthesis stand-down: same ladder as E3, its own clock (P13 separation). */
  private tripSynthStandDown(): void {
    const now = this.clock.now();
    if (now < this.synthStandDownUntil) return;
    this.synthStandDownTrips += 1;
    const duration = Math.min(600_000, STORM_BASE_MS * Math.pow(2, this.synthStandDownTrips - 1));
    this.synthStandDownUntil = now + duration;
    this.diag('tts', 'synthesis-stand-down', `synthesis failed 3 in a row — stand-down #${this.synthStandDownTrips} for ${Math.round(duration / 1000)}s`);
    this.notify();
  }

  // ------------------------------------------------------------ the 1-second tick

  private tick(): void {
    if (this.phase !== 'active') return;
    const now = this.clock.now();
    const elapsed = now - this.lastTickAt;
    this.lastTickAt = now;
    this.fillerTick(elapsed);
    this.commentaryTick();
    // Owed-WELCOME retry after its cooldown (O15).
    if (this.owedWelcome && now >= this.owedWelcome.retryAt && !this.welcomeServing) {
      void this.serveOwedWelcome();
    }
    // Nested-area deferral maturity (Nov 1).
    this.checkDeferredWelcome();
    // Walking backstop (Nov 24, 2026): serve cycles otherwise
    // wait for 200 m of movement — minutes on foot — so while
    // the walker lingers with an idle player, keep the rings
    // verdict (and the discovery itself) fresh on the tick.
    if (
      this.walkingRegime &&
      !this.player.current &&
      !this.player.waitingStory &&
      now - this.walkingRingsEmptyAt > WALKING_RINGS_EMPTY_FRESH_MS
    ) {
      void this.runServeCycle('walking-backstop');
    }
    this.notify();
  }

  // ------------------------------------------------------------ filler lane (§7)

  private async loadFillerPool(): Promise<void> {
    const rows = await this.seams.fetchFillerRows();
    this.fillerPool = rows.map(r => ({
      placeKey: r.place_key,
      title: r.place_name,
      audioPath: r.audio_path,
      capSec: r.story_text ? fillerSoundedSec(r.story_text) : undefined,
    }));
    // Pin the whole pool + bridges into the on-device cache (F4).
    await Promise.all([
      ...this.fillerPool.map(f => this.seams.pinBucketAudio(f.audioPath)),
      ...BRIDGE_CLIPS.map(b => this.seams.pinBucketAudio(b.path)),
    ]);
    // Per-tour order within a tier is shuffled once at tour start (F5).
    this.fillerOrder = [...this.fillerPool];
    for (let i = this.fillerOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [this.fillerOrder[i], this.fillerOrder[j]] = [this.fillerOrder[j], this.fillerOrder[i]];
    }
    this.fillerReady = true;
  }

  /**
   * Hosted tier load (Nov 2): fetch the filler_hosted rows, fix a
   * shuffled serve order for the tour, and pin the working set.
   * Any failure leaves the hosted tier dark and the legacy lane
   * exactly as it was.
   */
  private async loadHostedPool(): Promise<void> {
    try {
      const rows = await this.seams.fetchHostedFillerRows();
      const order = rows.map(r => ({
        placeKey: r.place_key,
        title: r.place_name,
        audioPath: r.audio_path,
        durationSec: r.story_text ? estimateSpeechDurationS(r.story_text) : 120,
        capSec: r.story_text ? fillerSoundedSec(r.story_text) : undefined,
      }));
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      this.hostedOrder = order;
      await this.pinHostedBatch();
    } catch {
      /* hosted tier dark; the legacy lane is untouched */
    }
  }

  /**
   * Day-bank load (Dec 6, 2026): today's bank tellings —
   * the day's biggest one or two dated events, from the
   * generated DAY_BANK — fetched by identity through the
   * library-row seam (at most two reads, wherever in the
   * county they stand) and pinned like the hosted tier.
   * Any failure leaves the bank dark and the generic
   * filler lane exactly as it was; a day with no bank
   * loads nothing.
   */
  private async loadDayBankPool(): Promise<void> {
    try {
      const md = monthDayOf(this.clock.now());
      for (const entry of dayBankFor(md.month, md.day)) {
        const cut = entry.id.indexOf('|');
        if (cut < 0) continue;
        if (isKidAngle(entry.id.slice(cut + 1))) continue; // kid rows never bank-seat
        const row = await this.seams.fetchLibraryRow(entry.id.slice(0, cut), entry.id.slice(cut + 1));
        if (!row || !row.audio_path) continue;
        const f: DayBankFillerEntry = {
          placeKey: row.place_key,
          angle: row.angle,
          title: row.place_name,
          audioPath: row.audio_path,
          durationSec: row.story_text ? estimateSpeechDurationS(row.story_text) : 120,
          capSec: row.story_text ? fillerSoundedSec(row.story_text) : undefined,
          // The bank's voice (Dec 8, 2026; form ruled Dec 10,
          // 2026): the composed frame, judged at load from
          // registry data — the seat (fireFillerPair) sounds
          // it ahead of the telling and never seats a bank
          // telling anonymously.
          frameText: dayBankFrameText(entry.date, row.place_name),
          storyText: row.story_text ?? '',
          lat: row.lat,
          lng: row.lng,
        };
        this.dayBankOrder.push(f);
        await this.seams.pinBucketAudio(f.audioPath);
        if (await this.seams.audioCacheHas(f.audioPath)) this.dayBankPinned.add(f.audioPath);
      }
      // Price the bank's places against the heard ledger
      // (Dec 8, 2026 — the bank heard fix): if hydration has
      // already landed, this derives now; if it hasn't, the
      // hydration's own completion kick (in loadHeardTopics)
      // does it when it lands. Memoized per place either way.
      void this.deriveBankHeardAngles();
    } catch {
      /* day bank dark; the generic tiers are untouched */
    }
  }

  /**
   * Pin the next slice of the hosted working set: unspent,
   * not-yet-pinned segments, until HOSTED_PIN_TARGET are ready.
   * A path joins hostedPinned only when the cache confirms it —
   * a failed pin leaves the segment unready, never fired from
   * the network. Guarded so load and top-up never overlap.
   */
  private async pinHostedBatch(): Promise<void> {
    if (this.hostedPinning) return;
    this.hostedPinning = true;
    try {
      // Within-cap segments pin first (Dec 10, 2026): the
      // working set must not fill with segments the cap will
      // refuse at the seat while fittable ones sit unpinned.
      const want = this.hostedOrder
        .filter(f => !this.fillerSpent.has(f.placeKey) && !this.hostedPinned.has(f.audioPath))
        .sort((a, b) => Number((b.capSec ?? 0) <= FILLER_CAP_S) - Number((a.capSec ?? 0) <= FILLER_CAP_S));
      const batch = want.slice(0, Math.max(0, HOSTED_PIN_TARGET - this.readyHosted().length));
      await Promise.all(
        batch.map(async f => {
          await this.seams.pinBucketAudio(f.audioPath);
          if (await this.seams.audioCacheHas(f.audioPath)) this.hostedPinned.add(f.audioPath);
        }),
      );
    } catch {
      /* a failed pin simply leaves the segment unready */
    } finally {
      this.hostedPinning = false;
    }
  }

  /** Hosted segments that may fire right now: unspent AND on-device. */
  private readyHosted(): FillerEntry[] {
    return this.hostedOrder.filter(
      f => !this.fillerSpent.has(f.placeKey) && this.hostedPinned.has(f.audioPath),
    );
  }

  /** Background top-up: refill the working set as segments are spent. */
  private maybeTopUpHosted(): void {
    if (this.readyHosted().length >= HOSTED_TOPUP_BELOW) return;
    if (
      !this.hostedOrder.some(
        f => !this.fillerSpent.has(f.placeKey) && !this.hostedPinned.has(f.audioPath),
      )
    ) {
      return;
    }
    void this.pinHostedBatch();
  }

  private trueSilence(): boolean {
    if (this.phase !== 'active') return false;
    if (this.opening !== 'open' && this.opening !== 'failed') return false; // F12
    const snap = this.player.snapshot();
    if (snap.currentLabel !== null) return false;
    if (snap.promisedCount > 0) return false;
    if (this.player.waitingStory) return false;
    if (this.qaPhase !== 'idle') return false; // A7/F1
    if (this.userPausedFlag || this.interruptedFlag) return false;
    return true;
  }

  /**
   * F3's armed window is not F1's clean snapshot: in the failed
   * opening state, first-sound DEBT is still outstanding (parked in
   * the promised queue) by design. Silence for the proof path =
   * element idle, debt outstanding, latch unearned, no Q&A lock,
   * no pause/interruption.
   */
  private proofSilence(): boolean {
    if (this.phase !== 'active') return false;
    if (this.opening !== 'failed') return false;
    if (this.player.latch === 'earned') return false;
    if (this.debt.size === 0) return false;
    if (this.player.current !== null) return false;
    if (this.qaPhase !== 'idle') return false;
    if (this.userPausedFlag || this.interruptedFlag) return false;
    return true;
  }

  /**
   * Seat one freeform planned silence (Nov 11, 2026, R1-limited):
   * a 3 s composed beat after a story, corridor stretches only.
   * The guards are the design's, verbatim: never in the first
   * 60 s, never after a technical drop (the story must have
   * sounded AND completed — that seam belongs to the re-serve
   * machinery), never back-to-back (≥90 s between beats), at
   * most 3 per tour, and only at freeway speed, where a corridor
   * stretch is a real thing. The beat is a queue item: it
   * occupies the slot on the player's timer and files its own
   * planned_silence record when it sounds.
   */
  private maybeSeatPlannedSilence(rec: SettleRecord): void {
    if (!rec.sounded || !rec.completed) return;
    if (this.opening !== 'open' || this.phase !== 'active') return;
    if (this.qaPhase !== 'idle' || this.userPausedFlag) return;
    if (this.plannedSilenceCount >= 3) return;
    const now = this.clock.now();
    if (now - this.tourStartAt < 60_000) return;
    if (this.lastPlannedSilenceAt > 0 && now - this.lastPlannedSilenceAt < 90_000) return;
    if ((this.position?.speedMps ?? 0) < FREEWAY_MPS) return;
    this.plannedSilenceCount += 1;
    this.lastPlannedSilenceAt = now;
    this.plannedSilenceUntil = now + 3000 + 2000;
    const item = this.makeItem({
      kind: 'silence',
      label: 'Planned silence',
      source: { kind: 'url', url: '' },
      durationSec: 3,
      onSettle: srec => {
        if (srec.sounded) {
          this.emit('planned_silence', {
            duration_s: 3,
            seam: 'post-story',
            prev_id: null,
            next_id: null,
            mode: 'freeform',
          });
        }
      },
      story: { silenceSeam: 'post-story' },
    });
    this.player.enqueuePromised(item);
  }


  /**
   * Dec 31, 2026 quota-dead widening: nearest eligible library
   * entry, radius tiers 1.6/3.2/6.4 km, heard-cross-day relaxed
   * only at the widest tier (repeat-adjacent beats silence).
   * Returns entry + rejection census for telemetry.
   */
  private widenedLibraryCandidate(): {
    entry: backend.LibraryIndexEntry | null;
    radiusM: number;
    rejections: Record<string, number>;
  } {
    const rejections: Record<string, number> = {};
    const bump = (k: string) => { rejections[k] = (rejections[k] ?? 0) + 1; };
    if (!this.position) return { entry: null, radiusM: 0, rejections };
    const pos = this.position;
    for (const radiusM of [1600, 3200, 6400]) {
      let best: backend.LibraryIndexEntry | null = null;
      let bestScore = -Infinity;
      for (const e of this.libraryIndex) {
        const d = calculateDistance(pos.lat, pos.lng, e.lat, e.lng);
        if (d > radiusM) continue;
        if (e.angle === 'filler' || isSituatingAngle(e.angle) || INTRO_ANGLES.has(e.angle)) { bump('angle'); continue; }
        if (isKidAngle(e.angle)) { bump('kid'); continue; }
        if (isWovenTwinAngle(e.angle)) { bump('twin'); continue; }
        if (this.entryGeoFenced(e)) { bump('geofence'); continue; }
        if (this.entryTaleLocked(e)) { bump('tale_locked'); continue; }
        if (this.inflight.has(e.place_key)) { bump('inflight'); continue; }
        if (this.subjectBlocked(e.place_key, null)) { bump('subject_blocked'); continue; }
        if (this.dealtAngles.get(e.place_key)?.has(e.angle)) { bump('dealt'); continue; }
        if (radiusM < 6400 && this.heardTopics.has(e.place_key)) { bump('heard_place'); continue; }
        if (radiusM < 6400 && this.entryHeardCrossDay(e)) { bump('heard'); continue; }
        if (isSplicedAudioAngle(e.angle) && this.splicedAudioCapSpent()) { bump('spliced_cap'); continue; }
        if (this.isHouseEntry(e)) { bump('house'); continue; }
        if (this.registerServesThisTour > 0 && this.registerClassKeySet().has(e.place_key)) { bump('register_cap'); continue; }
        if (isLeadingQuestionAngle(e.angle) && !this.leadingQuestionSeatOk()) { bump('leading_cap'); continue; }
        const sc = this.compellingScoreForEntry(e, d);
        if (sc > bestScore) { best = e; bestScore = sc; }
      }
      if (best) return { entry: best, radiusM, rejections };
    }
    return { entry: null, radiusM: 6400, rejections };
  }

  /** Commit widened library story; true if offered. Logs census. */
  private async serveWidenedLibrary(reason: string): Promise<boolean> {
    if (this.widenedServeInFlight || this.phase !== 'active') return false;
    if (this.player.current || this.player.waitingStory) return false;
    if (this.storiesGated() || this.walkingRegime) return false;
    if (this.portalObligation || this.portalPayloadWaiter) return false;
    if (this.clock.now() < this.stormUntil) return false;
    const { entry, radiusM, rejections } = this.widenedLibraryCandidate();
    this.emit('quota_dead_candidates', {
      reason, radius_m: radiusM, found: entry ? 1 : 0,
      subject: entry?.place_key ?? null, angle: entry?.angle ?? null,
      ...Object.fromEntries(Object.entries(rejections).map(([k, v]) => [`rej_${k}`, v])),
    });
    if (!entry) return false;
    this.widenedServeInFlight = true;
    this.inflight.add(entry.place_key);
    try {
      const item = await this.libraryItemForEntry(entry, false);
      if (!item) { this.inflight.delete(entry.place_key); return false; }
      const landed = this.player.offerStory(item, false);
      if (landed === 'buffer') {
        item.silent = true; this.player.abandon(item);
        this.inflight.delete(entry.place_key); return false;
      }
      if (this.registerClassKeySet().has(entry.place_key)) this.registerServesThisTour += 1;
      this.emit('silence_budget_serve', { reason, subject: entry.place_key, radius_m: radiusM });
      return true;
    } catch {
      this.inflight.delete(entry.place_key); return false;
    } finally { this.widenedServeInFlight = false; }
  }

  private fillerTick(elapsedMs: number): void {
    // Dec 30, 2026: filler barred until first story sounds (180s
    // escape), and a committed/waiting story preempts filler.
    const proofPath =
      this.opening === 'failed' && this.player.latch !== 'earned' && this.debt.size > 0;
    if (
      (!proofPath && this.player.waitingStory) ||
      (this.counts.storiesPlayed === 0 &&
        this.tourStartAt > 0 &&
        this.clock.now() - this.tourStartAt < FILLER_FIRST_STORY_BAR_MS &&
        this.opening !== 'failed' &&
        this.player.latch === 'earned')
    ) {
      this.silenceMs = 0;
      return;
    }
    void this.quotaDeadMode(); // log quota-dead entry promptly
    // Dec 31, 2026 silence budget: 30s true gap -> widened
    // library commit attempt (45s hard budget); max 1 filler
    // between stories while a library candidate exists.
    if (!this.player.current && !this.player.waitingStory && this.clock.now() >= this.plannedSilenceUntil) {
      this.gapMs += elapsedMs;
      if (this.gapMs >= 30_000 && this.quotaDeadMode() && this.clock.now() - this.lastGapServeAt >= 30_000) {
        this.lastGapServeAt = this.clock.now();
        void this.serveWidenedLibrary('quota-dead-gap');
      }
    } else this.gapMs = 0;
    // Planned silence (Nov 11, 2026): inside a composed beat's
    // window the lane treats the quiet as SPOKEN FOR — it does
    // not accumulate toward a fire, so no filler pair can land
    // on top of a silence the tour chose on purpose.
    if (this.clock.now() < this.plannedSilenceUntil) {
      this.silenceMs = 0;
      return;
    }
    // Walking regime (Nov 24, 2026): a filler may sound only
    // when the widest ring is empty too — which the serve
    // cycle proves with a fresh all-rings-empty verdict.
    // Material found, no verdict yet, or a stale verdict all
    // hold the lane: a walker's silence belongs to the rings.
    if (this.walkingRegime) {
      const verdictFresh =
        this.walkingRingsEmptyAt > 0 &&
        this.clock.now() - this.walkingRingsEmptyAt <= WALKING_RINGS_EMPTY_FRESH_MS;
      if (!verdictFresh) {
        this.silenceMs = 0;
        return;
      }
    }
    if (!this.fillerReady || this.laneStoodDown || this.pairOutstanding) {
      if (!this.trueSilence() && !this.proofSilence()) this.silenceMs = 0;
      return;
    }
    if (!this.trueSilence() && !this.proofSilence()) {
      this.silenceMs = 0;
      return;
    }
    this.silenceMs += elapsedMs;
    if (this.silenceMs >= 10_000) {
      // Quota-dead race fix (Dec 31, 2026): the widened library
      // serve attempts at the SAME 10s trigger as filler,
      // before filler fires — filler only when the candidate
      // census finds nothing (logged by serveWidenedLibrary).
      // Filler last (Dec 31, 2026): in every mode the library
      // census speaks before filler. Quota-dead may widen to
      // 6.4 km; live mode preempts filler within 3.2 km.
      if (
        !this.walkingRegime &&
        (this.quotaDeadMode() || this.counts.storiesPlayed === 0) &&
        // A dated day-bank telling is itself compelling material;
        // generic widened serve never preempts its seat.
        !this.dayBankOrder.some(f => !this.dayBankSpent.has(`${f.placeKey}|${f.angle}`))
      ) {
        const census = this.widenedLibraryCandidate();
        if (census.entry && (this.quotaDeadMode() || census.radiusM <= 3200)) {
          this.silenceMs = 0;
          void this.serveWidenedLibrary('compelling-filler-trigger');
          return;
        }
        if (this.quotaDeadMode()) {
          this.silenceMs = 0;
          void this.serveWidenedLibrary('quota-dead-filler-trigger').then(() => {
            void this.fireFillerPair();
          });
          return;
        }
      }
      // Dec 31: second consecutive filler barred while widened
      // library candidate exists — serve story instead.
      if (this.fillersSinceStory >= 1 && this.widenedLibraryCandidate().entry) {
        this.silenceMs = 0;
        void this.serveWidenedLibrary('filler-ration');
        return;
      }
      void this.fireFillerPair();
    }
  }

  private async fireFillerPair(): Promise<void> {
    // Claim FIRST, synchronously: the 1 s tick re-enters this path
    // on every tick while silence accumulates, and the awaits below
    // (cache checks) must never let a second concurrent fire select
    // the same filler and enqueue a duplicate pair.
    if (this.pairOutstanding) return;
    this.pairOutstanding = true;
    this.silenceMs = 0; // the fire consumes the accumulated silence
    let enqueued = false;
    try {
      const unspent = this.fillerOrder.filter(f => !this.fillerSpent.has(f.placeKey));
      // Geo-fence (Dec 2, 2026): the filler pools are library
      // rows, home-tagged like the rest of the shelf — abroad,
      // only unclaimed rows may fire (today: none; every filler
      // on the shelf is a San Diego telling). Fencing is a
      // pick-time filter, never a spend and never a stand-down:
      // the entries stay unspent, and driving home re-arms them.
      const verdict = this.geoVerdict();
      const servableUnspent =
        verdict === 'outside'
          ? unspent.filter(f => !rowFencedByGeoFence(f.placeKey, 'filler', verdict))
          : unspent;
      // F3's one exception: after a failed opening with debt
      // outstanding, a pair may attempt while the latch is not
      // earned (unearned, or lost mid-tour with a failed opening)
      // as the unlock's proof. Otherwise the latch must be earned.
      const proofPath =
        this.opening === 'failed' && this.player.latch !== 'earned' && this.debt.size > 0;
      if (this.player.latch !== 'earned' && !proofPath) return;
      if (!proofPath && this.player.waitingStory) return; // committed story preempts filler
      if (
        !proofPath &&
        this.counts.storiesPlayed === 0 &&
        this.tourStartAt > 0 &&
        this.clock.now() - this.tourStartAt < FILLER_FIRST_STORY_BAR_MS
      )
        return;

      // Hosted tier first (Nov 2): when a hosted segment is ready
      // on-device, the lane fires ONE hosted segment — no bridge,
      // the segment carries its own lead-in — and the legacy pair
      // stands by. Location-agnostic by design: no region gating,
      // no location check. Readiness is synchronous (the pinned
      // set), so the silence snapshot the tick validated still
      // holds at enqueue. The F3 proof path is the one exception:
      // the unlock proof is a bridge+filler pair by construction,
      // so it keeps the legacy pair.
      if (!proofPath) {
        // The day-of-year bank (Dec 6, 2026) fires FIRST
        // among the filler tiers: it is today-specific,
        // where the hosted and legacy tiers are any-day
        // material. One bank telling per fire, in bank
        // rank order, only while cache-confirmed on-device
        // (the hosted discipline), unspent, unfenced, and
        // unheard cross-day — and only while no ground
        // anniversary has served
        // today: a dated telling heard at its own ground
        // IS the day's date beat, and the bank stands down
        // behind it (the precedence). An unpinned or
        // fenced bank telling simply falls through to the
        // generic tiers and stays armed for a later fire.
        const bank = this.dayBankOrder.find(
          f =>
            !this.dayBankSpent.has(`${f.placeKey}|${f.angle}`) &&
            // The heard check (Dec 8, 2026 — the bank heard
            // fix): the bank judges its tellings against the
            // cross-day ledger at angle level, exactly like
            // the story lane — a telling already heard does
            // not seat. The find simply falls to the day's
            // next bank entry, and if every entry is heard
            // the seat passes and the generic tiers serve
            // (the bank never displaces place content). The
            // refused entry stays unspent, exactly like an
            // unpinned or fenced one. This judge and the
            // framing cure below both run inside the find —
            // before any frame composes: the frame is built
            // only for the entry the find returns.
            !this.bankTellingHeardCrossDay(f) &&
            this.dayBankPinned.has(f.audioPath) &&
            !rowFencedByGeoFence(f.placeKey, f.angle, verdict) &&
            // The bank's seat discipline (Dec 8, 2026 — the
            // drive-fixes build): the seat is ARMED only after
            // the opening welcome / local opener has sounded
            // (bankSeatArmed), and the telling is always
            // DELIVERED as the date beat — the composed frame
            // sounds ahead of it (Dec 10, 2026 form), so no
            // bank serve is anonymous. The length cap (Dec
            // 10, 2026) binds here too: an entry over
            // FILLER_CAP_S yields to the day's next entry,
            // and if nothing fits the seat passes to the
            // generic tiers, the entry unspent.
            this.bankSeatArmed &&
            // Spliced-audio cap: the bank never seats the
            // tour's second surprise.
            !(isSplicedAudioAngle(f.angle) && this.splicedAudioCapSpent()) &&
            // Leading-question ration: the bank never seats
            // a third quiz open or an adjacent one.
            !(isLeadingQuestionAngle(f.angle) && !this.leadingQuestionSeatOk()) &&
            (f.capSec ?? 0) <= FILLER_CAP_S,
        );
        if (bank && !this.groundDateServedToday) {
          // The composed frame sounds FIRST (Dec 8, 2026;
          // form ruled Dec 10, 2026): a synth line from
          // registry data opening "On this day in {year} —
          // the story of {place}.", ahead of the telling, so
          // the serve is contextualized as the On This Day
          // beat before a word of the telling sounds —
          // whether or not the telling's own text carries
          // its date (buried mid-text, it identifies nothing
          // in the opening minute: the Dec 10 field case).
          // The frame's settle is its own record only; the
          // pair's bookkeeping (spend, re-arm) stays on the
          // telling's settle.
          {
            const frameItem = this.makeItem({
              kind: 'filler',
              label: `${bank.title} — on this day`,
              source: { kind: 'synth', text: bank.frameText },
              durationSec: estimateSpeechDurationS(bank.frameText),
              onSettle: rec => {
                if (rec.sounded) {
                  this.emit('filler_played', {
                    title: bank.title,
                    region: null,
                    matched: 'day-bank-frame',
                    subject: bank.placeKey,
                    angle: bank.angle,
                  });
                }
              },
            });
            this.player.enqueuePromised(frameItem);
          }
          const bankItem = this.makeItem({
            kind: 'filler',
            label: bank.title,
            source: { kind: 'url', url: this.seams.bucketUrl(bank.audioPath) },
            durationSec: bank.durationSec ?? 120,
            onSettle: rec => {
              if (rec.sounded) this.dayBankSpent.add(`${bank.placeKey}|${bank.angle}`);
              // Spliced-audio cap: a sounded bank surprise
              // spends the tour's one, like any story's.
              if (rec.sounded && isSplicedAudioAngle(bank.angle)) {
                this.splicedServesThisTour += 1;
              }
              // Leading-question ration: a sounded bank
              // quiz open spends one of the tour's two, like
              // any story's, and sets the adjacency memory
              // (a bank telling is a telling).
              if (rec.sounded) {
                if (isLeadingQuestionAngle(bank.angle)) {
                  this.leadingServesThisTour += 1;
                }
                this.lastSoundedStoryWasLeading =
                  isLeadingQuestionAngle(bank.angle);
              }
              this.counts.fillersPlayed += rec.sounded ? 1 : 0; if (rec.sounded) this.fillersSinceStory += 1;
              if (rec.sounded) {
                // The heard write (Dec 8, 2026 — the bank
                // heard fix): a sounded bank telling files
                // into the cross-day ledger in exactly the
                // form an ordinary story's hearing takes —
                // the display label as topic, the verbatim
                // text, the row's own ground — so the next
                // hydration prices it under the standing
                // rules (angle-level block, 45-day decay,
                // same-day exclusion) like any other hearing.
                // The sounded bar is the one this spend and
                // onStorySettle already use: any sounded
                // span counts. The text also joins this
                // tour's text set, as a story settle's does.
                // The PLACE does not join heardTopics
                // mid-tour: the angle-level ruling forbids
                // the place-level overblock, and the
                // same-tour story-after-bank guard already
                // stands on dayBankSpent (eligibleLibraryEntry).
                if (bank.storyText) this.heardStoryTexts.add(bank.storyText);
                void this.seams.recordHeard(
                  this.sessionId,
                  this.userKey,
                  bank.title,
                  bank.storyText || null,
                  bank.lat,
                  bank.lng,
                );
                this.emit('filler_played', {
                  title: bank.title,
                  region: null,
                  matched: 'day-bank',
                  subject: bank.placeKey,
                  angle: bank.angle,
                });
              }
              this.pairOutstanding = false;
              this.silenceMs = 0; // F9: every fire re-arms the clock
              this.notify();
            },
          });
          this.player.enqueuePromised(bankItem);
          enqueued = true;
          this.chainCount += 1; // F7: a real story still ends the episode
          return;
        }
        const hosted = this.readyHosted().find(
          f =>
            !rowFencedByGeoFence(f.placeKey, 'filler_hosted', verdict) &&
            // The length cap (Dec 10, 2026) binds every
            // filler tier alike.
            (f.capSec ?? 0) <= FILLER_CAP_S,
        );
        if (hosted) {
          const hostedItem = this.makeItem({
            kind: 'filler',
            label: hosted.title,
            source: { kind: 'url', url: this.seams.bucketUrl(hosted.audioPath) },
            durationSec: hosted.durationSec ?? 120,
            onSettle: rec => {
              if (rec.sounded) this.fillerSpent.add(hosted.placeKey);
              this.counts.fillersPlayed += rec.sounded ? 1 : 0; if (rec.sounded) this.fillersSinceStory += 1;
              if (rec.sounded) {
                this.emit('filler_played', { title: hosted.title, region: null, matched: 'hosted' });
              }
              this.pairOutstanding = false;
              this.silenceMs = 0; // F9: every fire re-arms the clock
              this.maybeTopUpHosted();
              this.notify();
            },
          });
          this.player.enqueuePromised(hostedItem);
          enqueued = true;
          this.chainCount += 1; // F7: a real story still ends the episode
          return;
        }
        this.maybeTopUpHosted();
      }

      // Neighborhood bridge seat (Jan 1, 2027 pilot): local
      // context beats generic region filler in a true gap.
      if (!proofPath && (await this.maybeNeighborhoodBridge())) {
        enqueued = true;
        return;
      }

      if (servableUnspent.length === 0) {
        // Legacy pool spent — or, abroad, wholly geo-fenced. The
        // lane stands down (F10) only on genuine exhaustion: when
        // the hosted tier is spent too; hosted segments still
        // pinning keep the lane armed for a later fire. A fenced
        // pool is NOT exhaustion — the verdict lifts when the
        // driver comes home, so the lane must stay armed.
        if (
          verdict !== 'outside' &&
          this.hostedOrder.every(f => this.fillerSpent.has(f.placeKey))
        ) {
          this.laneStoodDown = true;
        }
        return;
      }

      const region: FillerRegion | null = this.position
        ? resolveFillerRegion(this.position.lat, this.position.lng)
        : null;
      // The length cap (Dec 10, 2026): over-cap legacy
      // segments do not seat; if nothing fits, the seat
      // passes and the lane stays armed (not exhaustion —
      // the entries remain unspent).
      const fittable = servableUnspent.filter(f => (f.capSec ?? 0) <= FILLER_CAP_S);
      if (fittable.length === 0) return;
      const ordered = orderFillersForRegion(fittable, region, f =>
        fillerTagsForTitle(f.title),
      );
      const filler = ordered[0];
      const matched = fillerMatchFor(fillerTagsForTitle(filler.title), region);

      const kind = this.chainCount === 0 ? 'first' : 'next';
      let bridges = BRIDGE_CLIPS.filter(b => b.kind === kind);
      if (bridges.length > 1 && this.lastBridgeSlug) {
        const alternatives = bridges.filter(b => b.slug !== this.lastBridgeSlug);
        if (alternatives.length > 0) bridges = alternatives;
      }
      const bridge = bridges[Math.floor(Math.random() * bridges.length)];

      // F4: the pair fires only whole, only from pinned cache.
      const [bridgePinned, fillerPinned] = await Promise.all([
        this.seams.audioCacheHas(bridge.path),
        this.seams.audioCacheHas(filler.audioPath),
      ]);
      if (!bridgePinned || !fillerPinned) return; // clock stays armed; re-check next tick

      // Re-validate the firing snapshot after the awaits: a pair
      // validated during silence must not be enqueued into a tour
      // state that no longer holds (a story committed, a question
      // submitted, the tour ended).
      if (this.phase !== 'active') return;
      if (proofPath ? !this.proofSilence() : !this.trueSilence()) return;

      this.lastBridgeSlug = bridge.slug;

    let bridgeItem: AudibleItem;
    let fillerItem: AudibleItem;
    const settlePair = () => {
      this.pairOutstanding = false;
      this.silenceMs = 0; // F9: every pair re-arms the clock
    };
    bridgeItem = this.makeItem({
      kind: 'bridge',
      label: `Bridge — ${bridge.slug}`,
      source: { kind: 'url', url: this.seams.bucketUrl(bridge.path) },
      durationSec: 6,
      onSettle: rec => {
        if (rec.sounded) this.fillerSpent.add(filler.placeKey); // F8: any part sounded → spent
      },
    });
    fillerItem = this.makeItem({
      kind: 'filler',
      label: filler.title,
      source: { kind: 'url', url: this.seams.bucketUrl(filler.audioPath) },
      durationSec: 30,
      onSettle: rec => {
        if (rec.sounded) this.fillerSpent.add(filler.placeKey);
        this.counts.fillersPlayed += rec.sounded ? 1 : 0; if (rec.sounded) this.fillersSinceStory += 1;
        // filler_played is a play event (§8): it files only when
        // the filler actually sounded, never on a refused attempt.
        if (rec.sounded) this.emit('filler_played', { title: filler.title, region, matched });
        settlePair();
        this.notify();
      },
    });
    if (proofPath) {
      this.player.proofPair(bridgeItem, fillerItem);
    } else {
      this.player.enqueuePromised(bridgeItem);
      this.player.enqueuePromised(fillerItem);
    }
    // The pair is in the player's hands: the episode advances
    // (F7), and the claim now belongs to the pair's settle.
    enqueued = true;
    this.chainCount += 1;
    } finally {
      if (!enqueued) this.pairOutstanding = false;
    }
  }

  /** Cut a playing commentary clip / withdraw a queued one. The
   *  lane always yields — to stories, and to questions. */
  private yieldCommentary(): void {
    if (!this.commentaryItem || this.commentaryItem.settled) return;
    if (this.player.current === this.commentaryItem) {
      this.player.preemptCommentary();
    } else if (this.player.promised.includes(this.commentaryItem)) {
      this.commentaryItem.silent = true;
      this.player.abandon(this.commentaryItem);
    }
  }

  // -------------------------------------------------- commentary lane

  /**
   * Load the commentary bank: check the bucket kill-switch
   * (the PRESENCE of miles/commentary/disabled.json stands the
   * lane down with NO republish; any fetch failure leaves the lane
   * at its code-flag default), then pin every clip on-device like
   * the filler pool. Any failure leaves the lane dark and the tour
   * untouched.
   */
  private async loadCommentary(): Promise<void> {
    if (!COMMENTARY_ENABLED) return;
    // The kill-switch check resolves independently of the pins: the
    // tick consults the stood-down flag on every pass, and the
    // lane's first possible fire needs a completed story plus a
    // gap, so a slow config answer still lands in time — while a
    // slow network can never leave the lane dark for a whole tour
    // when the code flag says enabled.
    void this.checkCommentaryKillSwitch();
    try {
      await Promise.all(COMMENTARY_CLIPS.map(c => this.seams.pinBucketAudio(c.path)));
      this.commentaryReady = true;
    } catch {
      /* pins failed — lane stays dark this tour */
    }
  }

  private async checkCommentaryKillSwitch(): Promise<void> {
    try {
      // Kill-switch v2 (Oct 29): the bucket's RLS lets the app create
      // objects but not update them, so the flip is the PRESENCE of
      // disabled.json (one POST kills the lane at the next tour
      // start; reviving is a console/code action). config.json's
      // enabled:false is honored too, for whoever can write it.
      const dis = await fetch(this.seams.bucketUrl('miles/commentary/disabled.json'), {
        cache: 'no-store',
      });
      if (dis.ok) {
        this.commentaryStoodDown = true;
        return;
      }
      const res = await fetch(this.seams.bucketUrl('miles/commentary/config.json'), {
        cache: 'no-store',
      });
      if (res.ok) {
        const cfg = (await res.json()) as { enabled?: boolean };
        if (cfg && cfg.enabled === false) this.commentaryStoodDown = true;
      }
    } catch {
      /* kill-switch unreachable — code flag governs */
    }
  }

  /**
   * The commentary decision, on the 1 s tick. Conservative by
   * design: the lane speaks only into a genuinely empty player,
   * only after the first story has completed, at most once per
   * COMMENTARY_MIN_GAP_MS, and never across Q&A or a pause. A story
   * committing at any moment cuts or withdraws the clip
   * (onStoryCommitted), so commentary can never delay a story.
   */
  private commentaryTick(): void {
    if (!COMMENTARY_ENABLED || !this.commentaryReady || this.commentaryStoodDown) return;
    if (this.phase !== 'active') return;
    if (this.opening !== 'open' && this.opening !== 'failed') return;
    if (this.firstStoryCompletedAt === null) return;
    const now = this.clock.now();
    if (now - this.lastCommentaryAt < COMMENTARY_MIN_GAP_MS) return;
    if (now - this.lastStoryCompletedAt < 3_000) return;
    if (this.commentaryItem && !this.commentaryItem.settled) return;
    if (this.qaPhase !== 'idle' || this.userPausedFlag || this.interruptedFlag) return;
    if (this.player.latch !== 'earned') return;
    const snap = this.player.snapshot();
    if (snap.currentLabel !== null || snap.promisedCount > 0 || this.player.waitingStory) return;
    void this.fireCommentary();
  }

  private async fireCommentary(): Promise<void> {
    if (this.commentaryItem && !this.commentaryItem.settled) return;
    const region: FillerRegion | null = this.position
      ? resolveFillerRegion(this.position.lat, this.position.lng)
      : null;
    const hour = new Date(this.clock.now()).getHours();
    const tod: CommentaryTod =
      hour >= 5 && hour < 11 ? 'morning' : hour >= 11 && hour < 17 ? 'afternoon' : hour >= 17 && hour < 21 ? 'evening' : 'night';
    // Geo-fence (Dec 2, 2026): San Diego-flavored clips (flagged,
    // or carrying a county-region tag) never sound abroad; the
    // neutral lines remain the bank's voice in any city.
    const fenced = this.geoFenced();
    const unspent = COMMENTARY_CLIPS.filter(
      c => !this.commentarySpent.has(c.id) && !(fenced && isSdFlavoredClip(c)),
    );
    if (unspent.length === 0) return;
    // Prefer clips matching this region / this hour; general clips
    // are the standing fallback; mismatched tagged clips sit last.
    const score = (c: (typeof COMMENTARY_CLIPS)[number]): number =>
      (c.region ? (region && c.region === region ? 2 : 0) : 1) +
      (c.tod ? (c.tod === tod ? 2 : 0) : 1);
    const best = Math.max(...unspent.map(score));
    const pool = unspent.filter(c => score(c) === best);
    const clip = pool[Math.floor(Math.random() * pool.length)];
    const pinned = await this.seams.audioCacheHas(clip.path);
    if (!pinned) return;
    // Re-validate after the await (the filler lane's discipline):
    // the gap the decision saw must still be there.
    if (this.phase !== 'active') return;
    if (this.player.waitingStory || this.player.current) return;
    if (this.commentaryItem && !this.commentaryItem.settled) return;
    this.lastCommentaryAt = this.clock.now();
    const item = this.makeItem({
      kind: 'commentary',
      label: `Miles — commentary ${clip.id}`,
      source: { kind: 'url', url: this.seams.bucketUrl(clip.path) },
      durationSec: clip.durationSec,
      onSettle: rec => {
        if (this.commentaryItem === item) this.commentaryItem = null;
        if (rec.sounded) {
          this.commentarySpent.add(clip.id);
          if (rec.completed) {
            this.emit('commentary_played', {
              clip_id: clip.id,
              kind: 'commentary',
              region,
              tod,
              sounded_ms: Math.round(rec.soundedMs),
            });
          } else if (rec.skipped) {
            this.emit('commentary_cut', {
              clip_id: clip.id,
              kind: 'commentary',
              sounded_ms: Math.round(rec.soundedMs),
            });
          }
        }
        this.notify();
      },
    });
    this.commentaryItem = item;
    this.player.enqueuePromised(item);
  }

  // ------------------------------------------------------------ Q&A (§6) — text input only

  /**
   * Q&A welcome discharge (Nov 1 follow-on): a question ABOUT a
   * neighborhood is its own orientation — the listener is asking
   * about the place, so the place's owed welcome must not fire
   * in the resume slot behind the answer and tell the same
   * subject twice back-to-back (the field shape: a Liberty
   * Station question, the answer, then the owed Liberty Station
   * welcome one second later). Matching is plain string work in
   * the name-normalization family the place keys use — no model
   * call: the area's normalized name appearing in the normalized
   * question is a confident match. Candidates are the current
   * area, any area with an owed or deferred welcome right now,
   * and areas welcomed/entered this tour. A question naming no
   * area (a landmark question included) changes nothing.
   */
  private questionAreaMatch(question: string): { key: string; name: string } | null {
    const q = backend.normalizePlaceKey(question);
    if (!q) return null;
    const names: { key: string; name: string }[] = [];
    const push = (name: string | null | undefined) => {
      if (!name) return;
      const key = name.toLowerCase();
      if (!names.some(n => n.key === key)) names.push({ key, name });
    };
    push(this.area.neighborhood);
    push(this.owedWelcome?.name);
    push(this.deferredWelcome?.name);
    push(this.entryWelcomeAnchor?.name);
    for (const key of this.welcomed) push(key);
    for (const n of names) {
      const needle = backend.normalizePlaceKey(n.name);
      if (needle && q.includes(needle)) return n;
    }
    return null;
  }

  /**
   * Discharge one area's welcome for this pass (see
   * questionAreaMatch): the owed/deferred records clear, the
   * area's orientation slot is spent (so the generic `area:`
   * story cannot stack a second orientation behind the answer
   * either), a still-pending opening welcome for the area is
   * discarded before its handover, and a WAITING welcome item
   * withdraws silently — never heard, no drop filed. A welcome
   * that is PLAYING is never cut; it completes, and the spent
   * slot is what keeps it the pass's only orientation voice.
   * Tour-local throughout: nothing here writes the cross-day
   * heard ledger — the intro was never told, so a future day's
   * first entry still earns its greeting-variant welcome.
   */
  private dischargeWelcomeForQuestion(match: { key: string; name: string }): void {
    const { key } = match;
    const subject = `welcome:${key}`;
    this.orientationSpent.set(key, this.clock.now());
    if (this.owedWelcome?.name.toLowerCase() === key) this.owedWelcome = null;
    if (this.deferredWelcome?.name.toLowerCase() === key) this.deferredWelcome = null;
    if (this.pendingWelcome?.subject === subject) {
      this.pendingWelcome = null;
      if (this.welcomeState === 'ready') this.welcomeState = 'none';
    }
    if (this.player.withdrawWaiting(subject)) {
      this.welcomeOffered = false;
      if (this.welcomeState === 'handed') this.welcomeState = 'none';
    }
    this.maybeOpenTour();
  }

  /**
   * Submit a typed question. Returns false when the lock is
   * held (A2) — and the lock is the SHARED one-interruption
   * slot (v16.2 audit fix, Nov 17, 2026): a suggestion answer
   * sounding, or a suggestion/proposal pick still pending
   * its verdict, holds the channel exactly as a Q&A cycle
   * holds it against an ask (the ask side has checked
   * qaPhase since Slice 4; this is the mirrored condition).
   * The refusal is not a dropped question: the view's
   * qaLocked carries the same condition, so the form is
   * locked while the channel is owned and the listener asks
   * when it frees — and the answer, once accepted, rides the
   * promised FIFO as it always has.
   */
  submitQuestion(raw: string): boolean {
    const question = raw.trim();
    if (!question || this.phase !== 'active' || this.qaPhase !== 'idle') return false;
    if (this.suggestionPhase !== 'idle' || this.pendingSuggestion !== null) return false;
    // Commentary yields to Q&A too: a clip alive at submit dies now,
    // so the answer pipeline owns the player outright (A2/A4).
    this.yieldCommentary();
    this.qaPhase = 'generating';
    // P1 salvage: the question is on the record (A's question_asked;
    // the text rides the sealed row only — the grading view's
    // allowlist excludes it by design).
    this.emit('question_asked', { question: question.slice(0, 500), model: LEO_QA_MODEL_ID });
    // Q&A welcome discharge (Nov 1 follow-on): a question naming
    // an area discharges that area's welcome for this pass,
    // synchronously at submission — before the answer exists, so
    // the welcome cannot be the story that resumes behind it.
    const areaMatch = this.questionAreaMatch(question);
    if (areaMatch) this.dischargeWelcomeForQuestion(areaMatch);
    // A4: the failsafe runs from submission, before generation.
    this.qaFailsafe = this.clock.setTimeout(() => this.qaGenerationFailed(), QA_FAILSAFE_MS);
    void this.runAnswerGeneration(question);
    this.notify();
    return true;
  }

  private async runAnswerGeneration(question: string): Promise<void> {
    let text: string;
    try {
      const areaLine = this.area.neighborhood
        ? `The listener is in ${this.area.neighborhood}${this.area.city ? `, ${this.area.city}` : ''}.`
        : 'The listener is on the road in San Diego County.';
      const lastLine = this.lastSubject ? ` The most recent story was about ${this.lastSubject}.` : '';
      text = await this.seams.generateAnswer(
        `QUESTION FROM THE LISTENER: ${question}\n\n${areaLine}${lastLine}`,
      );
    } catch {
      this.qaGenerationFailed();
      return;
    }
    if (this.qaPhase !== 'generating') return; // failsafe or teardown got here first
    if (this.qaFailsafe !== null) this.clock.clearTimeout(this.qaFailsafe);
    this.qaFailsafe = null;
    const item = this.makeItem({
      kind: 'answer',
      label: `Answer — ${question.slice(0, 60)}`,
      source: { kind: 'synth', text },
      durationSec: estimateSpeechDurationS(text),
      onSettle: rec => {
        // P1 salvage: the answer's settle truth files even at
        // teardown (A's Area B lesson: an answer dropped by a queue
        // clear used to vanish without a trace), and an incomplete
        // answer is a pipeline_diag.
        this.emit('question_playback', {
          completed: rec.completed,
          voice: rec.sounded ? 'gemini' : 'none',
          sounded_ms: Math.round(rec.soundedMs),
          attempts: item.attempts,
        });
        if (!rec.completed) {
          this.diag(
            'playback',
            'answer-settle',
            `answer did not fully deliver (sounded=${rec.sounded}, attempts=${item.attempts})`,
          );
        }
        // Tour end already released the lock (A6 'tour-ended'):
        // a teardown settle must not re-arm the cycle or file a
        // second release when the grace timer later fires.
        if (this.phase !== 'active') return;
        if (rec.sounded) this.counts.questionsAnswered += 1;
        this.qaPhase = 'awaiting-resume';
        // A5(b): the 45-second resume grace.
        this.qaGrace = this.clock.setTimeout(
          () => this.releaseQaLock('resume-grace'),
          QA_GRACE_MS,
        );
        this.notify();
      },
      story: { text },
    });
    this.qaPhase = 'answering';
    this.player.enqueuePromised(item);
    this.notify();
  }

  private qaGenerationFailed(): void {
    if (this.qaPhase !== 'generating') return;
    if (this.qaFailsafe !== null) this.clock.clearTimeout(this.qaFailsafe);
    this.qaFailsafe = null;
    // The cycle's answer settles failed without an item; the lock
    // proceeds to the release path (A4 → A5 grace).
    this.qaPhase = 'awaiting-resume';
    this.qaGrace = this.clock.setTimeout(() => this.releaseQaLock('resume-grace'), QA_GRACE_MS);
    this.notify();
  }

  private releaseQaLock(reason: 'story-resumed' | 'resume-grace' | 'tour-ended'): void {
    if (this.qaPhase === 'idle') return;
    if (this.qaFailsafe !== null) this.clock.clearTimeout(this.qaFailsafe);
    if (this.qaGrace !== null) this.clock.clearTimeout(this.qaGrace);
    this.qaFailsafe = null;
    this.qaGrace = null;
    this.qaPhase = 'idle';
    this.emit('question_lock_released', { reason });
    this.notify();
  }

  // ------------------------------------------------------------ solicited suggestions (v16.2 Slice 4)

  /**
   * The suggestion gate, engine side: the DECLARED mode — and
   * only the declared mode — opens the channel. No dep (the
   * flag-off landing) or a Driving declaration closes it, and
   * nothing about speed or movement is consulted. Outermost
   * fence: the PARK (routeMode.ts, Erik's ruling, Dec 2,
   * 2026) — while it stands, this gate is closed in every
   * mode, which closes both invocation paths that read it:
   * the solicited ask below and the unsolicited proposal seam
   * engine (evaluateProposalSeam keys off this same
   * availability, so no proposal arms or speaks either).
   */
  suggestionAvailable(): boolean {
    return !suggestionsParked() && this.declaredModeFn?.() != null; // fence lifted Dec 27, 2026 (Erik): Driving allowed, caps unchanged
  }

  /**
   * Ask Miles for a stop (Passenger/Walking only — see the
   * gate). The answer is composed synchronously from the
   * standing current-events pool by the pure composer
   * (suggestions.ts): no generation, no prompt, no waiting on
   * the network. Delivery rides the promised FIFO exactly like
   * a Q&A answer — the current story is never cut; the answer
   * sounds when it settles, ahead of whatever waits behind it
   * (the story-boundary fence, memorials and climaxes
   * included, since they are items in the same queue).
   * Returns false when the gate is closed, the tour is not
   * active, or another spoken interruption (a question or a
   * suggestion) is already in flight.
   */
  submitSuggestionAsk(intent: SuggestionIntent): boolean {
    if (this.phase !== 'active' || !this.suggestionAvailable()) return false;
    if (this.suggestionPhase !== 'idle' || this.qaPhase !== 'idle') return false;
    // A fresh ask over a still-pending pick IS that pick's
    // outcome — the listener asked for another instead of
    // taking it. Filed before the new ask so the acceptance
    // accounting stays in ask order. A pending PROPOSAL is
    // the exception (Slice 5): the listener didn't decline
    // it, they turned to the ask channel — the proposal goes
    // to the tray for a stopped-state decision instead.
    if (this.pendingSuggestion) {
      if (this.pendingSuggestion.source === 'proposed') {
        this.trayPendingProposal();
      } else {
        this.emit('suggestion_outcome', {
          outcome: 'asked-another',
          place_id: this.pendingSuggestion.placeId,
          intent: this.pendingSuggestion.intent,
        });
        this.pendingSuggestion = null;
      }
    }
    // Commentary yields to a suggestion too (the Q&A rule): a
    // clip alive at the ask dies now, so the answer owns the
    // seam it lands on.
    this.yieldCommentary();
    this.emit('suggestion_asked', { intent, turn: this.suggestionPicksUsed + 1 });
    // An opportunistic pool refresh for the NEXT ask; this
    // answer composes from the pool as it stands.
    this.refreshEventPool();
    const answer = composeSuggestion(this.eventPool, {
      intent,
      nowMs: this.clock.now(),
      match: matchInputs(),
      constraints: getConstraints(),
      excludePlaceIds: this.suggestedPlaceIds,
      picksUsed: this.suggestionPicksUsed,
    });
    this.emit('suggestion_answered', {
      outcome: answer.kind,
      place_id: answer.kind === 'pick' ? answer.candidate.placeId : null,
      candidate_kind: answer.kind === 'pick' ? answer.candidate.kind : null,
      reason_codes: answer.reasonCodes,
      primary_reason: answer.kind === 'pick' ? answer.primaryReason : answer.reasonCodes[0],
      sponsored: answer.kind === 'pick' ? answer.sponsored : false,
      detour_minutes: answer.kind === 'pick' ? answer.detourMinutes : null,
      turn: this.suggestionPicksUsed + 1,
      // Live-spend degradation stamp (v16.2 Slice 8): true
      // when the answer was composed while the month's
      // sub-cap stands — i.e. from cache/shelf supply only.
      spend_degraded: spendCapReached(localSpendLedgerStore, this.clock.now()),
    });
    if (answer.kind === 'pick') {
      this.suggestionPicksUsed += 1;
      this.suggestedPlaceIds.add(answer.candidate.placeId);
      this.pendingSuggestion = {
        placeId: answer.candidate.placeId,
        name: answer.candidate.name,
        kind: answer.candidate.kind,
        intent,
        source: 'solicited',
        flavor: 'place',
      };
    }
    const pickId = answer.kind === 'pick' ? answer.candidate.placeId : null;
    const item = this.makeItem({
      kind: 'answer',
      label: answer.kind === 'pick' ? `Suggestion — ${answer.candidate.name}` : 'Suggestion',
      source: { kind: 'synth', text: answer.text },
      durationSec: estimateSpeechDurationS(answer.text),
      onSettle: rec => {
        // The settle truth files even at teardown (the Q&A
        // salvage rule): an answer dropped by a queue clear
        // must not vanish from the acceptance accounting.
        this.emit('suggestion_playback', {
          completed: rec.completed,
          voice: rec.sounded ? 'gemini' : 'none',
          sounded_ms: Math.round(rec.soundedMs),
          attempts: item.attempts,
          place_id: pickId,
        });
        if (this.phase !== 'active') return;
        if (rec.sounded && pickId !== null) this.counts.suggestionsAnswered += 1;
        this.suggestionPhase = 'idle';
        this.notify();
      },
      story: { text: answer.text },
    });
    this.suggestionPhase = 'answering';
    this.player.enqueuePromised(item);
    this.notify();
    return true;
  }

  /**
   * The listener's verdict on the pending pick (the Ask
   * sheet's Accept / No-thanks). 'asked-another' is never
   * filed here — it is produced by a subsequent ask (above),
   * which is what the gesture means. A SOLICITED pick still
   * pending at tour end files nothing: unmeasured is honest,
   * a dismissal is never inferred. A PROPOSED pick (Slice 5)
   * resolves on its own channel's vocabulary — and one still
   * pending at tour end goes to the tray instead of
   * vanishing (see trayPendingProposal).
   */
  resolveSuggestion(outcome: Exclude<SuggestionOutcome, 'asked-another'>): boolean {
    if (!this.pendingSuggestion) return false;
    const pending = this.pendingSuggestion;
    this.pendingSuggestion = null;
    if (pending.source === 'proposed') {
      resolveProposalRecord(localProposalStore, pending.placeId, outcome);
      this.emit('proposal_outcome', {
        outcome,
        place_id: pending.placeId,
        intent: pending.intent,
        surface: 'drive',
        flavor: pending.flavor,
      });
    } else {
      this.emit('suggestion_outcome', {
        outcome,
        place_id: pending.placeId,
        intent: pending.intent,
      });
    }
    this.notify();
    return true;
  }

  // ------------------------------------------------------------ unsolicited proposals (v16.2 Slice 5)

  /**
   * Carry the pending PROPOSAL to the arrival tray: its
   * lifecycle record already stands in the store (written at
   * speak time, state 'spoken' — the tray IS that record,
   * surfaced when the drive is over), so carrying is the
   * event plus clearing the in-drive pending slot. No
   * outcome is filed: undecided is the tray's whole point.
   */
  private trayPendingProposal(): void {
    if (!this.pendingSuggestion || this.pendingSuggestion.source !== 'proposed') return;
    this.emit('proposal_trayed', {
      place_id: this.pendingSuggestion.placeId,
      flavor: this.pendingSuggestion.flavor,
    });
    this.pendingSuggestion = null;
  }

  /**
   * This tour's heard evidence as normalized place-name
   * keys — the callback flavor's judgment currency.
   * heardTopics stands keyed by the shell's §8A place-key
   * rule (lowercase display names); normalizePlaceName is
   * invariant over that keying, so the projection is exact.
   * The set merges the cross-day ledger (hydrated at start)
   * with this tour's own delivered subjects as they settle —
   * which is what lets the speak-time judge catch a story
   * heard minutes ago, in this very drive.
   */
  private heardNameKeys(): Set<string> {
    const out = new Set<string>();
    for (const key of this.heardTopics) out.add(normalizePlaceName(key));
    return out;
  }

  /** Memorial judgment for a freeform item (short-cut angles judge by their base angle). */
  private itemIsMemorial(item: AudibleItem): boolean {
    const subject = item.subject ?? '';
    const angle = item.angleOf ?? '';
    const baseAngle = isShortCutAngle(angle) ? angle.slice(0, -SHORT_CUT_SUFFIX.length) : angle;
    return memorialFor(subject, baseAngle);
  }

  /**
   * The seam engine, run at every committed story settle
   * that actually sounded — a boundary the listener
   * experienced. Two stages, one action per boundary
   * (proposals.ts): SPEAK an armed selection (the seam
   * judge and the speak-time freshness re-judgment both
   * re-run here, against this boundary's real neighbors),
   * or ARM the next selection (compose only — selection is
   * free; speech is what's fenced). Behind the Slice 4
   * gate throughout: in Driving, or with no declared mode,
   * this method is never reached at all.
   */
  private evaluateProposalSeam(settledItem: AudibleItem): void {
    if (!this.suggestionAvailable()) return;
    const now = this.clock.now();

    if (this.armedProposal) {
      const armed = this.armedProposal;
      this.armedProposal = null;
      const armedPlaceId = armed.flavor === 'place' ? armed.pick.candidate.placeId : armed.callback.placeId;
      const verdict = judgeProposalSeam({
        seam: 'story-boundary',
        tourAgeMs: now - this.tourStartAt,
        // Freeform's end is the listener's tap, never a
        // schedule — the last-minutes fence cannot trigger.
        remainingMs: null,
        prevSolemn: this.itemIsMemorial(settledItem),
        nextSolemn: this.player.waitingStory ? this.itemIsMemorial(this.player.waitingStory) : false,
        // Freeform has no maneuver feed; the boundary is the discipline.
        interchangeNear: false,
        proposalsUsed: this.proposalsUsed,
        channelBusy:
          this.suggestionPhase !== 'idle' || this.qaPhase !== 'idle' || this.pendingSuggestion !== null,
      });
      if (!verdict.ok) {
        this.emit('proposal_suppressed', {
          reason: verdict.reason,
          place_id: armedPlaceId,
          flavor: armed.flavor,
        });
        return;
      }
      // The speak-time re-judgment is flavor-shaped: a place
      // is judged on its hours (Slice 5), a callback on its
      // heard state (Slice 6) — a story heard since selection
      // drops the callback silently, cap unspent.
      if (armed.flavor === 'place') {
        const fresh = judgeCandidateAtSpeak(armed.pick.candidate, now);
        if (!fresh.ok) {
          this.emit('proposal_dropped', {
            reason: fresh.reason,
            place_id: armedPlaceId,
            flavor: armed.flavor,
          });
          return;
        }
      } else {
        const fresh = judgeCallbackAtSpeak(armed.callback, this.heardNameKeys());
        if (!fresh.ok) {
          this.emit('proposal_dropped', {
            reason: fresh.reason,
            place_id: armedPlaceId,
            flavor: armed.flavor,
          });
          return;
        }
      }
      this.speakProposal(armed);
      return;
    }

    // ARM stage: the cap counts speech, so an unspoken drive
    // may re-select at every boundary — but only into an
    // idle channel, and never over an undecided pick.
    if (this.proposalsUsed >= MAX_UNSOLICITED_PROPOSALS_PER_DRIVE) return;
    if (this.suggestionPhase !== 'idle' || this.qaPhase !== 'idle' || this.pendingSuggestion) return;
    const excluded = new Set<string>([...this.suggestedPlaceIds, ...this.proposalPlaceIds]);
    const answer = composeSuggestion(this.eventPool, {
      intent: 'any',
      nowMs: now,
      match: matchInputs(),
      constraints: getConstraints(),
      excludePlaceIds: excluded,
      // The composer's own two-pick cap is the SOLICITED
      // channel's accounting, not this channel's; the
      // proposal cap is judged by the seam judge above.
      picksUsed: 0,
    });
    if (answer.kind === 'pick') {
      this.armedProposal = { flavor: 'place', pick: answer };
      return;
    }
    // The priority rule (placeMemory.ts): the callback
    // flavor arms ONLY when the pool composed no pick — a
    // perishable place recommendation always outranks an
    // evergreen memory. Derivation is live at every
    // boundary: the drive records as they stand, discharged
    // against this tour's heard evidence as it stands.
    if (this.placeMemoryRecordsFn) {
      const candidates = deriveCallbackCandidates(this.placeMemoryRecordsFn(), this.heardNameKeys(), now, {
        excludePlaceIds: excluded,
      });
      if (candidates.length > 0) this.armedProposal = { flavor: 'place-memory', callback: candidates[0] };
    }
  }

  /**
   * Speak an armed proposal: ONE line (the composer's
   * recommendation — reason + detour + time fact; the
   * solicited off-ramp is not spoken, because a proposal's
   * off-ramp is ignoring it). Delivery rides the promised
   * FIFO exactly like a solicited answer, so it sounds at
   * this boundary, ahead of the waiting story it was judged
   * against. Zero required interaction: the pick becomes
   * the pending suggestion (the Ask sheet's outcome row is
   * its decision surface), and undecided at tour end means
   * the tray, never an inferred verdict.
   */
  private speakProposal(
    armed: { flavor: 'place'; pick: SuggestionPick } | { flavor: 'place-memory'; callback: CallbackCandidate },
  ): void {
    const now = this.clock.now();
    // Both flavors normalize to the one spoken shape: an id,
    // a name, a kind, a line. A place speaks the composer's
    // recommendation; a callback speaks its composed memory
    // line and carries no hours, no detour, no sponsor — its
    // record's hoursFetchedAt is the moment Miles vouched
    // the memory (the tray never judges a callback on hours;
    // see judgeTrayRecord), and passedAt carries the pass.
    const spoken =
      armed.flavor === 'place'
        ? {
            placeId: armed.pick.candidate.placeId,
            name: armed.pick.candidate.name,
            kind: armed.pick.candidate.kind,
            line: armed.pick.recommendation,
            primaryReason: armed.pick.primaryReason,
            reasonCodes: armed.pick.reasonCodes as readonly string[],
            sponsored: armed.pick.sponsored,
            detourMinutes: armed.pick.detourMinutes,
            closesAtMs: armed.pick.candidate.closesAtMs,
            hoursFetchedAt: armed.pick.candidate.hoursFetchedAt,
            passedAt: null as number | null,
          }
        : {
            placeId: armed.callback.placeId,
            name: armed.callback.name,
            kind: CALLBACK_CANDIDATE_KIND,
            line: armed.callback.line,
            primaryReason: PLACE_MEMORY_REASON,
            reasonCodes: [PLACE_MEMORY_REASON] as readonly string[],
            sponsored: false,
            detourMinutes: null as number | null,
            closesAtMs: null as number | null,
            hoursFetchedAt: now,
            passedAt: armed.callback.lastPassedAt,
          };
    this.proposalsUsed += 1;
    this.proposalPlaceIds.add(spoken.placeId);
    this.pendingSuggestion = {
      placeId: spoken.placeId,
      name: spoken.name,
      kind: spoken.kind,
      intent: 'any',
      source: 'proposed',
      flavor: armed.flavor,
    };
    recordProposal(localProposalStore, {
      placeId: spoken.placeId,
      name: spoken.name,
      kind: spoken.kind,
      primaryReason: spoken.primaryReason,
      closesAtMs: spoken.closesAtMs,
      hoursFetchedAt: spoken.hoursFetchedAt,
      offeredAt: now,
      sessionId: this.sessionId,
      state: 'spoken',
      flavor: armed.flavor,
      passedAt: spoken.passedAt,
    });
    this.emit('proposal_offered', {
      place_id: spoken.placeId,
      candidate_kind: spoken.kind,
      reason_codes: spoken.reasonCodes,
      primary_reason: spoken.primaryReason,
      sponsored: spoken.sponsored,
      detour_minutes: spoken.detourMinutes,
      flavor: armed.flavor,
      spend_degraded: spendCapReached(localSpendLedgerStore, this.clock.now()),
    });
    const item = this.makeItem({
      kind: 'answer',
      label: `Suggestion — ${spoken.name}`,
      source: { kind: 'synth', text: spoken.line },
      durationSec: estimateSpeechDurationS(spoken.line),
      onSettle: rec => {
        this.emit('proposal_playback', {
          completed: rec.completed,
          voice: rec.sounded ? 'gemini' : 'none',
          sounded_ms: Math.round(rec.soundedMs),
          attempts: item.attempts,
          place_id: spoken.placeId,
          flavor: armed.flavor,
        });
        if (this.phase !== 'active') return;
        if (rec.sounded) this.counts.proposalsSpoken += 1;
        this.suggestionPhase = 'idle';
        this.notify();
      },
      story: { text: spoken.line },
    });
    // The channel's one-interruption rule covers proposals
    // too: while this line sounds, no ask can queue behind it.
    this.suggestionPhase = 'answering';
    this.player.enqueuePromised(item);
    this.notify();
  }

  // ------------------------------------------------------------ transport & listener actions

  pauseByUser(): void {
    this.userPausedFlag = true;
    this.player.pauseByUser();
    this.notify();
  }

  resumeByUser(): void {
    this.userPausedFlag = false;
    this.interruptedFlag = false;
    this.player.noteGesture(this.heldGreeting());
    this.player.resumeByUser();
    this.notify();
  }

  /**
   * The seat door's context carry (Dec 3, 2026): what this
   * tour hands the Ask Miles seat when its door is tapped.
   * The anchor place, in order: (1) the last SOUNDED story's
   * place — a shelf story's subject is its bare place_key and
   * its label the place's name; a live telling's subject is
   * the place's name, which the seat resolves to the shelf
   * itself. Subjects wearing a lane prefix (welcome:, area:,
   * corridor:) are not places and never anchor. (2) Else the
   * tour's current area resolution — the neighborhood the
   * resolver last named — by name only. (3) Else no place.
   * The told-tale list rides in every case: the salvage from
   * the retired in-tour Q&A engine, whose one unique asset
   * was answering briefed with what the tour had already
   * told. Read-only: taking the carry changes nothing here.
   */
  seatCarry(): SeatContextCarry {
    const toldTales = toldTaleCarryFor(this.toldTales.keys());
    const item = this.lastStoryItem;
    const subject = item?.subject ?? '';
    if (item && subject && !subject.includes(':')) {
      return {
        placeKey: item.storySource === 'library' ? subject : null,
        placeName: item.label,
        lat: item.anchor?.lat ?? null,
        lng: item.anchor?.lng ?? null,
        toldTales,
      };
    }
    return {
      placeKey: null,
      placeName: this.area.neighborhood ?? null,
      lat: null,
      lng: null,
      toldTales,
    };
  }

  skip(): void {
    this.player.skipCurrent();
  }

  seekBy(sec: number): void {
    this.player.seekBy(sec);
  }

  /** Any in-tour tap: a re-prime opportunity (P8) routed by the UI. */
  noteGesture(): void {
    if (this.phase !== 'active') return;
    this.player.noteGesture(this.heldGreeting());
  }

  private heldGreeting(): AudibleItem | null {
    if (
      this.greetingItem &&
      !this.greetingItem.settled &&
      this.player.latch !== 'earned'
    ) {
      return this.greetingItem;
    }
    return null;
  }

  /** The banner's tap (P11): a gesture-retry. */
  bannerTap(): void {
    this.interruptedFlag = false;
    this.player.noteGesture(this.heldGreeting());
    if (!this.player.isPlaying() && this.player.current === null) {
      this.player.retryDrive();
    }
    this.notify();
  }

  /** Platform interruption (backgrounding, call): pause and require a tap to resume. */
  setInterrupted(): void {
    if (this.phase !== 'active') return;
    this.interruptedFlag = true;
    this.player.pauseByUser();
    this.notify();
  }

  /**
   * Return-path reconciliation (Nov 30, 2026): the listener
   * left the site mid-tour without pausing and came back
   * (pageshow / visibility return / focus). The player
   * compares its believed playback state against the audio
   * element's actual state and recovers any divergence —
   * resuming sound that silently stopped, restarting an item
   * whose resource the platform discarded, or re-priming the
   * element under the interruption banner so the Resume tap
   * the banner promises actually produces sound. A deliberate
   * listener pause is left exactly as it is. Every recovery
   * files playback_reconciled_return, so the next field drive
   * proves or disproves the fix.
   */
  async reconcileOnReturn(): Promise<void> {
    if (this.phase !== 'active') return;
    if (this.userPausedFlag) return;
    const report = await this.player.reconcileAfterReturn({ interrupted: this.interruptedFlag });
    if (!report) return;
    this.emit('playback_reconciled_return', {
      kind: report.kind,
      action: report.action,
      recovered: report.recovered,
      interrupted: this.interruptedFlag,
      item: this.player.current?.label ?? null,
    });
    this.notify();
  }

  /** Like the story now playing (or the one just told). */
  likeCurrent(): void {
    const current = this.player.current;
    const item =
      current && current.kind === 'story' ? current : this.lastStoryItem;
    if (!item) return;
    this.likedSubject = item.subject ?? item.label;
    void this.seams.recordLike(
      this.sessionId,
      item.label,
      item.text ?? null,
      item.anchor?.lat ?? this.position?.lat ?? 0,
      item.anchor?.lng ?? this.position?.lng ?? 0,
    );
    const recent = backend.lsJson<{ subject: string; at: number }[]>('recentStories') ?? [];
    recent.push({ subject: this.likedSubject, at: Date.now() });
    backend.lsJsonSet('recentStories', recent.slice(-50));
    this.clock.setTimeout(() => {
      if (this.likedSubject === (item.subject ?? item.label)) {
        this.likedSubject = null;
        this.notify();
      }
    }, 2500);
    this.notify();
  }

  // ------------------------------------------------------------ tour end (O13, A6)

  endTour(): void {
    if (this.phase !== 'active') return;
    // No closeout record is filed (Nov 16, 2026): the callback
    // opener it fed was killed — every tour starts fresh, and
    // closeout commissions no render spend for the next start.
    if (this.hookWaiterTimer !== null) {
      this.clock.clearTimeout(this.hookWaiterTimer);
      this.hookWaiterTimer = null;
    }
    // P1 salvage: the session closeout (A's session_end) — the
    // tour's totals, filed before teardown settles begin.
    this.emit('session_end', {
      ms_from_tour_start: this.clock.now() - this.tourStartAt,
      kind: 'summary',
      message: `stories_played=${this.counts.storiesPlayed} stories_dropped=${this.counts.storiesDropped} fillers=${this.counts.fillersPlayed} questions=${this.counts.questionsAnswered}`,
      // Standing drive metrics (Nov 20, 2026 — gate Item 7b):
      // the same totals as structured fields, with the filler
      // ratio explicit — fillers / (stories + fillers) — the
      // Nov 19 evening drive's parity (5 fillers against 5
      // stories) being the shape this exists to catch at a
      // glance in the drive record. Null when nothing sounded
      // at all: a drive with no stories and no fillers has no
      // ratio, not a zero. The message string above is
      // unchanged for every existing reader.
      stories_played: this.counts.storiesPlayed,
      stories_dropped: this.counts.storiesDropped,
      fillers_played: this.counts.fillersPlayed,
      questions_answered: this.counts.questionsAnswered,
      filler_ratio:
        this.counts.storiesPlayed + this.counts.fillersPlayed > 0
          ? Math.round(
              (this.counts.fillersPlayed /
                (this.counts.storiesPlayed + this.counts.fillersPlayed)) *
                1000,
            ) / 1000
          : null,
    });
    this.phase = 'ended';
    if (this.backstopTimer !== null) this.clock.clearTimeout(this.backstopTimer);
    if (this.tickTimer !== null) this.clock.clearInterval(this.tickTimer);
    if (this.qaPhase !== 'idle') this.releaseQaLock('tour-ended');
    // A SOLICITED pick still pending at tour end files NO
    // outcome (Slice 4): unmeasured is honest — a dismissal is
    // never inferred from the tour simply ending. A PROPOSED
    // pick (Slice 5) goes to the arrival tray instead: its
    // lifecycle record already stands in the store, and the
    // tray is where its decision now lives. An armed but
    // unspoken selection simply dies — it was never offered,
    // so nothing is owed and nothing is filed.
    this.trayPendingProposal();
    this.pendingSuggestion = null;
    this.armedProposal = null;
    this.suggestionPhase = 'idle';
    // An engine-held WELCOME that was never offered is unknown to
    // the player's teardown: settle it here, silently and exactly
    // once (it was never committed, so it files no §8 terminal).
    if (this.pendingWelcome && !this.pendingWelcome.settled) {
      const orphan = this.pendingWelcome;
      this.pendingWelcome = null;
      orphan.silent = true;
      this.player.abandon(orphan);
    }
    // A retained corridor item (Nov 15, 2026) is likewise
    // engine-held and unknown to the player's teardown: drop
    // it here, so it settles exactly once and its marker
    // files before the emit seal, like every teardown settle.
    if (this.corridorPending) this.dropCorridorPending('teardown');
    this.player.teardown();
    backend.lsDel('activeSession');
    // Seal the emit path now that the end's own teardown
    // settles have filed (the QA-lock release and the player
    // teardown settles above are part of the ending, by
    // design). From here on, no event from this tour may
    // land after its session_end, however long its in-flight
    // async work outlives it — the zombie seal (Nov 6, 2026):
    // the ended tour 585db03c filed a generation_attempt
    // 33 s past its own end because its generation loop's
    // telemetry sink stayed open.
    this.emitSealed = true;
    this.notify();
  }

  /** Whether a resumable tour marker exists (the 30-minute window, contract D). */
  static hasResumableSession(): boolean {
    const marker = backend.lsJson<{ savedAt: number }>('activeSession');
    return Boolean(marker && Date.now() - marker.savedAt < 30 * 60_000);
  }
}
