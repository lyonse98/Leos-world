// Route mode (v16.1, static) — Erik's Nov 2, 2026 ruling: route mode
// is the true MVP. This module is the whole route-mode core that
// does NOT depend on the freeform engine: the composer, the GPS
// guards, the arrival closeout, and the plan-time bridge rules.
//
// Deliberate seams, so v15 freeform behavior is byte-identical when
// route mode is off or not chosen:
//   - Nothing in src/core/tour.ts is imported or modified here.
//   - The freeform engine never sees a RoutePlan; the App mounts
//     the route runner only after the user chooses a route tour.
//   - Phase 2 (Q&A behind the declared mode) reads its ruling
//     from routeQaAvailable()/qaGateOpen() below; the App mounts
//     question surfaces only when the gate is open, and the route
//     runner receives its answer generator only then.
//
// Budget discipline: the only live calls this module makes are the
// ones that build one route — one Gemini parse (with a local-parse
// fallback, so a parse failure never blocks a build), one Places
// text search for the destination, one Routes computeRoutes call.
// No live calls happen at import time, in tests, or in the harness.
//
import { normalizePlaceName, selectPriorDrive, type RouteDriveRecord } from './routeHistory';
import { lengthClassOfSec, type LengthClass } from './tellingTags';
import type { ToldTaleCarry } from './taleLockout';
import { houseRank, houseRankForPlaceKey, isHouseStory } from './houseClass';
import { isPortalTarget } from './housePortal';
import { activePartners, partnerForUnit, PARTNERS, type Partner } from '../data/partners';
import { profileRankOf, profileWeightMap } from './profileRank';
import type { RiderFamiliarity, RiderLengthAppetite, RiderOccupants } from './riderPresets';
import { isKidAngle, kidAngleRank, kidGateOpen } from './kidAngles';
import { isSplicedAudioAngle, splicedAudioCapReached } from './splicedAudio';
import {
  canSeatLeadingQuestionAt,
  countLeadingQuestionAngles,
  isLeadingQuestionAngle,
  leadingQuestionCapReached,
  leadingQuestionSequenceOk,
  LEADING_QUESTION_CAP_PER_TOUR,
} from './leadingQuestion';
import { LEO_QA_MODEL_ID } from '../services/leoPersona';

export { isKidAngle, kidGateOpen } from './kidAngles';
export { isSplicedAudioAngle, SPLICED_AUDIO_CAP_PER_TOUR } from './splicedAudio';
export {
  isLeadingQuestionAngle,
  leadingQuestionSequenceOk,
  LEADING_QUESTION_ANGLE,
  LEADING_QUESTION_CAP_PER_TOUR,
} from './leadingQuestion';
import {
  anniversaryOn,
  DATE_FILLER_CAP,
  DAY_BANK_CAP,
  dateRankOf,
  monthDayOf,
  namedForServe,
  type MonthDay,
  type StoryDate,
} from './onThisDay';
import { SHORT_CUT_DURATION_SEC } from '../data/shortCuts';
import { storyShapeFor } from '../data/storyShape';
import { CORRIDOR_SEGMENTS, corridorSpansIntersect, type CorridorSegment } from '../data/corridors';

export { isHouseStory } from './houseClass';
export { findPortalTarget, houseSubjectLink, isPortalTarget } from './housePortal';

// The place-name normalizer is part of this module's caller
// contract (ComposeOptions.corridorTellingCounts is keyed by
// it), so it is re-exported here: a caller building telling
// counts uses the exact function the composer looks up with.
export { normalizePlaceName } from './routeHistory';
import {
  bridgeTextFor,
  previewTextFor,
  spokenFormText,
  neutralSeamTextFor,
  newBridgeEpisodeState,
  bridgeEpisodeStateFromTexts,
  BRIDGE_CONNECTIVE_LINES,
  REACTION_BANK,
  KID_REACTION_BANK,
  type BridgeContext,
  type BridgeEpisodeState,
  type NarrationVoice,
  type PreviewContext,
  type WrapUpContext,
} from './narration';

// The narration text layer lives in the narration seam
// (addendum 5); these re-exports keep its long-standing
// import surface.
export {
  bridgeTextFor,
  previewTextFor,
  spokenFormText,
  neutralSeamTextFor,
  newBridgeEpisodeState,
  bridgeEpisodeStateFromTexts,
  BRIDGE_CONNECTIVE_LINES,
  REACTION_BANK,
  KID_REACTION_BANK,
  type BridgeContext,
  type BridgeEpisodeState,
  type PreviewContext,
};

// Composer v2 (Erik, Nov 3, 2026): full-path fetch with segment
// fairness (no first-60 early-route bias), position-anchored
// release (a story sounds inside its ground's window, never just
// because it is next in a list), elastic plan-time bridges sized
// to the anchor gap they span, mix weighting toward the landmark
// shelf with neighborhood intros admitted as capped chapter
// openers, and portal hops — tag-connected stories from off the
// corridor, capped at a quarter of the plan. Still ONE static
// pass: no reordering, no recomposition, dumb guards only.
//
// The through-line (route differentiator 2, Erik, Nov 3, 2026):
// route mode should feel like ONE episode with a subject — dots
// connected from beginning to end — not a queue of unrelated
// stories. When the selectable shelf shares a topic thread the
// route can sustain (see detectRouteThread), the composer leans
// into it (a weighting nudge, never an override), the plan's
// strongest late story is sequenced as its climax (addendum 4:
// NOT destination-geared — a commute's climax is its strongest
// late story, not its workplace), and the episode is framed by
// its own preview item up front and its ONE prepared wrap-up
// at the end. Bridges carry real connective context between
// their pairs — mid bridges may call back an earlier story on
// the same thread, and the bridge into the climax pays the
// preview's promise off. No thread → composition is exactly
// composer v2, bridges included.
//
// The consolidation (Erik, Nov 3, 2026, ~21:57–22:03) then
// codified the differentiator layer as ONE priority ladder —
// see the composeRoutePlan doc comment — promoted the preview
// to its own plan item, cut the climax fit-term and the
// opening↔climax pairing preference (raw weight + thread boost
// decide the climax again), and opened the climax slot to ONE
// off-route portal story when it clearly beats the road's own
// best (the portal climax, below).

export type TourMode = 'passenger' | 'driving';

/** Phase-2 ruling (Erik, Nov 2, 2026; activated Nov 3): Q&A is
 *  available in Passenger/Walking and unavailable in Driving.
 *  The gate reads the DECLARED mode only — never inferred speed
 *  or movement. */
export function routeQaAvailable(mode: TourMode): boolean {
  return mode === 'passenger';
}

/**
 * The full Q&A gate the App layer enforces (v16 phase 2): the
 * route-mode flag must be on AND the declared mode must be
 * Passenger/Walking. Flag off means no mode was ever declared
 * (the v15 landing has no mode box), so Q&A stays off there too —
 * the gate is closed by construction, not by a second switch.
 * Since Dec 3, 2026 the park (inTourQaPark, below) is folded in
 * outermost, exactly as suggestionGateOpen folds its park: while
 * the park stands, this gate is closed for every mode, so no
 * in-tour question surface mounts, the App's question handlers
 * refuse, and the route build never wires the runner's answer
 * generator (the runner's dep-absence refusal does the rest).
 */
export function qaGateOpen(flagEnabled: boolean, mode: TourMode): boolean {
  return !inTourQaParked() && flagEnabled && routeQaAvailable(mode);
}

/** THE PARK (Erik's ruling, Dec 2, 2026): mid-tour suggestions
 *  are PARKED. The solicited channel (Slice 4) and the
 *  unsolicited proposals (Slices 5–6) do not fire in any tour,
 *  in any mode, until the Ask Miles seat (the QA-mode surface)
 *  is standing well on its own — the seat is the only
 *  suggestions engine while the park stands. Erik's words:
 *  "park the mid tour suggestions until we get this QA mode
 *  going separately well. this will be our only suggestions
 *  engine rn" — read with his grading ruling of the same
 *  evening: "leave the grading to google places."
 *
 *  ONE switch in ONE place. Every gate that can open the
 *  channel consults suggestionsParked() before its own fence:
 *  this module's suggestionGateOpen (the App's surfaces and
 *  the route runner's supply wiring), tour.ts's
 *  suggestionAvailable (freeform asks + the freeform proposal
 *  seam engine, which keys off the same availability), and
 *  routePlayback.ts's suggestionAvailable (route asks + the
 *  route proposal seam engine). The machinery behind the
 *  gates — suggestions.ts, proposals.ts, the pool — is
 *  untouched, and un-parking is flipping `parked` to false
 *  below, one line.
 *
 *  The flag is an exported object on the localProposalStore
 *  pattern, not a bare const: the verification harnesses flip
 *  it to exercise the machinery behind the park and restore
 *  it; production code never writes it. Q&A is a different
 *  channel: THIS switch never governed it — in-tour Q&A has
 *  its own park (inTourQaPark, below, Dec 3, 2026), and the
 *  two parks stand or fall independently. */
// UN-PARKED Dec 27, 2026 (Erik): solicited suggestions allowed;
// Places-based editorial layer live in freeform (rare caps in
// proposals.ts/suggestions.ts). No paid ranking/sponsored picks.
export const suggestionPark: { parked: boolean } = { parked: false };

/** Is the mid-tour suggestion channel parked? (See suggestionPark.) */
export function suggestionsParked(): boolean {
  return suggestionPark.parked;
}

/** THE SECOND PARK (Erik's ruling, Dec 3, 2026): in-tour Q&A
 *  is RETIRED behind the Ask Miles seat. Erik's directives,
 *  verbatim: "make sure tour modes have QA mode linked inside
 *  a tour so it takes you from tour to the QA mode if you want"
 *  and "or should it ask via QA mode engine and then return to
 *  tour onsgead of asking within a tour and embedding that QA
 *  withjn the tour narratjvr" — confirmed with Erik as the
 *  design: questions go through the QA-mode engine (the lookup
 *  seat) and return to the tour; Q&A is never embedded in the
 *  tour narrative. Both tour modes now carry an "Ask Miles"
 *  door under the same declared-mode fence Q&A lawfully had
 *  (seatDoorGateOpen below); tapping it pauses the tour and
 *  opens the seat, and the seat's "Back to tour" door resumes
 *  the paused tour in place.
 *
 *  ONE switch in ONE place, mirroring suggestionPark. Every
 *  surface that could open the in-tour channel consults it:
 *  qaGateOpen above folds inTourQaParked() in outermost (the
 *  App's question form mount, both App question handlers, and
 *  the route build's generator-dep wiring all read that one
 *  predicate), and the route runner's submitQuestion refuses
 *  on it directly, so even a wired generator cannot be
 *  reached while parked. The machinery behind the gate — the
 *  engines' question pipelines, the form component — is
 *  untouched, and un-parking is flipping `parked` to false
 *  below, one line (plus re-mounting nothing: the form still
 *  sits behind qaGateOpen in the tour sheets, where the flip
 *  reopens it). The route composer never knew about Q&A and
 *  is untouched, byte-pinned as ever.
 *
 *  The flag is an exported object on the suggestionPark
 *  pattern: the verification harnesses flip it to exercise
 *  the machinery behind the park and restore it; production
 *  code never writes it. */
export const inTourQaPark: { parked: boolean } = { parked: true };

/** Is the in-tour Q&A channel parked? (See inTourQaPark.) */
export function inTourQaParked(): boolean {
  return inTourQaPark.parked;
}

/**
 * The seat door's gate (Dec 3, 2026): the door into the Ask
 * Miles seat from inside a tour stands exactly where in-tour
 * Q&A lawfully stood — the route-mode flag on AND a declared
 * Passenger/Walking mode. Driving gets no door, no surface.
 * Deliberately NOT closed by inTourQaPark: the park retires
 * the embedded channel, and this door is its replacement, so
 * the two gates are opposites by design — while the QA park
 * stands, qaGateOpen is closed everywhere and this gate alone
 * decides where a tour may open the seat.
 */
export function seatDoorGateOpen(flagEnabled: boolean, mode: TourMode): boolean {
  return flagEnabled && routeQaAvailable(mode);
}

/**
 * The context a tour hands the seat when its door is tapped
 * (Dec 3, 2026): the anchor place — the last seated story's
 * place, else the tour's current area resolution — plus the
 * SALVAGE from the retired in-tour engine: the tour's
 * TOLD-TALE list, the one asset the in-tour engine had that
 * the seat lacked (its answers were briefed with what the
 * tour had already told). The seat session opened from a tour
 * receives both as its starting hypothesis under the seat's
 * standing inheritance rules; the carry is session-scoped
 * briefing, not a second lockout, and dies with the seat
 * session. A null place field means the tour had no place to
 * anchor (the told tales still carry).
 */
export interface SeatContextCarry {
  /** The anchor's shelf place_key, when the tour's last story carries one. */
  placeKey: string | null;
  /** The anchor's display name (the seat resolves names when no key rides). */
  placeName: string | null;
  /** The anchor's coordinates, when the seated story carried them. */
  lat: number | null;
  lng: number | null;
  /** Tales the tour has already told, registry identities + labels + signature terms. */
  toldTales: ToldTaleCarry[];
}

/** Solicited suggestions (v16.2 Slice 4; the fence was RULED
 *  Nov 13, 2026): the suggestion channel is available in
 *  Passenger/Walking and unavailable in Driving — the same
 *  fence as Q&A, but a SEPARATE gate for a separate channel.
 *  Suggestions are not story Q&A: the ask is "find me a stop",
 *  the answer is composed from freshness-verified candidates
 *  (suggestions.ts), and nothing here reopens, extends, or
 *  depends on the question pipeline. The gate reads the
 *  DECLARED mode only, exactly like its sibling above. */
export function routeSuggestionsAvailable(mode: TourMode): boolean {
  // FENCE LIFTED Dec 27, 2026 (Erik): editorial suggestions allowed
  // while Driving too. Caps unchanged (proposals.ts: 1 unsolicited/
  // drive, no first 60s/last 2min/solemn adjacency). Q&A fence
  // (routeQaAvailable) is separate and unchanged.
  void mode;
  return true;
}

/** The full suggestion gate, mirroring qaGateOpen: flag on AND
 *  declared Passenger/Walking — and, outermost, the park
 *  (Dec 2, 2026): while suggestionPark stands, this gate is
 *  closed for every mode, so no ask surface mounts and the
 *  route runner's supply dep is never wired. In Driving the
 *  ask surface does not exist at any layer — no pill, no
 *  sheet, and the engines refuse the ask even if a surface
 *  were somehow mounted. */
export function suggestionGateOpen(flagEnabled: boolean, mode: TourMode): boolean {
  return !suggestionsParked() && flagEnabled && routeSuggestionsAvailable(mode);
}

/**
 * The Earl duo gate (v16.2 Slice 9, Nov 17, 2026): a SEPARATE
 * gate for a separate layer, in the sibling shape — but its
 * fence is the AUDIENCE, not the declared mode. The duo is
 * episode composition (the standing intro, woven-member
 * seams, bridge beats), not an interaction channel: it rides
 * Passenger and Driving episodes alike. Family is the closed
 * side (design §4.5: duo lines are generated text, and v1
 * does not widen Family's discipline to cover them), so the
 * gate is flag on AND audience not Family. The App wires the
 * runner's Earl synth seam only when this gate is open, and
 * the staging pass checks the audience again itself — the
 * dep-absence discipline the Q&A and suggestion gates set.
 */
export function duoGateOpen(flagEnabled: boolean, audience: RouteAudience): boolean {
  return flagEnabled && audience !== 'family';
}

/**
 * Feature flag. On the v16-route-mode branch it defaults ON so
 * Erik's branch-switch publish shows the mode box with no env
 * fiddling; VITE_ROUTE_MODE=0 (or 'false') restores the exact v15
 * landing (no mode box, no intake form). The flag is read once in
 * App.tsx, never inside the engine.
 */
export function isRouteModeEnabled(envValue: string | undefined): boolean {
  if (envValue === undefined) return true;
  const v = envValue.trim().toLowerCase();
  return v !== '0' && v !== 'false' && v !== 'off';
}

export interface GeoPoint {
  lat: number;
  lng: number;
}

/**
 * Audience coloring (Nov 5, 2026): the episode's rating axis.
 * 'standard' is the full telling — today's composition, plus
 * the Color Puck persona's adult-licensed tissue (routeColor).
 * 'family' is the G-rated telling: selection is steered by the
 * family classes below and the color prompt never runs.
 * 'unfiltered' (humor layer, Nov 6, 2026) is the third state:
 * Standard's selection, exactly — every Family lane keys on
 * 'family', so the state falls through to Standard semantics
 * everywhere — plus the curated humor bank drawn into the
 * color slots (routeColor's Unfiltered branch). Opt-in per
 * build, never the default; Standard stays clean for the
 * institutional future. The axis is a boundary around
 * selection, never a license over doctrine — D4 stays
 * excluded at every setting, memorial material keeps its
 * register at every setting.
 */
export type RouteAudience = 'standard' | 'family' | 'unfiltered';

export interface RouteInput {
  /** Raw plain-language destination text from the intake form. */
  destinationText: string;
  /** Optional time-of-arrival, epoch ms. Null = tile to the drive. */
  arrivalTimeMs: number | null;
  /** Per-trip mood, from the closed tone vocabulary (or null). */
  tone: string | null;
  /** Requested topics (tag vocabulary, e.g. 'Food & Drink'). */
  topics: string[];
  /** Audience coloring; absent = 'standard'. Set by the intake control only — never parsed from prose in v1. */
  audience?: RouteAudience;
}

export interface ParsedRouteInput {
  destinationText: string;
  arrivalTimeMs: number | null;
  tone: string | null;
  topics: string[];
  /** Audience coloring, resolved: the parse never sets it, so it is 'standard' until the App merges the control's value. */
  audience: RouteAudience;
}

export const ROUTE_TONES = ['warm', 'reflective', 'light', 'grand', 'somber', 'reverent', 'spooky'] as const;

/** Topic vocabulary, derived from story-tags.csv (Nov 1 tagging). */
export const ROUTE_TOPICS = [
  'Boom & Bust',
  'Coast',
  'Navy Century',
  'Food & Drink',
  'Sport',
  'Film',
  'Border / CaliBaja',
  'Deep Time',
  'Music',
  'Flight',
  'San Diego River',
  'Water',
  'Highway',
  'folklore',
  'Faith',
  'Desert',
  'Fire & Fault',
  'Rail',
  'Mission Chain',
  'Surf',
  'The Cure',
  'Expositions & the Canal',
] as const;

// ------------------------------------------------------------ geometry

export function haversineM(a: GeoPoint, b: GeoPoint): number {
  const R = 6371e3;
  const p1 = (a.lat * Math.PI) / 180;
  const p2 = (b.lat * Math.PI) / 180;
  const dp = ((b.lat - a.lat) * Math.PI) / 180;
  const dl = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Distance from a point to a polyline segment, metres (equirectangular approx, fine at corridor scale). */
function pointSegmentM(p: GeoPoint, a: GeoPoint, b: GeoPoint): number {
  const kx = Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180)) * 111320;
  const ky = 111320;
  const px = p.lng * kx;
  const py = p.lat * ky;
  const ax = a.lng * kx;
  const ay = a.lat * ky;
  const bx = b.lng * kx;
  const by = b.lat * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** Distance from a point to a whole route path, metres. */
export function distanceToPathM(p: GeoPoint, path: GeoPoint[]): number {
  if (path.length === 0) return Number.POSITIVE_INFINITY;
  if (path.length === 1) return haversineM(p, path[0]);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < path.length - 1; i++) {
    best = Math.min(best, pointSegmentM(p, path[i], path[i + 1]));
  }
  return best;
}

/**
 * Route progress of a point: the fraction of the path length at the
 * point's nearest projection (0 = origin, 1 = destination). Used to
 * tile stories in drive order, not popularity order.
 */
export function progressAlongPath(p: GeoPoint, path: GeoPoint[]): number {
  if (path.length < 2) return 0;
  let total = 0;
  const segLens: number[] = [];
  for (let i = 0; i < path.length - 1; i++) {
    const l = haversineM(path[i], path[i + 1]);
    segLens.push(l);
    total += l;
  }
  if (total === 0) return 0;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestProgress = 0;
  let acc = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const d = pointSegmentM(p, path[i], path[i + 1]);
    if (d < bestDist) {
      bestDist = d;
      bestProgress = (acc + segLens[i] / 2) / total;
    }
    acc += segLens[i];
  }
  return Math.max(0, Math.min(1, bestProgress));
}

/**
 * One point's anchoring geometry against a route path (road
 * anchoring, Nov 20, 2026 — design §1.1): the two distances
 * the graded negotiation prices. Lateral is the nearest
 * distance to the polyline. Along-track is where the
 * projection falls relative to the DRIVEN SPAN: inside it,
 * the driver passes the point; behind the origin or beyond
 * the destination, the driver never reaches it at any speed,
 * ever — the Nov 19 corridor imports sat ON the I-5 line
 * (lateral ≈ 0) and were wrong on this axis alone.
 * progressAlongPath clamps into [0, 1] and cannot express
 * the displacement; this projection can. Displacement is
 * measured as the point's component along the end segment's
 * direction past the end vertex — an approximation (a point
 * nearest a middle segment is inside by construction), and
 * the design's distances carry the same ± tolerance.
 */
export interface AnchorProjection {
  /** Nearest distance to the polyline, metres. */
  lateralM: number;
  /** Arc position of the projection along the path, metres, clamped to [0, spanM]. */
  alongM: number;
  /** Total path length, metres. */
  spanM: number;
  /** Along-track metres the point sits BEHIND the origin (0 when inside the span). */
  behindM: number;
  /** Along-track metres the point sits PAST the destination (0 when inside the span). */
  beyondM: number;
}

export function projectionAlongPath(p: GeoPoint, path: GeoPoint[]): AnchorProjection {
  if (path.length === 0) {
    return { lateralM: Number.POSITIVE_INFINITY, alongM: 0, spanM: 0, behindM: 0, beyondM: 0 };
  }
  if (path.length === 1) {
    return { lateralM: haversineM(p, path[0]), alongM: 0, spanM: 0, behindM: 0, beyondM: 0 };
  }
  // One equirectangular frame for the whole path (the
  // pointSegmentM approximation, held consistent across
  // segments so arc positions compare).
  const kx = Math.cos((path[0].lat * Math.PI) / 180) * 111320;
  const ky = 111320;
  const X = (pt: GeoPoint): number => pt.lng * kx;
  const Y = (pt: GeoPoint): number => pt.lat * ky;
  const px = X(p);
  const py = Y(p);
  const segLens: number[] = [];
  let spanM = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const l = haversineM(path[i], path[i + 1]);
    segLens.push(l);
    spanM += l;
  }
  // The winning segment is chosen by CLAMPED distance (the
  // nearest ground on the driven road), but the reported
  // decomposition reads the UNCLAMPED projection onto that
  // segment's line: lateral is the perpendicular distance to
  // the line, and the arc position runs past the span's ends
  // — so a point on the road's own line beyond the
  // destination reads lateral ≈ 0 with its whole distance in
  // beyondM, not double-counted in both.
  let bestClamped = Number.POSITIVE_INFINITY;
  let bestLateral = Number.POSITIVE_INFINITY;
  let bestAlong = 0;
  let acc = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const ax = X(path[i]);
    const ay = Y(path[i]);
    const dx = X(path[i + 1]) - ax;
    const dy = Y(path[i + 1]) - ay;
    const lenSq = dx * dx + dy * dy;
    const tRaw = lenSq === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / lenSq;
    const t = Math.max(0, Math.min(1, tRaw));
    const clamped = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    if (clamped < bestClamped) {
      bestClamped = clamped;
      bestLateral =
        lenSq === 0 ? clamped : Math.abs((px - ax) * dy - (py - ay) * dx) / Math.sqrt(lenSq);
      bestAlong = acc + tRaw * segLens[i];
    }
    acc += segLens[i];
  }
  return {
    lateralM: bestLateral,
    alongM: Math.max(0, Math.min(spanM, bestAlong)),
    spanM,
    behindM: Math.max(0, -bestAlong),
    beyondM: Math.max(0, bestAlong - spanM),
  };
}

/** Google encoded-polyline decoder (Routes API overview polyline). */
export function decodePolyline(encoded: string): GeoPoint[] {
  const pts: GeoPoint[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let b: number;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;
    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;
    pts.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return pts;
}

// ------------------------------------------------------------ input parsing

const TONE_WORDS: Record<string, string> = {
  warm: 'warm',
  cozy: 'warm',
  reflective: 'reflective',
  thoughtful: 'reflective',
  light: 'light',
  fun: 'light',
  funny: 'light',
  grand: 'grand',
  epic: 'grand',
  somber: 'somber',
  sad: 'somber',
  reverent: 'reverent',
  sacred: 'reverent',
  spooky: 'spooky',
  ghost: 'spooky',
  haunted: 'spooky',
};

const TOPIC_WORDS: Record<string, string> = {
  food: 'Food & Drink',
  tacos: 'Food & Drink',
  restaurant: 'Food & Drink',
  navy: 'Navy Century',
  military: 'Navy Century',
  coast: 'Coast',
  beach: 'Coast',
  surf: 'Surf',
  music: 'Music',
  film: 'Film',
  movie: 'Film',
  ghost: 'folklore',
  folklore: 'folklore',
  haunted: 'folklore',
  faith: 'Faith',
  church: 'Faith',
  mission: 'Mission Chain',
  sport: 'Sport',
  soccer: 'Sport',
  baseball: 'Sport',
  flight: 'Flight',
  aviation: 'Flight',
  train: 'Rail',
  rail: 'Rail',
  desert: 'Desert',
  fire: 'Fire & Fault',
  earthquake: 'Fire & Fault',
  border: 'Border / CaliBaja',
  mexico: 'Border / CaliBaja',
  highway: 'Highway',
  water: 'Water',
  river: 'San Diego River',
};

/**
 * Local plain-language parse (the fallback when Gemini is
 * unavailable, and the harness reference implementation):
 * strips a leading "to / drive to / take me to", pulls an
 * "arrive by / by <time>" clause into an epoch, and maps tone /
 * topic words onto the closed vocabularies. Never throws.
 */
export function parseRouteInputLocal(raw: string, nowMs: number): ParsedRouteInput {
  const text = raw.trim();
  let rest = text.replace(/^(take me to|drive to|go to|head to|to)\s+/i, '').trim();
  let arrivalTimeMs: number | null = null;
  const byMatch = rest.match(/\b(?:arrive\s+by|by)\s+(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\b/i);
  if (byMatch) {
    let hour = parseInt(byMatch[1], 10);
    const min = byMatch[2] ? parseInt(byMatch[2], 10) : 0;
    const ap = byMatch[3].toLowerCase();
    if (ap === 'p' && hour < 12) hour += 12;
    if (ap === 'a' && hour === 12) hour = 0;
    const d = new Date(nowMs);
    d.setHours(hour, min, 0, 0);
    let t = d.getTime();
    if (t <= nowMs) t += 24 * 60 * 60 * 1000; // already passed today → tomorrow
    arrivalTimeMs = t;
    rest = rest.replace(byMatch[0], '').replace(/\s+/g, ' ').trim().replace(/[,;]$/, '');
  }
  const lower = rest.toLowerCase();
  let tone: string | null = null;
  for (const [word, mapped] of Object.entries(TONE_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(lower)) {
      tone = mapped;
      break;
    }
  }
  const topics: string[] = [];
  for (const [word, mapped] of Object.entries(TOPIC_WORDS)) {
    if (new RegExp(`\\b${word}\\b`).test(lower) && !topics.includes(mapped)) topics.push(mapped);
  }
  // A trailing comma clause ("Balboa Park, spooky ghost stories")
  // is a mood/topic note, not part of the destination pin.
  const destinationText = rest.split(',')[0].trim() || rest;
  // Audience is control-only in v1 (coloring scope, Decision on
  // the selector): the parse never reads a rating out of prose,
  // so every parse resolves to 'standard' and the App merges
  // the intake control's value over it.
  return { destinationText, arrivalTimeMs, tone, topics, audience: 'standard' };
}

// ------------------------------------------------------------ library units + composer

/** Angles that are NOT tileable route stories (welcomes + filler lanes). */
export const NON_STORY_ANGLES = new Set([
  'neighborhood_intro',
  // Kid welcome (Dec 14, 2026): welcome-lane material like the
  // intro family — it tiles ONLY through the composer's kid
  // gate (partitionRoutePools), never as an ordinary story.
  'welcome_kids',
  'neighborhood_intro_greet',
  // The entry-anchored welcome variant (Nov 28, 2026 — the
  // Half-2 contract in tour.ts): welcome-lane material, never
  // a tileable route story.
  'neighborhood_intro_entry',
  'filler',
  'filler_hosted',
  'kids_spot_freeway',
  'kids_spot_coast',
  'kids_spot_city',
  'kids_spot_residential',
  'kids_counting_freeway',
  'kids_counting_coast',
  'kids_counting_city',
  'kids_counting_residential',
  'kids_riddle',
  'kids_wonder',
  'kids_calm',
  'kids_reaction',
]);

/**
 * Non-location kid pool (Dec 14, 2026): angle-per-kind so heard
 * rules stay clean. Spot-its and counting games carry their
 * road context in the angle; riddles/wonder/calm/reaction are
 * context-free. These rows are synthetic-place shelf units and
 * must never leak into place tiling, freeform, lookup, or the
 * county index lanes — every such lane excludes them by angle.
 */
export type KidContext = 'freeway' | 'coast' | 'city' | 'residential';
export type KidPoolKind = 'spot' | 'counting' | 'riddle' | 'wonder' | 'calm' | 'reaction';
export const KID_POOL_ANGLES = new Set([
  'kids_spot_freeway',
  'kids_spot_coast',
  'kids_spot_city',
  'kids_spot_residential',
  'kids_counting_freeway',
  'kids_counting_coast',
  'kids_counting_city',
  'kids_counting_residential',
  'kids_riddle',
  'kids_wonder',
  'kids_calm',
  'kids_reaction',
]);
export function isKidPoolAngle(angle: string): boolean {
  return KID_POOL_ANGLES.has(angle);
}
export function kidPoolKindOf(angle: string): KidPoolKind | null {
  if (angle.startsWith('kids_spot_')) return 'spot';
  if (angle.startsWith('kids_counting_')) return 'counting';
  if (angle === 'kids_riddle') return 'riddle';
  if (angle === 'kids_wonder') return 'wonder';
  if (angle === 'kids_calm') return 'calm';
  if (angle === 'kids_reaction') return 'reaction';
  return null;
}
export function kidContextOf(angle: string): KidContext | null {
  const suffix = angle.split('_').pop();
  return suffix === 'freeway' || suffix === 'coast' || suffix === 'city' || suffix === 'residential'
    ? suffix
    : null;
}

export interface LibraryUnit {
  /** place_key + '|' + angle — the composer's heard key. */
  id: string;
  placeKey: string;
  placeName: string;
  angle: string;
  lat: number;
  lng: number;
  /** Seconds of audio (word-count estimate from story_text when known). */
  durationSec: number;
  topics: string[];
  tone: string | null;
  toneSecondary: string | null;
  /** Bucket audio path, when the row carries one (library rows do). */
  audioPath: string | null;
  storyText: string | null;
  /**
   * Woven eligibility (Nov 4, 2026 — seated members): the
   * story's presence register lets it be heard OFF its ground
   * as a through-line member (the presence audit's weave-safe
   * + mixed classes, Protected register excluded). Baked in by
   * the caller from the bundled presence data (src/data/
   * routePresence, keyed place_key|angle exactly like the
   * route tags), the same way topics/tone ride in. Absent =
   * not eligible: geo tiling never reads this field, and a
   * unit without it can never seat as a woven member or lend
   * the thread its support.
   */
  wovenEligible?: boolean;
  /**
   * Protected register (presence audit, Nov 4, 2026): the
   * shelf's most sensitive register, baked in by the caller
   * from the same bundled presence data as wovenEligible.
   * Geo tiling never reads it in Standard (a Protected story
   * may still tile on its own ground); the Family coloring
   * hard-excludes it from every seat, and the color persona
   * never riffs on it. Absent = not Protected.
   */
  protectedRegister?: boolean;
  /**
   * Memorial class (memorial audit, Nov 7, 2026): the
   * AUDITED set of tellings whose subject is a real death
   * event or a memorial itself — PSA Flight 182's class —
   * baked in by the caller from the bundled memorial data
   * (src/data/routeMemorial, keyed place_key|angle exactly
   * like the presence register). This flag alone trips the
   * humor layer's episode-wide kill (memorialClassFor);
   * the Protected register and the somber/spooky tones no
   * longer do — they keep their per-slot suppression via
   * colorSuppressedFor. Absent = not memorial: the safe
   * direction for an unclassified telling.
   */
  memorial?: boolean;
  /**
   * On This Day (Dec 5, 2026): the telling's keyed date from
   * the generated date index (src/data/storyDates, keyed
   * place_key|angle exactly like the memorial set), baked in
   * by the caller. The composer reads it as a preference at
   * equal fit (onThisDay.ts owns the doctrine); a telling
   * with no keyed date carries null/absent and is invisible
   * to the date layer. Since the registry's expansion
   * (Dec 6, 2026) the stamp is the telling's LIST of keyed
   * dates — a telling whose record holds several dated
   * happenings carries several anniversaries; a single
   * StoryDate stamp (the pre-expansion shape) still reads.
   */
  anniversary?: StoryDate | readonly StoryDate[] | null;
  /**
   * The day-of-year bank (Dec 6, 2026): set by the caller
   * when this unit is one of TODAY's bank tellings (the
   * day's biggest one or two dated events, DAY_BANK in the
   * generated registry), fetched by identity for this
   * build — the value is the bank entry's keyed date. A
   * bank unit is partitioned out of every place pool
   * before composition and may seat ONLY in the bank's
   * filler seat (onThisDay.ts shape (d)): it never
   * displaces place content, and when the same telling
   * also stands in the window cast unstamped, the bank
   * copy is dropped — the place seat is the telling's
   * home, and the ground serve is the day's date beat.
   */
  dayBank?: StoryDate | null;
  /**
   * Generated-rating stamp (audience coloring, Nov 5, 2026):
   * for a story the Coverage Guarantee generated and promoted
   * to the shelf (-route-gap audio keys), the rating it was
   * generated UNDER — derived by the caller from the audio
   * key's marker (see generatedRatingForAudioPath), since the
   * key is the one field that survives promotion. A Family
   * build treats a 'standard'-stamped row as gray-zone (it is
   * fixed audio a Family prompt never vetted); a 'family'
   * stamp is clean anywhere. Absent/null = a shelf original,
   * never generated.
   */
  generatedRating?: RouteAudience | null;
  /** Kid-form generated gap story (◆5 marker in audio key): ranks first under Kids, de-preferred elsewhere. */
  generatedKid?: boolean;
}

// ------------------------------------------------------------ audience coloring: the family classes

/**
 * The Family classification of one unit (audience coloring,
 * Nov 5, 2026), from the signals the shelf actually carries —
 * topics, tone in either slot, the angle name, the Protected
 * register, and the generated-rating stamp. Tags describe a
 * story's mood and subject, not its content; this is a
 * statistical boundary built on exactly those signals, and
 * the scope's honest limit stands: a warm-tagged story can
 * still carry a dark passage, and v1 accepts that knowingly.
 *
 *  - 'hard' — never seats in a Family episode, in any lane:
 *    Protected register, primary tone spooky, or the
 *    landmark_scandal angle (the shelf's own name for its
 *    vice/scandal tellings).
 *  - 'gray' — de-preferred below every clean candidate in
 *    every Family ranking, and gist-suppressed if seated:
 *    spooky or somber in either tone slot, the
 *    landmark_legends angle, the folklore topic, or a
 *    Standard-stamped promoted gap story.
 *  - 'clean' — everything else.
 */
export type FamilyClass = 'hard' | 'gray' | 'clean';

export function familyClassOf(u: LibraryUnit): FamilyClass {
  if (u.protectedRegister === true) return 'hard';
  if (u.tone === 'spooky') return 'hard';
  if (u.angle === 'landmark_scandal') return 'hard';
  if (u.tone === 'somber' || u.toneSecondary === 'spooky' || u.toneSecondary === 'somber') return 'gray';
  if (u.angle === 'landmark_legends') return 'gray';
  if (u.topics.includes('folklore')) return 'gray';
  if (u.generatedRating === 'standard') return 'gray';
  return 'clean';
}

/** Family hard-exclusion: the unit may not seat in a Family episode, in any lane. */
export function familyHardExcluded(u: LibraryUnit): boolean {
  return familyClassOf(u) === 'hard';
}

/**
 * The Family rank term: clean (0) below gray (1). Hard units
 * also read 1 — they never reach a ranking (the partition
 * removes them first), so the term never has to carry them.
 * Callers gate this term on the build actually being Family:
 * in a Standard build it must contribute exactly 0 to every
 * sort, or composition parity breaks.
 */
export function familyRankOf(u: LibraryUnit): number {
  return familyClassOf(u) === 'clean' ? 0 : 1;
}

/**
 * The tone a build actually steers by (coloring scope,
 * Decision 7): under Family, a spooky or somber tone pick
 * STANDS DOWN — the rating is a boundary and tone steers
 * inside it, never toward the gray classes the boundary
 * de-prefers. Every other combination passes through
 * untouched, so Standard ranking is exactly today's.
 */
export function effectiveRouteTone(input: ParsedRouteInput): string | null {
  if (input.audience === 'family' && (input.tone === 'spooky' || input.tone === 'somber')) return null;
  return input.tone;
}

/**
 * Color-suppression class (adult license guardrail, Nov 5,
 * 2026): the color persona NEVER riffs on or immediately
 * after memorial/somber material. The mechanical reading of
 * that class from the shelf's signals: somber or spooky in
 * either tone slot (the memorial register's neighborhood —
 * PSA 182's telling is somber-class), Protected register, or
 * the scandal angle. A story in this class simply gets no
 * color beat; Miles hosts past it straight.
 */
export function colorSuppressedFor(u: LibraryUnit): boolean {
  if (u.protectedRegister === true) return true;
  if (u.angle === 'landmark_scandal') return true;
  return u.tone === 'somber' || u.tone === 'spooky' || u.toneSecondary === 'somber' || u.toneSecondary === 'spooky';
}

/**
 * Memorial class (humor layer, Nov 6, 2026; NARROWED to
 * the audited set, Erik's ruling Nov 7, 2026): the cut
 * that kills the humor layer for a WHOLE episode, not
 * just a slot's neighborhood (the episode-wide memorial
 * kill is YES). It began as a mechanical reading —
 * Protected register OR somber primary tone — and the
 * first real-bank smoke showed the cost: Mount Soledad
 * is Protected on every angle, so the NBSD commute (a
 * Soledad fixture) could never laugh, though only one
 * Soledad angle is a memorial telling. Erik ruled the
 * kill belongs to PSA Flight 182's class alone: tellings
 * whose SUBJECT is a real death event or a memorial
 * itself. That judgment cannot be read off tone/register
 * signals, so it is an AUDITED SET (memorial-classes.csv,
 * Nov 7, 2026 — every Protected and somber-primary row
 * read against its live telling), bundled as
 * src/data/routeMemorial and baked onto the unit by the
 * caller as `memorial`, beside protectedRegister. The
 * wider classes — Protected, somber/spooky in either
 * slot, scandal — keep suppressing their own neighborhood
 * via colorSuppressedFor; they no longer silence an
 * episode they merely pass through.
 */
export function memorialClassFor(u: LibraryUnit): boolean {
  return u.memorial === true;
}

/** The audio-key marker a Family-generated gap story is promoted under (backend.ingestRouteGapStory). */
export const GAP_FAMILY_MARKER = '-route-gap-fam-v1';
/** The audio-key marker every other generated gap story carries (pre-feature rows included). */
export const GAP_STANDARD_MARKER = '-route-gap-v1';
/** Kid-form generated gap story marker (Dec 14, 2026, ◆5). */
export const GAP_KID_MARKER = '-route-gap-kid-v1';
export function generatedKidForAudioPath(audioPath: string | null): boolean {
  return !!audioPath && audioPath.includes(GAP_KID_MARKER);
}

/**
 * The generated-rating stamp a shelf row carries, read off
 * its audio key — the one field that survives promotion, so
 * it is where the stamp lives. A generated row with no
 * family marker reads 'standard': pre-feature promotions
 * were generated under no rating at all, and the safe
 * direction for a Family build is to treat unvettable fixed
 * audio as Standard-stamped (gray), never as Family-clean.
 * Null = not a generated row.
 */
export function generatedRatingForAudioPath(audioPath: string | null): RouteAudience | null {
  if (!audioPath) return null;
  if (audioPath.includes(GAP_KID_MARKER)) return 'family';
  if (audioPath.includes(GAP_FAMILY_MARKER)) return 'family';
  if (audioPath.includes(GAP_STANDARD_MARKER)) return 'standard';
  return null;
}

/** Spoken English ≈ 150 wpm; a shelf story's duration estimate. */
export function estimateDurationSec(text: string | null, fallbackSec = 150): number {
  if (!text) return fallbackSec;
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  if (words === 0) return fallbackSec;
  return Math.max(20, Math.round((words / 150) * 60));
}

/**
 * Story-level heard keys (composer v3.1, Erik, Nov 4, 2026):
 * the route build's heard set, derived from the heard ledger's
 * own filed evidence. The ledger (heard_stories) stores no
 * (place, angle) key — each telling is filed under its label
 * with the telling's VERBATIM story text (backend.recordHeard).
 * A route-recorded telling files the unit's canonical
 * story_text, and a freeform shelf serve files the same
 * canonical text, so an exact text match identifies the one
 * (place, angle) story that was heard — and only that one. An
 * unheard angle of a heard place carries a different text and
 * stays selectable: the angle depth is what the shelf's three
 * angles are FOR. (The pre-v3.1 derivation keyed exclusion on
 * the place NAME — one telling killed the whole place — and
 * the v3 grader showed it starving repeat commutes: the
 * candidate window never widened no matter how deep the shelf
 * grew.) Units without text cannot be matched and are never
 * excluded by this derivation; ledger texts that match no unit
 * (live-generated freeform tellings) exclude nothing — a
 * generated telling is not any specific shelf story.
 */
export function heardKeysForStories(
  units: LibraryUnit[],
  heardStoryTexts: ReadonlySet<string>,
): Set<string> {
  const keys = new Set<string>();
  if (heardStoryTexts.size === 0) return keys;
  for (const u of units) {
    if (u.storyText !== null && heardStoryTexts.has(u.storyText)) keys.add(u.id);
  }
  return keys;
}

// ------------------------------------------------------------ composer v2: fairness, windows, fetch plan

/** Path-progress deciles the fairness rounds sweep (item 1). */
export const FAIRNESS_BUCKETS = 10;

export function progressBucket(progress: number): number {
  return Math.max(0, Math.min(FAIRNESS_BUCKETS - 1, Math.floor(progress * FAIRNESS_BUCKETS)));
}

/**
 * Angle-class preference at similar progress (item 3a): Erik's
 * lean-away direction — landmark/place stories first, corridor
 * narration last.
 */
export function angleClassRank(angle: string): number {
  return isCorridorClassAngle(angle) ? 1 : 0;
}

// ------------------------------------------------------------ composer v3: acts (commit B)

/** The opening act ends here; the climax act is the existing climax zone (CLIMAX_ZONE_START). */
export const ACT_OPENING_END = 0.15;

/**
 * Act index by drive progress (composer v3, Erik, Nov 3,
 * 2026): 0 = opening (the first ~15% of the drive), 1 = the
 * middle chapters (the decile structure the fetch already
 * sweeps), 2 = the climax act (the final third — the same
 * zone the climax rung reads). Acts structure the BASE rung
 * only; the thread and climax rungs keep their precedence.
 */
export function actIndexForProgress(progress: number): number {
  if (progress < ACT_OPENING_END) return 0;
  if (progress < CLIMAX_ZONE_START) return 1;
  return 2;
}

/** One act's line in a plan's acts summary (carried into the decisions record). */
export interface ActSummary {
  /** Story items seated in the act. */
  stories: number;
  landmark: number;
  corridor: number;
  /** A corridor-class candidate yielded to a stronger same-act candidate while this act was tiled. */
  floorSub: boolean;
}

export interface ActsSummary {
  opening: ActSummary;
  middle: ActSummary;
  climax: ActSummary;
}

/** Lead time before a story's anchor at which its release window opens. */
export const WINDOW_LEAD_SEC = 20;

export interface StoryWindow {
  release: number;
  expire: number;
}

/**
 * A story's release window, in path-progress units, on the plan's
 * uniform expected-time map (progress × drive duration = expected
 * seconds into the drive). The window opens WINDOW_LEAD_SEC of
 * expected travel before the anchor — the story starts just ahead
 * of its ground, the way a rider would point it out — and closes
 * once the driver is a full story-length of expected travel past
 * the anchor, when starting it would mean narrating ground a
 * whole story behind (the route form of told-late).
 */
export function storyWindow(anchorProgress: number, durationSec: number, driveDurSec: number): StoryWindow {
  const dur = Math.max(1, driveDurSec);
  return {
    release: Math.max(0, anchorProgress - WINDOW_LEAD_SEC / dur),
    expire: Math.min(1, anchorProgress + Math.max(1, durationSec) / dur),
  };
}

/** Elastic bridge bounds: never shorter than the phase-1 line, never a story in disguise. */
export const BRIDGE_MIN_SEC = 8;
export const BRIDGE_MAX_SEC = 90;

/**
 * The serial sounding model's pace safety factor (field fix
 * lane 2, Nov 5, 2026). Windows live in route PROGRESS; items
 * sound in sequence TIME; the two meet only through pace, and
 * real pace outruns the Routes average on freeway stretches —
 * the field drive's first stories burned roughly a quarter
 * again as much ground as the expected-time map allowed.
 * Doom judgments (below, and the composer's portal repair)
 * therefore evaluate a story's start at 1.25× the expected
 * pace: a placement that only works at exactly the predicted
 * pace is not a placement that works.
 */
export const SERIAL_PACE_SAFETY = 1.25;
/** The serial model's tissue estimates, seconds (the preview is ~45 s as authored since the Dec 30, 2026 situating open — welcome + whittle ahead of the standing promise beats; a post-lane-1 bridge is its facts at honest length; a reaction is a bank line). */
export const SERIAL_PREVIEW_EST_SEC = 45;
export const SERIAL_BRIDGE_EST_SEC = 20;
export const SERIAL_REACTION_EST_SEC = 5;
/** Portal share cap (item 4): portals ≤ ¼ of the plan's story items ⟺ portals ≤ geoStories / 3. */
export const PORTAL_CAP_DIVISOR = 3;

/**
 * Woven twins (field fix lane 4, Nov 5, 2026): a twin is the
 * ABOUT-register telling of a place+angle — its angle is the
 * source angle + '-woven-v1' (the tranche convention; tour.ts
 * keeps freeform off them by the same suffix). Portal seats
 * prefer the twin of the same place+angle when the pool
 * carries one: an off-route story should be told in the
 * register that does not pretend the driver is there. The
 * helpers are local to this module (tour's stay private to
 * freeform).
 */
export const WOVEN_TWIN_SUFFIX = '-woven-v1';

export function isWovenTwinAngle(angle: string): boolean {
  return angle.endsWith(WOVEN_TWIN_SUFFIX);
}

/** "placeKey|baseAngle" → the woven twin unit a pool carries for it, when it carries one. */
function wovenTwinsByBase(pool: LibraryUnit[]): Map<string, LibraryUnit> {
  const map = new Map<string, LibraryUnit>();
  for (const u of pool) {
    if (isWovenTwinAngle(u.angle)) {
      map.set(`${u.placeKey}|${u.angle.slice(0, -WOVEN_TWIN_SUFFIX.length)}`, u);
    }
  }
  return map;
}

/** True when a pool unit is a presence original whose woven twin stands in the same pool (the twin is the candidate). */
function shadowedByTwin(u: LibraryUnit, twins: Map<string, LibraryUnit>): boolean {
  return !isWovenTwinAngle(u.angle) && twins.has(`${u.placeKey}|${u.angle}`);
}

/**
 * Short cuts (Nov 12, 2026 — Erik's ruling: "density sets
 * the cut"). A short cut is the SAME story at a second
 * length: a library row whose angle is the base angle +
 * ' (short cut)' (the producing program's convention;
 * src/data/shortCuts carries the bundled pair map). The
 * dimension is orthogonal to woven twins — a different
 * register is a different telling, but a different LENGTH
 * is the same telling, which is why the rules differ from
 * the woven ones at every point:
 *
 *  - Seating order NEVER reads length. Erik rejected a
 *    pace bias (reaching for shorter stories would exhaust
 *    the short pool and demote the better long stories);
 *    who gets picked is exactly the pre-feature order.
 *  - The VERSION is assigned per seat, after seating, by
 *    LOCAL DENSITY at the seat: dense forward supply →
 *    the short cut (more stories per route); a genuinely
 *    large forward gap / thin supply → the FULL version
 *    (depth covers distance — long stories are the
 *    dead-space instrument).
 *  - Keystone seats (climax, destination ground, an
 *    anchored thread's cast) always play FULL.
 *  - A twin row is never a candidate: it is version
 *    material for its base, reached only through the base's
 *    seat (partitionRoutePools excludes it; see below).
 *  - Hearing either version marks the STORY heard (App-side
 *    expansion over the pair map, expandShortCutHeard).
 */
export const SHORT_CUT_SUFFIX = ' (short cut)';

export function isShortCutAngle(angle: string): boolean {
  return angle.endsWith(SHORT_CUT_SUFFIX);
}

/**
 * Corridor multiplicity (Nov 25, 2026): a segment's second
 * distinct telling rides the shelf under the SAME place_key
 * with angle 'corridor-<n>' ('corridor-2' first). Corridor
 * class membership is the FAMILY, not the single base angle —
 * angle-class rank, the lifetime telling cap, stretch
 * retirement, thread and pin rules all read this predicate,
 * so a numbered telling is corridor narration in every rule
 * that governs corridor narration. (Short cuts of a family
 * member — 'corridor-2 (short cut)' — are versions, not
 * members: partition excludes them before any class test,
 * exactly like the base's own twin.)
 */
export function isCorridorAngle(angle: string): boolean {
  return angle === 'corridor' || /^corridor-\d+$/.test(angle);
}

/**
 * Corridor CLASS (Dec 14, 2026 — kid tranche): the adult
 * corridor family plus 'corridor_kids', the kid corridor
 * telling under the same segment/junction place_key. Class
 * membership is what angle-class rank, the act quality floor,
 * the lifetime telling cap, span dedupe, the presence wall
 * and the acts summary read — a kid corridor telling is
 * corridor narration in every one of those rules, preferred
 * at the corridor seat only through the kid rank term under
 * the Kids preset. isCorridorAngle itself stays the adult
 * family (the freeform lane's deal order reads its own copy;
 * kid rows never deal there).
 */
export function isCorridorClassAngle(angle: string): boolean {
  return isCorridorAngle(angle) || angle === 'corridor_kids';
}

/** "placeKey|baseAngle" → the short-cut unit a pool carries for it, when it carries one. */
function shortCutTwinsByBase(pool: LibraryUnit[]): Map<string, LibraryUnit> {
  const map = new Map<string, LibraryUnit>();
  for (const u of pool) {
    if (isShortCutAngle(u.angle)) {
      map.set(`${u.placeKey}|${u.angle.slice(0, -SHORT_CUT_SUFFIX.length)}`, u);
    }
  }
  return map;
}

/**
 * The canonical (base) form of a unit id: a short cut's id
 * resolves to its base story's id. After a version swap,
 * EVERY id-keyed lookup that was computed pre-swap (the
 * settle doom set, thread membership, the climax id) must
 * key on this form — a twin must never look like a
 * different story to the promise machinery (a miss reopens
 * the Nov 12 Kate Sessions defect: a bridge naming a story
 * the episode then drops).
 */
export function canonicalStoryId(id: string): string {
  const cut = id.lastIndexOf('|');
  if (cut === -1) return id;
  return isShortCutAngle(id.slice(cut + 1)) ? id.slice(0, id.length - SHORT_CUT_SUFFIX.length) : id;
}

/**
 * Dense-supply line for the version verdict: canonical
 * stories in the seat's progress decile at or above this
 * count make the ground dense (≈ one story per ~2.5 min on
 * a 100-min drive — dense by the shelf's own tiling
 * standards, where the sweep seats at most one story per
 * bucket per round).
 */
export const SHORT_CUT_DENSE_MIN = 4;

/**
 * The sparse line for the version verdict: a forward gap at
 * or above this many seconds vetoes the short cut whatever
 * the supply says — the seat's road ahead is dead space and
 * the full version is the instrument that covers it. This
 * IS routeGapFill's GAP_THRESHOLD_SEC (the Coverage
 * Guarantee's standing dead-stretch constant), mirrored
 * across the seam the way this codebase mirrors shared
 * geometry (routeGapFill imports this module, so the
 * constant cannot ride the other way).
 */
export const SHORT_CUT_SPARSE_GAP_SEC = 180;

/** Freeform's dense line: canonical library stories inside the serve radius (tour.ts). */
export const SHORT_CUT_DENSE_FREEFORM_MIN = 6;

/**
 * The version verdict for one seat (Erik's rule, Nov 12,
 * 2026): SHORT iff the seat is not a keystone, the local
 * forward supply is dense, AND no genuinely large forward
 * gap follows the seat. The two terms guard each other's
 * failure: supply alone misfires at a decile boundary (a
 * seat at the end of a dense decile with empty road ahead
 * would cut short and then leave silence); gap alone
 * misfires in uniformly medium supply (no single 180 s
 * hole, but five stories queued in the next two minutes).
 */
export function shortCutVerdict(args: {
  keystone: boolean;
  forwardSupply: number;
  forwardGapSec: number;
}): boolean {
  return (
    !args.keystone &&
    args.forwardSupply >= SHORT_CUT_DENSE_MIN &&
    args.forwardGapSec < SHORT_CUT_SPARSE_GAP_SEC
  );
}

/**
 * The unit a short serve actually plays, built from the
 * twin row with three inheritances from its base:
 *  - DURATION: the production ledger's MEASURED seconds
 *    (src/data/shortCuts), never the text estimate and
 *    never the 55–90 s design target — the shipped twins
 *    measure 37.0–100.7 s, and window math must price the
 *    audio that exists. (A twin outside the bundled map —
 *    harness fixtures — keeps its own durationSec.)
 *  - REGISTER: protectedRegister / memorial are properties
 *    of the STORY, not the length. The twin row bakes with
 *    default flags (it has no presence/memorial entry of
 *    its own), so without this inheritance a memorial story
 *    served short would lose its post-memorial silence and
 *    its humor-kill contribution, and a Protected story
 *    served short would look color-safe downstream.
 *  - wovenEligible: false — a short cut is its base's other
 *    length, never woven material in its own right.
 */
export function servedShortCutUnit(base: LibraryUnit, twin: LibraryUnit): LibraryUnit {
  return {
    ...twin,
    durationSec: SHORT_CUT_DURATION_SEC[twin.id] ?? twin.durationSec,
    protectedRegister: base.protectedRegister,
    memorial: base.memorial,
    wovenEligible: false,
  };
}

/**
 * Corridor membership radii (fetch order + composer partition
 * + guarantee fill all read these, so the three never drift):
 * the path radius for corridor rows and every non-landmark
 * angle; the widened path radius for landmark-class rows
 * (Nov 4, 2026, addendum B — doubled from the standing
 * 1.5 km); and the destination circle, which stays at the
 * standing radius for every class.
 */
export const CORRIDOR_PATH_RADIUS_M = 1500;
export const LANDMARK_PATH_RADIUS_M = 3000;
export const DESTINATION_RADIUS_M = 1500;

/**
 * Corridor lifetime cap (Nov 4, 2026, addendum B): a corridor
 * stretch may be told at most this many times EVER, across
 * all its angles, counted from the cross-day heard ledger.
 * At the cap its corridor rows retire from route candidacy.
 * Route-side predicate only — the ledger and freeform's
 * corridor use are unchanged.
 */
export const CORRIDOR_TELLING_CAP = 3;

/** Departure row-read bounds (item 1 + item 4): see selectFetchCandidates. */
export const FETCH_GEO_LIMIT = 120;
export const FETCH_PORTAL_LIMIT = 30;

/**
 * Heard-aware fetch bounds (composer v3.1, commit B): the
 * fetch no longer stops at a fixed row count — it reads until
 * each progress decile holds this many UNHEARD candidates
 * (12 × 10 deciles = 120, exactly the old geo cap on a fresh
 * shelf: no gratuitous over-fetch), or the hard read ceiling
 * binds. The ceiling is 3.75× the old cap: the v3 grader's
 * cliff showed a repeat commuter's window holding ~150 rows
 * of which nearly all are heard, so refilling 120 unheard
 * slots must reach several times deeper into the fair order;
 * 450 bounds that reach while keeping the worst case a
 * bounded, chunk-parallel set of small index reads. Portals
 * mirror the shape at their scale: the old 30 cap as the
 * unheard target, twice that as the read ceiling.
 */
export const FETCH_UNHEARD_PER_DECILE = 12;
export const FETCH_GEO_READ_CEILING = 450;
export const FETCH_PORTAL_UNHEARD_TARGET = 30;
export const FETCH_PORTAL_READ_CEILING = 60;

export interface FetchIndexEntry {
  place_key: string;
  angle: string;
  lat: number;
  lng: number;
}

const FETCH_EXCLUDED_ANGLES = new Set(['neighborhood_intro_greet', 'filler', 'filler_hosted', ...KID_POOL_ANGLES]);

/**
 * The departure fetch ORDER (composer v2 fairness; the
 * ordering half of the fetch plan, split out in v3.1): every
 * candidate the build may read, in the order it should read
 * them. Pure given a tags lookup, so the harness proves the
 * fairness on synthetic shelves.
 *
 * Geographic candidates (story angles + plain intros inside
 * the corridor radius) are ordered FAIRLY — round-robin
 * across path-progress deciles — so a dense route start
 * cannot crowd out the back half of the drive the way the
 * phase-1 first-60 cap did. Portal candidates (story angles
 * OUTSIDE the corridor) are ranked by topic overlap with the
 * geographic pool's topics plus any user-chosen topics; at
 * least one shared topic is required.
 *
 * The radius is class-aware (Nov 4, 2026, addendum B):
 * landmark-class entries are geographic out to
 * LANDMARK_PATH_RADIUS_M of the path — a landmark the driver
 * keeps passing should be candidated as route material —
 * while corridor rows and every other angle stay bound to
 * CORRIDOR_PATH_RADIUS_M (a corridor row is about the road
 * itself). The destination circle stays DESTINATION_RADIUS_M
 * for every class: destination proximity is a different claim
 * than passing something along the way.
 *
 * Uncapped: how much of each order actually gets read is the
 * heard-aware driver's decision (fetchHeardAwareCandidates);
 * selectFetchCandidates below keeps the original bounded
 * prefix for callers that want the v2 behavior.
 */
export function orderFetchCandidates(
  entries: FetchIndexEntry[],
  path: GeoPoint[],
  destination: GeoPoint,
  tagsOf: (placeKey: string, angle: string) => { topics: string[] },
  opts: { userTopics?: string[]; kidsInBack?: boolean } = {},
): { geo: FetchIndexEntry[]; portals: FetchIndexEntry[] } {
  const near = (e: FetchIndexEntry) =>
    haversineM({ lat: e.lat, lng: e.lng }, destination) <= DESTINATION_RADIUS_M ||
    distanceToPathM({ lat: e.lat, lng: e.lng }, path) <=
      (e.angle.startsWith('landmark') ? LANDMARK_PATH_RADIUS_M : CORRIDOR_PATH_RADIUS_M);
  const geo: { e: FetchIndexEntry; p: number }[] = [];
  const offPath: FetchIndexEntry[] = [];
  for (const e of entries) {
    if (FETCH_EXCLUDED_ANGLES.has(e.angle)) continue;
    // Kid tranche (Dec 14, 2026): kid rows are fetched ONLY
    // when the kid gate is open (Kids preset + Family
    // audience — kidAngles.kidGateOpen, judged by the caller).
    // Gate closed, they leave the fetch order entirely, so a
    // non-Kids build's reads and composition are exactly the
    // pre-tranche build's even with kid rows on the shelf.
    // Gate open, a kid row is geographic material at its own
    // ground only — never a portal candidate off its ground.
    if (isKidAngle(e.angle)) {
      if (opts.kidsInBack === true && near(e)) {
        geo.push({ e, p: progressAlongPath({ lat: e.lat, lng: e.lng }, path) });
      }
      continue;
    }
    if (near(e)) geo.push({ e, p: progressAlongPath({ lat: e.lat, lng: e.lng }, path) });
    else if (e.angle !== 'neighborhood_intro') offPath.push(e);
  }
  const buckets = new Map<number, { e: FetchIndexEntry; p: number }[]>();
  for (const g of geo) {
    const b = progressBucket(g.p);
    const list = buckets.get(b) ?? [];
    list.push(g);
    buckets.set(b, list);
  }
  for (const list of buckets.values())
    list.sort(
      (a, b) =>
        // Kid rows read first in their decile (gate open only —
        // they are absent otherwise): the preset's point is the
        // kid tellings, and the heard-aware caps must not spend
        // the decile's reads before reaching them.
        (isKidAngle(a.e.angle) ? 0 : 1) - (isKidAngle(b.e.angle) ? 0 : 1) ||
        houseRankForPlaceKey(a.e.place_key, tagsOf(a.e.place_key, a.e.angle).topics) -
          houseRankForPlaceKey(b.e.place_key, tagsOf(b.e.place_key, b.e.angle).topics) ||
        a.p - b.p,
    );
  const ordered: FetchIndexEntry[] = [];
  for (let round = 0; ; round++) {
    let took = false;
    for (let b = 0; b < FAIRNESS_BUCKETS; b++) {
      const cand = buckets.get(b)?.[round];
      if (cand) {
        ordered.push(cand.e);
        took = true;
      }
    }
    if (!took) break;
  }
  const seedTopics = new Set<string>(opts.userTopics ?? []);
  for (const g of geo) for (const t of tagsOf(g.e.place_key, g.e.angle).topics) seedTopics.add(t);
  const portals = offPath
    .map(e => ({
      e,
      shared: tagsOf(e.place_key, e.angle).topics.filter(t => seedTopics.has(t)).length,
      d: distanceToPathM({ lat: e.lat, lng: e.lng }, path),
    }))
    .filter(c => c.shared >= 1)
    .sort(
      (a, b) =>
        b.shared - a.shared ||
        houseRankForPlaceKey(a.e.place_key, tagsOf(a.e.place_key, a.e.angle).topics) -
          houseRankForPlaceKey(b.e.place_key, tagsOf(b.e.place_key, b.e.angle).topics) ||
        a.d - b.d,
    )
    .map(c => c.e);
  return { geo: ordered, portals };
}

/**
 * The bounded fetch plan (composer v2): the first ≤120
 * geographic + ≤30 portal entries of the fetch order. Kept
 * as the fixed-cap selector; the App's route build reads
 * through the heard-aware driver instead (v3.1, commit B).
 */
export function selectFetchCandidates(
  entries: FetchIndexEntry[],
  path: GeoPoint[],
  destination: GeoPoint,
  tagsOf: (placeKey: string, angle: string) => { topics: string[] },
  opts: { geoLimit?: number; portalLimit?: number; userTopics?: string[]; kidsInBack?: boolean } = {},
): FetchIndexEntry[] {
  const { geo, portals } = orderFetchCandidates(entries, path, destination, tagsOf, opts);
  return [
    ...geo.slice(0, opts.geoLimit ?? FETCH_GEO_LIMIT),
    ...portals.slice(0, opts.portalLimit ?? FETCH_PORTAL_LIMIT),
  ];
}

/** Read accounting for one departure fetch (filed on route_plan_started). */
export interface FetchReadStats {
  /** Row reads performed (geo + portal). */
  reads: number;
  geoReads: number;
  portalReads: number;
  /** Unheard candidates the fetch put in hand (geo + portal). */
  unheard: number;
  geoUnheard: number;
  portalUnheard: number;
  /** Unheard geo candidates per progress decile (FAIRNESS_BUCKETS long). */
  decileUnheard: number[];
  /** True when a read ceiling stopped the fetch while a decile (or the portal pool) still needed depth. */
  ceilingHit: boolean;
  /**
   * The member fetch (the member-fetch lever, Nov 4, 2026):
   * the ONE bounded fetch a build runs when the composed
   * plan's thread cannot seat its members from the departure
   * fetch's candidates (plan.wovenMembersSeeking). Filed by
   * the caller alongside this record — the departure fetch's
   * own counts above never include it, so the window's
   * accounting stays comparable to the pre-lever baselines.
   * Absent (or null) when no member fetch ran.
   */
  memberFetch?: { topic: string; reads: number; candidates: number } | null;
}

/**
 * The heard-aware departure fetch (composer v3.1, commit B):
 * walk the fetch order in parallel chunks, classifying each
 * read row heard/unheard by its filed story text (the same
 * predicate as heardKeysForStories), and CONTINUE past the
 * old fixed caps until every progress decile holds
 * perDecileTarget unheard candidates — or a hard read
 * ceiling binds. A decile whose target is met stops
 * consuming reads: its later entries are skipped unread, so
 * a fresh shelf stops at exactly the old caps' worth of
 * reads (120 geo + 30 portal) and only a heard-saturated
 * window reads deeper. Heard rows are returned too — the
 * composer partitions them out and the preview's
 * previously-heard nod is drawn from them, exactly as when
 * every read row was handed over.
 *
 * Deterministic: same order + same row results + same heard
 * set → same reads, same candidate set, same stats (chunk
 * boundaries never change membership, only batching). The
 * row reader is injected, so the harness and grader drive
 * this with synthetic shelves and zero live calls.
 *
 * Latency: reads run in parallel chunks of chunkSize
 * (default 12, the App's standing chunk). A fresh shelf
 * costs ~13 chunk round-trips, as before; the absolute
 * worst case (450 geo + 60 portal) is ~43 — a few extra
 * seconds at departure on a maximally heard-saturated
 * route, paid only by the commuter who needs the depth.
 */
export async function fetchHeardAwareCandidates<R>(args: {
  geoOrder: FetchIndexEntry[];
  portalOrder: FetchIndexEntry[];
  path: GeoPoint[];
  readRow: (entry: FetchIndexEntry) => Promise<R | null>;
  rowText: (row: R) => string | null;
  heardTexts: ReadonlySet<string>;
  perDecileTarget?: number;
  geoCeiling?: number;
  portalTarget?: number;
  portalCeiling?: number;
  chunkSize?: number;
}): Promise<{
  geo: { entry: FetchIndexEntry; row: R }[];
  portals: { entry: FetchIndexEntry; row: R }[];
  stats: FetchReadStats;
}> {
  const perDecileTarget = args.perDecileTarget ?? FETCH_UNHEARD_PER_DECILE;
  const geoCeiling = args.geoCeiling ?? FETCH_GEO_READ_CEILING;
  const portalTarget = args.portalTarget ?? FETCH_PORTAL_UNHEARD_TARGET;
  const portalCeiling = args.portalCeiling ?? FETCH_PORTAL_READ_CEILING;
  const chunkSize = Math.max(1, args.chunkSize ?? 12);
  const decileOf = (e: FetchIndexEntry): number =>
    progressBucket(progressAlongPath({ lat: e.lat, lng: e.lng }, args.path));
  const isHeard = (row: R): boolean => {
    const t = args.rowText(row);
    return t !== null && args.heardTexts.has(t);
  };

  const decileUnheard = new Array<number>(FAIRNESS_BUCKETS).fill(0);
  const decileRemaining = new Array<number>(FAIRNESS_BUCKETS).fill(0);
  for (const e of args.geoOrder) decileRemaining[decileOf(e)] += 1;
  const geoNeedy = (): boolean =>
    decileUnheard.some((n, b) => n < perDecileTarget && decileRemaining[b] > 0);
  const geoNeedTotal = (): number =>
    decileUnheard.reduce((s, n, b) => s + (decileRemaining[b] > 0 ? Math.max(0, perDecileTarget - n) : 0), 0);

  const geo: { entry: FetchIndexEntry; row: R }[] = [];
  let geoReads = 0;
  let cursor = 0;
  while (geoReads < geoCeiling && geoNeedy()) {
    // The next chunk: upcoming entries whose decile still
    // needs unheard depth, capped by the remaining need and
    // the remaining ceiling. Entries in satisfied deciles
    // are passed over unread.
    const want = Math.min(chunkSize, geoNeedTotal(), geoCeiling - geoReads);
    const chunk: FetchIndexEntry[] = [];
    while (cursor < args.geoOrder.length && chunk.length < want) {
      const e = args.geoOrder[cursor];
      cursor += 1;
      const b = decileOf(e);
      decileRemaining[b] -= 1;
      if (decileUnheard[b] >= perDecileTarget) continue;
      chunk.push(e);
    }
    if (chunk.length === 0) break;
    const rows = await Promise.all(chunk.map(e => args.readRow(e)));
    geoReads += chunk.length;
    for (let i = 0; i < chunk.length; i++) {
      const row = rows[i];
      if (row === null) continue;
      geo.push({ entry: chunk[i], row });
      if (!isHeard(row)) decileUnheard[decileOf(chunk[i])] += 1;
    }
  }
  const geoCeilingHit = geoReads >= geoCeiling && geoNeedy();

  const portals: { entry: FetchIndexEntry; row: R }[] = [];
  let portalReads = 0;
  let portalUnheard = 0;
  let pCursor = 0;
  while (portalReads < portalCeiling && portalUnheard < portalTarget && pCursor < args.portalOrder.length) {
    const want = Math.min(chunkSize, portalTarget - portalUnheard, portalCeiling - portalReads);
    const chunk = args.portalOrder.slice(pCursor, pCursor + want);
    pCursor += chunk.length;
    if (chunk.length === 0) break;
    const rows = await Promise.all(chunk.map(e => args.readRow(e)));
    portalReads += chunk.length;
    for (let i = 0; i < chunk.length; i++) {
      const row = rows[i];
      if (row === null) continue;
      portals.push({ entry: chunk[i], row });
      if (!isHeard(row)) portalUnheard += 1;
    }
  }
  const portalCeilingHit =
    portalReads >= portalCeiling && portalUnheard < portalTarget && pCursor < args.portalOrder.length;

  const geoUnheard = decileUnheard.reduce((s, n) => s + n, 0);
  return {
    geo,
    portals,
    stats: {
      reads: geoReads + portalReads,
      geoReads,
      portalReads,
      unheard: geoUnheard + portalUnheard,
      geoUnheard,
      portalUnheard,
      decileUnheard,
      ceilingHit: geoCeilingHit || portalCeilingHit,
    },
  };
}

// ------------------------------------------------------------ the member-fetch lever (Nov 4, 2026)

/**
 * Read cap for the ONE bounded member fetch: the climax
 * precedent spends ≤12 reads to surface ONE portal-climax
 * candidate; seating needs WOVEN_MEMBER_CAP (4) members plus
 * alternates, and a read row can still be discarded at the
 * door (heard at story level, a place collision at seating),
 * so the fetch reads toward MEMBER_FETCH_TARGET survivors
 * and never past twice the climax cap. The reads run in the
 * heard-aware driver's chunk size (12), stopping early once
 * the target is in hand.
 */
export const MEMBER_FETCH_READ_CAP = 24;
/** Seatable survivors the member fetch stops at: the 4 seats plus an alternate per seat (gap-fit and place collisions spend them). */
export const MEMBER_FETCH_TARGET = 8;

/**
 * The member fetch's sizing for a given seat need (Nov 4,
 * 2026 — generalized for thread-carried episodes): survivors
 * targeted at twice the seats (a seat plus an alternate —
 * gap-fit and place collisions spend the alternates), reads
 * capped at three times the target (the lever battery's
 * yield: roughly half the reads are spent on rows discarded
 * at the door — heard tellings the index cannot pre-filter,
 * place collisions). At the standing 4 seats this reproduces
 * the lever's constants exactly (target 8, cap 24); at the
 * thread-carried 8 seats it scales proportionally (target
 * 16, cap 48) — still ONE fetch, still bounded, still only
 * when a thread exists and local candidacy is insufficient.
 */
export function memberFetchSizing(seats: number): { readCap: number; target: number } {
  const target = seats * 2;
  return { readCap: target * 3, target };
}

/**
 * The member-fetch predicate, shared by the index counter
 * below and the fetch itself: a unit can only ever seat as
 * a woven member when it is landmark-class, woven-eligible,
 * and OFF this route's corridor — the same geometry the
 * seating pass enforces (seatWovenMembers' inCorridor: the
 * destination circle, else the landmark path radius).
 */
function isMemberGround(
  e: FetchIndexEntry,
  path: GeoPoint[],
  destination: GeoPoint,
): boolean {
  return (
    haversineM({ lat: e.lat, lng: e.lng }, destination) > DESTINATION_RADIUS_M &&
    distanceToPathM({ lat: e.lat, lng: e.lng }, path) > LANDMARK_PATH_RADIUS_M
  );
}

/**
 * Index-level thread support (the member-fetch lever): per
 * topic, how much seatable woven depth the county index
 * holds BEYOND the units already in hand — landmark-class,
 * woven-eligible, unheard (by unit id, as far as the caller
 * can know it), off-corridor entries whose id is not in
 * `fetchedIds`. The caller recomputes this before EVERY
 * compose of a build with the build's growing fetched set
 * (departure fetch ∪ climax fetch ∪ member fetch), so a
 * unit is never counted twice: once a row is in hand it is
 * real candidacy (the composer's pool, or memberUnits), not
 * index promise.
 *
 * Heard, honestly: the route heard set names tellings among
 * the units the build has READ (the ledger files story
 * texts, not index ids), so a heard telling the build never
 * fetched cannot be excluded here — support is an upper
 * bound by exactly that much. The member fetch enforces
 * true story-level heard exclusion when it reads the rows,
 * and seating re-verifies: detection may fire on the
 * promise, but only survivors ever seat.
 */
export function wovenIndexSupportByTopic(
  entries: FetchIndexEntry[],
  path: GeoPoint[],
  destination: GeoPoint,
  tagsOf: (placeKey: string, angle: string) => { topics: string[] },
  eligibleOf: (placeKey: string, angle: string) => boolean,
  opts: { fetchedIds: ReadonlySet<string>; heardIds: ReadonlySet<string> },
): Map<string, number> {
  const support = new Map<string, number>();
  for (const e of entries) {
    if (!e.angle.startsWith('landmark')) continue;
    // Kid rows are ground material only — never woven support
    // (a member seats OFF its ground), whatever a presence
    // regen stamps them.
    if (isKidAngle(e.angle)) continue;
    const id = `${e.place_key}|${e.angle}`;
    if (opts.fetchedIds.has(id) || opts.heardIds.has(id)) continue;
    if (!eligibleOf(e.place_key, e.angle)) continue;
    if (!isMemberGround(e, path, destination)) continue;
    for (const t of tagsOf(e.place_key, e.angle).topics) {
      support.set(t, (support.get(t) ?? 0) + 1);
    }
  }
  return support;
}

/**
 * The member fetch's read list: index entries that could
 * seat as members of the given thread — landmark-class,
 * woven-eligible, carrying the topic, not already in hand,
 * off the corridor — in index order (the climax fetch's
 * plain-slice discipline), capped at MEMBER_FETCH_READ_CAP.
 * Heard is NOT filtered here: an index entry carries no
 * story text, so heard exclusion happens when the caller
 * reads the rows — the reads are spent either way and the
 * fetch's telemetry counts them.
 */
export function selectMemberFetchEntries(
  entries: FetchIndexEntry[],
  args: {
    topic: string;
    fetchedIds: ReadonlySet<string>;
    path: GeoPoint[];
    destination: GeoPoint;
    tagsOf: (placeKey: string, angle: string) => { topics: string[] };
    eligibleOf: (placeKey: string, angle: string) => boolean;
    cap?: number;
  },
): FetchIndexEntry[] {
  const cap = args.cap ?? MEMBER_FETCH_READ_CAP;
  const out: FetchIndexEntry[] = [];
  for (const e of entries) {
    if (out.length >= cap) break;
    if (!e.angle.startsWith('landmark')) continue;
    if (isKidAngle(e.angle)) continue; // kid rows never seat as members (above)

    if (args.fetchedIds.has(`${e.place_key}|${e.angle}`)) continue;
    if (!args.eligibleOf(e.place_key, e.angle)) continue;
    if (!args.tagsOf(e.place_key, e.angle).topics.includes(args.topic)) continue;
    if (!isMemberGround(e, args.path, args.destination)) continue;
    out.push(e);
  }
  return out;
}

export type PlanItemKind =
  | 'preview'
  | 'story'
  | 'bridge'
  | 'reaction'
  | 'filler'
  | 'signoff'
  | 'handoff'
  | 'silence';

export interface PlanItem {
  kind: PlanItemKind;
  /** Story unit id, or a synthetic id for bridges/reactions. */
  id: string;
  label: string;
  durationSec: number;
  /** For stories: the unit. For bridges: the pair it joins. */
  unit?: LibraryUnit;
  prevUnitId?: string;
  nextUnitId?: string;
  /** Bridge text (pair-specific, composed at plan time). */
  text?: string;
  /**
   * Who speaks this tissue (narration seam): absent =
   * Miles solo. 'color-puck' marks a Color Puck piece — the
   * SAME Puck voice under the color prompt (routeColor) —
   * set by the colorize pass on the reaction-slot, aside,
   * and closeout pieces it authors. Episode capture files it
   * per item; nothing in playback branches on it (the text
   * carries the persona, the voice is one voice).
   */
  voice?: NarrationVoice;
  /**
   * Color pieces only: the story item this piece riffs on —
   * the story that JUST sounded before it. The runner's feed
   * gate reads it as a dependency: if that story dropped
   * stale, was suppressed, or settled unplayed, the color
   * piece dies with it, exactly as a doomed story's lead-in
   * bridge dies (drop coherence's discipline, applied to
   * color). Absent on every non-color item.
   */
  colorForId?: string;
  /**
   * Duo pieces only (v16.2 Slice 9, Nov 17, 2026): this tissue
   * item is spoken by EARL, the second chair — the runner
   * renders it through the Earl synth seam (Algenib + the
   * brisk director's-notes format) instead of Miles' synth,
   * and a failed or verification-rejected render drops it
   * silently (skip-fallback). `role` names the seam it
   * occupies; `memberId` ties a member's beats to their story.
   * Absent on every non-duo item. Miles' own intro lines of
   * the standing two-host open carry no marker — they are
   * ordinary Miles tissue.
   */
  duo?: { speaker: 'earl'; role: 'intro' | 'setup' | 'turn' | 'verdict' | 'bridge-beat'; memberId?: string };
  /**
   * Duo dependency (Slice 9): the story/bridge item id this
   * Earl beat rides on — the colorForId treatment, mirrored:
   * if that item dropped stale, failed its render, or settled
   * unplayed, the beat dies with it (die-with-the-story,
   * design §4.7). The beat may sound only once its anchor has
   * sounded or is sounding now. Absent on setups (they sound
   * BEFORE their member) and on the intro.
   */
  duoForId?: string;
  /**
   * Woven members only (Slice 9): the member's composed duo
   * script — speaker-tagged segments whose Miles segments are
   * the shelf text verbatim (duo.ts composeDuoScript). Filed
   * into the episode capture so a duo episode reads as a
   * transcript; playback never branches on it.
   */
  duoScript?: import('./duo').DuoScript;
  /**
   * Duo split playback (v16.2 Slice 9.5, Nov 18, 2026): the
   * audible range of this item's shelf file, in seconds —
   * part 1 of a split woven member sounds [0, split) and
   * part 2 sounds [split, end), so Earl's turn beat lands
   * mid-story at the scripted seam. The file itself is never
   * touched: the runner hands the range to the Player, which
   * seeks and ends the item inside the SAME bucket audio
   * (offset playback — Miles' audio stays byte-identical).
   * Absent on every unsplit item.
   */
  audioRange?: { startSec: number; endSec?: number };
  /**
   * Duo split membership (Slice 9.5): parts 1 and 2 of one
   * split woven member. Part 1 keeps the member's own item
   * id (every id-keyed reference — bridges, gates, capture —
   * already names it); part 2 rides `${memberId}#p2`. The
   * runner reads the pair as ONE story: part 1's settle is
   * gate plumbing only (the story's heard/profile/boundary
   * semantics fire at part 2's settle, on the joined
   * outcome), and part 2 dies silently if part 1 died.
   * Absent on every unsplit item.
   */
  duoPart?: { memberId: string; part: 1 | 2; splitSec: number };
  /**
   * Humor pieces only (Unfiltered, Nov 6, 2026): this color
   * piece was DRAWN FROM THE BANK, not generated — the one
   * distinction the capture, the cooldown, and the audit
   * trail all key on. Generated Color Puck pieces never
   * carry it: humor comes only from reviewed text.
   */
  humor?: boolean;
  /** Humor pieces only: the bank line's stable id (data/humorBank) this piece speaks. */
  humorBankId?: string;
  /** False when its plan-time render failed → skip-fallback drops it. */
  ready: boolean;
  /**
   * Background render (Dec 10, 2026): this tissue piece was
   * rendered server-side before departure (route-render Edge
   * Function) and its audio lives at this bucket URL. The
   * runner's toAudibleItem resolves it ahead of synthesis —
   * the third audible source beside shelf URL and live synth.
   * Absent on every piece the server never rendered.
   */
  preRenderedUrl?: string;
  /**
   * Background render: the server marked this piece failed
   * after its attempt cap. The runner drops it exactly as a
   * failed on-device render drops (skip-fallback) — it does
   * NOT re-synthesize on device, so a server verdict is final
   * for the episode. Bridge seam fallback still applies.
   */
  preRenderFailed?: boolean;
  /**
   * Planned silence only (Nov 11, 2026): the named seam the
   * composer seated this beat at ('post-climax', 'post-memorial',
   * 'corridor'). The runner files it on the planned_silence
   * telemetry record. Absent on every other kind.
   */
  seam?: string;
  /** Stories: the unit's progress along the path (its anchor). */
  anchorProgress?: number;
  /**
   * Stories: the release window in progress units — the runner
   * may start the story once the driver's progress reaches
   * releaseProgress, and drops it stale past expireProgress.
   * Absent on bridges/reactions/fillers and on portal stories
   * (a portal releases right after its parent, by plan order).
   */
  releaseProgress?: number;
  expireProgress?: number;
  /** The plan's climax (addendum 4 + consolidation §4): the winner, marked in every mode. */
  climax?: boolean;
  /**
   * On This Day (Dec 5, 2026): this story item is a keyed
   * anniversary telling serving on its own date. `role`
   * 'story' = it holds an ordinary story seat at its own
   * ground (the GPS-triggered shape); 'filler' = it rides
   * the silence-filler seat (shape (a)) — leftover room
   * only, and excluded from the coverage accounting, so it
   * never closes a coverage gap. `named` = the serve is
   * named ("on this day…") under the loudness policy
   * (onThisDay.ts: ON_THIS_DAY_LOUDNESS — named at the
   * ground, quiet in the filler seat). Absent on every
   * undated item and on every dated item serving on any
   * other day. `bank` (Dec 6, 2026) marks the day-bank
   * filler seat's serve (role 'filler', named: true —
   * the bank's serve is named by the telling's own
   * framing, Erik's direction; the place-key loudness
   * policy is untouched).
   */
  onThisDay?: { year: number; label: string; named: boolean; role: 'story' | 'filler'; bank?: boolean };
  /** Non-location kid-pool seat (Dec 14, 2026): windowless filler, heard-recorded, never coverage. */
  kidPool?: boolean;
  kidKind?: KidPoolKind;
  /**
   * The off-route portal climax (consolidation §4): a story
   * from anywhere in the county that won the climax slot
   * outright. Windowless by design — it releases by sequence
   * position in the final stretch, is exempt from the corridor
   * test and from anchor stale-drop, and never consumes the
   * portal-hop budget below.
   */
  portalClimax?: boolean;
  /** Portal hop (item 4): an off-corridor story tied by topic to a chosen story. */
  portal?: boolean;
  /** For a portal item: the chosen story unit id it hangs off. */
  portalParentId?: string;
  /**
   * Woven member (Nov 4, 2026): an off-route, woven-eligible
   * story seated into a silent gap as a member of the plan's
   * through-line (seatWovenMembers). Windowless like a portal
   * — it releases by plan order — and never the climax, with
   * ONE exception: the thread-carried designation, where the
   * strongest member holds the climax position and carries
   * climax: true alongside this flag.
   */
  woven?: boolean;
  /**
   * Woven members only (road anchoring, Nov 20, 2026): the
   * member's two-axis anchoring price at seating time —
   * lateral metres to the route, along-track metres behind
   * the origin / past the destination, and the combined
   * factor that priced its seat. Filed on the item so the
   * episode capture carries it (design §3: the cost curves
   * tune from field episodes, and a demoted story leaves a
   * diagnosable trace). Absent on every non-member item.
   */
  anchorCost?: { lateralM: number; behindM: number; beyondM: number; factor: number };
  /**
   * Woven members only (road anchoring §1.5, Nov 20, 2026):
   * this member is the episode's ONE keystone excursion — a
   * far member (below the ordinary cost floor) seated as a
   * deliberate, announced range off the road, inside the
   * excursion caps. Its bridges carry the standing woven
   * framing, which already announces the range honestly
   * ("clear across the county"). Absent on ordinary members.
   */
  keystone?: boolean;
  /**
   * Late-presence conversion (field fix F3, Nov 12, 2026):
   * the story's own WOVEN TWIN, attached by the composer when
   * the pool holds one unheard and unseated. A presence-
   * register telling may only sound while the driver is
   * still meaningfully at its ground; a windowed story the
   * feed reaches deep past its anchor (the SR-52 East shape:
   * the corridor item sounded framed as if the driver were
   * on a segment he had already left) converts to this twin
   * — the studio register, honest about distance — or, with
   * no twin, does not sound at all. The runner owns the
   * conversion decision (it knows the live position); this
   * field is only the material.
   */
  lateTwin?: LibraryUnit;
  /**
   * Set by the RUNNER when the late-presence conversion
   * fired: the id of the presence original whose slot this
   * (swapped) item now carries. The original stays unheard —
   * a future drive can still meet it on time — while the
   * twin is what the heard ledger records.
   */
  lateConvertedFrom?: string;
  /**
   * Short cut served (Nov 12, 2026): this story item plays
   * its base story's SHORT CUT — the same story at a second
   * length, assigned at compose by local density (dense
   * ground → short; a genuinely large forward gap → full;
   * keystones always full). The item's unit/id are the
   * TWIN's (that is the audio that sounds); versionOf
   * carries the BASE unit id, and every id-keyed episode
   * state — owed set, heard set, bridge commitment, the
   * suppression ledger — keys on the base id, never on the
   * twin's: the two lengths are one story.
   */
  shortCut?: boolean;
  /** Short cuts only: the base unit id this item is a version of. */
  versionOf?: string;
  /**
   * Bridge render-failure fallback (field fix F5, Nov 12,
   * 2026): set when this bridge's own text failed to render
   * and the seam fell back — 'seam' = the neutral seam line
   * (narration.neutralSeamTextFor) sounded in its place;
   * 'silence' = even the seam failed, and the item plays as
   * a planned-silence beat. A failed bridge is never simply
   * absent: the Nov 12 episode's three render failures left
   * raw gaps on stories that did play. The runner files the
   * fallback in the episode capture.
   */
  seamFallback?: 'seam' | 'silence';
  /**
   * Bridges: the anchor gap the bridge spans, in seconds (the
   * standing elastic-target formula). Bookkeeping since field
   * fix lane 1 (Nov 5, 2026): bridge TEXT no longer composes
   * toward it — a bridge is its pair's facts at honest length.
   */
  targetDurationSec?: number;
}

/** The composer's On This Day record (Dec 5, 2026) — see RoutePlan.onThisDay. */
export interface OnThisDayPlanRecord {
  /** The device-local date composed for, 'M-D'. */
  dateKey: string;
  /** Selectable pool units carrying this date (the layer's raw material in this build). */
  keyedToday: number;
  /** The silence-filler seat's unit id (shape (a)), or null when it did not fire. */
  fillerUnitId: string | null;
  /** The day-bank seat's unit ids (shape (d)), in bank rank order — empty when it did not fire. */
  dayBankUnitIds: string[];
  /** Story item ids whose serves are named under the loudness policy. */
  namedUnitIds: string[];
}

/** The authored arc's designated beats (stage C, Dec 30, 2026) — see RoutePlan.arcBeats. */
export interface ArcBeats {
  /** The opening thread member's subject — what the preview opens and the wrap-up closes on. */
  premiseSubject: string;
  premiseUnitId: string;
  /** The mid member the preview hooks; its incoming bridge calls back the premise. Null when the arc has no distinct turn. */
  turnUnitId: string | null;
  /** The climax / closing member; its incoming bridge calls back the premise. */
  payoffUnitId: string;
}

export interface RoutePlan {
  destinationName: string;
  destination: GeoPoint;
  path: GeoPoint[];
  /**
   * The build's audience coloring (Nov 5, 2026): the rating
   * the composer composed under, carried on the plan so the
   * post-compose passes (gap fill, member seating, colorize)
   * and the capture read ONE source. 'standard' for every
   * pre-feature caller shape.
   */
  audience: RouteAudience;
  /** Drive-time estimate from Routes, seconds (null when unknown). */
  driveSec: number | null;
  /** Tiling budget, seconds (arrival budget, else drive time). */
  budgetSec: number;
  items: PlanItem[];
  totalSec: number;
  /** Stories the plan deliberately skipped (heard / non-story). */
  skippedHeard: number;
  topicsMatched: boolean;
  toneMatched: boolean;
  /**
   * Through-line (differentiator 2): the route's thematic
   * thread when the shelf sustains one, else null — and with a
   * null thread the plan is exactly what composer v2 built.
   */
  thread: RouteThread | null;
  /**
   * Where the thread came from (consolidation §1, for the
   * route_plan_started decisions record): 'user' when the
   * listener's own chosen topics supplied it, 'detected' when
   * the composer found it on the shelf, null with no thread.
   */
  threadSource: 'user' | 'detected' | null;
  /**
   * The thread menu's record on this plan (thread re-anchor
   * amendment, Nov 5, 2026): what was offered, whether the
   * listener chose, and how the final thread was arrived at.
   * Filed by the composer from its own resolution, or by the
   * App's menu staging through ComposeOptions.threadChoice.
   * Absent on plans composed by the legacy blind-pick path
   * (input.topics non-empty, no menu) — a blind-pick episode
   * files no menu record.
   */
  threadMenu?: ThreadMenuRecord | null;
  /**
   * The tone menu's record on this plan (tone suggestion,
   * Nov 7, 2026): what was offered, whether the listener was
   * asked, and how the final tone was arrived at. Filed by
   * the App's seam staging through ComposeOptions.toneMenu;
   * null/absent on plans composed without it.
   */
  toneMenu?: ToneMenuRecord | null;
  /** The climax unit id, when the plan has one (addendum 4: not destination-geared). */
  climaxUnitId: string | null;
  /**
   * How the climax resolved (addendum 4 + consolidation §4):
   * 'destination' when the winner is a destination-area unit
   * sequenced last, 'late' when a late-corridor unit was
   * sequenced last, 'portal' when an off-route story from
   * anywhere in the county beat the road's own best and took
   * the slot, 'natural' when no repositioning happened (no
   * candidate, or sequencing it last would have stripped the
   * early drive's only coverage). 'thread' (Nov 4, 2026):
   * a thread-carried plan with no geo climax of its own —
   * the strongest on-thread member holds the climax
   * position (seatWovenMembers' designation, below).
   */
  climaxMode: 'destination' | 'late' | 'natural' | 'portal' | 'thread';
  /** The climax story's subject (place name), when the plan has one. */
  climaxSubject: string | null;
  /** Portal climax only: the winner's distance from the route, km (one decimal). */
  climaxDistanceKm: number | null;
  /**
   * Portal climax (consolidation §4): the topic the slot
   * stayed open for when no candidate in the build's fetched
   * pool cleared the bar — the App may answer it with ONE
   * additional bounded fetch (climax-only candidates) and a
   * single re-compose. Null when the slot was decided (or
   * never opened: no thread and no chosen topic).
   */
  portalClimaxSeeking: string | null;
  /**
   * Member seeking (the member-fetch lever, Nov 4, 2026):
   * the thread topic the App may answer with ONE bounded
   * member fetch (selectMemberFetchEntries) and a single
   * re-compose, when the thread's seatable members in hand
   * number fewer than WOVEN_MEMBER_CAP while the county
   * index still promises depth on the topic. Null when
   * there is no thread, when local candidacy already
   * suffices, or when no index support was supplied —
   * pre-lever callers never see it set.
   */
  wovenMembersSeeking: string | null;
  /**
   * Member seat need (Nov 4, 2026 — thread-carried sizing):
   * how many seats the ONE member fetch should provision
   * for, as sized by memberFetchSizing. WOVEN_MEMBER_CAP
   * normally; WOVEN_MEMBER_CAP_CARRIED when the composed
   * plan's own geo coverage already sits below the
   * thread-carried floor — the guarantee pass that runs
   * before the assessment can only ADD geo coverage, so a
   * plan at or above the floor here can never engage the
   * mode, and a plan below it is provisioned for the cap
   * the mode would raise. Always present; pre-carried
   * callers read exactly the standing cap.
   */
  wovenMemberNeed: number;
  /**
   * Thread-carried assessment (Nov 4, 2026): the build
   * staging's verdict on the post-guarantee plan —
   * assessThreadCarried's record (mode active, the measured
   * geo coverage fraction, the member cap seating ran
   * under). The composer never assesses (it returns null);
   * the App/grader staging sets it after the Coverage
   * Guarantee, and the runner files it in the
   * route_plan_started decisions record.
   */
  threadCarried: ThreadCarried | null;
  /**
   * Road anchoring (Nov 20, 2026): the thread-carry verdict
   * (design §1.3) — the first seating pass's judgment of the
   * thread cast's aggregate anchoredness, carried on the
   * plan so the thread-carried top-up pass and
   * assessThreadCarried read the SAME judgment the seating
   * pass acted on. Null until a seating pass runs (compose
   * never judges); a demoted thread (carries=false) keeps
   * its flavor powers and seats no members.
   */
  threadCarry?: ThreadCarryVerdict | null;
  /**
   * The preview item's facts (consolidation §§1–2), for the
   * decisions record: whether the composed preview promises
   * the thread, carries a matched prior drive, or carries a
   * subject-level previously-heard nod. Null when the plan
   * has no preview item (no stories to frame).
   */
  previewFacts: { threadPromised: boolean; previouslyDrive: boolean; previouslySubject: boolean } | null;
  /**
   * The composed preview's own context (consolidation §2),
   * carried on the plan so a post-compose pass can
   * re-author the preview from the SAME facts — the
   * thread-carried rebuild (seatWovenMembers) reframes the
   * episode around its thread without losing the composed
   * preview's continuity nod (prior drive / previously
   * heard subject), which only this context holds. Null
   * when the plan composed no preview.
   */
  previewContext?: PreviewContext | null;
  /** The plan's opening story subject (the departure-area story), when the plan has stories. */
  openingSubject: string | null;
  /**
   * Composer v3 (commit B): the settled plan's act structure —
   * per act, the story count, the class tallies, and whether
   * the act's quality floor fired. Counted from the final
   * items at compose time; carried into the route_plan_started
   * decisions record.
   */
  actsSummary: ActsSummary;
  /**
   * Corridor lifetime cap (Nov 4, 2026 addendum B): stretches
   * whose corridor rows this plan retired at the cap, counted
   * at partition. Null when the caller supplied no telling
   * counts (the grader's worlds carry none, so its numbers
   * stay comparable to the pre-cap baselines).
   */
  corridorRetiredStretches: number | null;
  /**
   * Woven members seated into this plan (Nov 4, 2026):
   * seatWovenMembers' record — how many off-route thread
   * members the plan carries, the thread topic they were
   * seated under, and their unit ids. The composer seats
   * none, so a composed plan carries the empty record; the
   * runner files it in the route_plan_started decisions
   * record. Always present (never null) so telemetry has one
   * shape.
   */
  wovenMembers: WovenMembers;
  /**
   * On This Day (Dec 5, 2026): the composer's date record —
   * the device-local date the plan was composed for, how
   * many selectable pool units carried that date, the
   * filler seat's unit when shape (a) fired, and the story
   * items whose serves are named under the loudness policy.
   * Always present (never null) so telemetry has one shape;
   * on a day with no keyed material in the pool it reads
   * keyedToday 0 with empty seats — the layer degraded
   * silently, exactly as designed.
   */
  onThisDay: OnThisDayPlanRecord;
  /** Kid-pool unit ids seated in this plan (Dec 14, 2026); absent/empty outside Kids+Family. */
  kidPoolUnitIds?: string[];
  /**
   * Authored arc beats (Dec 30, 2026, stage C): the
   * premise / turn / payoff the composer designated from
   * the thread's window-protected members — premise the
   * opening member, turn the mid member the preview
   * hooks, payoff the climax or closing member. Bridges
   * into the turn and payoff are obligated to call back
   * the premise subject; the wrap-up names it at the
   * close. Null/absent when no arc could be designated
   * (no thread, or fewer than two protected members) —
   * the plan then carries no arc obligation anywhere.
   * Unit ids are BASE ids (a short-cut swap serves the
   * same seat under its twin's id; readers key on
   * versionOf ?? id, the standing base-id discipline).
   */
  arcBeats?: ArcBeats | null;
  /**
   * The duo pass's episode state (v16.2 Slice 9): set ONLY by
   * applyDuoToPlan (duo.ts) when the duo actually spoke in
   * this episode — claims, the corrections tally (and Miles'
   * inflated written version of it), concessions spent, and
   * the word-share accounting. Absent on every solo plan, so
   * a plan without it is byte-for-byte a pre-duo plan. The
   * state lives and dies with the episode: no cross-episode
   * ledger exists anywhere (persona doctrine).
   */
  duoState?: import('./duo').DuoEpisodeState;
  /**
   * Optional shelf tease for the arrival-signoff closeout, set by
   * the App after composing (an unheard, unplanned shelf unit).
   * The pure composer cannot know the shelf beyond its inputs.
   */
  shelfTease?: LibraryUnit | null;
  /**
   * The departure fetch's read accounting (composer v3.1,
   * commit B), set by the App after composition like
   * shelfTease — the pure composer never sees the network.
   * The runner files it on route_plan_started so a field
   * drive can show whether the heard-aware window fed the
   * composer or starved it.
   */
  fetchStats?: FetchReadStats | null;
  /**
   * The route-choice record (Nov 5, 2026), set by the App at
   * the pick like fetchStats — the roads the Routes call
   * returned, whether the fork picker showed, and the road
   * the episode composed on. The runner files it in the
   * route_plan_started decisions record; episode capture
   * copies it onto the plan payload. Optional: plans composed
   * outside a live build (grader worlds) carry none.
   */
  routeChoice?: RouteChoiceRecord | null;
  /**
   * The generated wrap-up (addendum 3): the closing narration
   * for the planned drive played to finish. Its TEXT is
   * authored by the App at preparation (after gap-fill) — the
   * text exists from plan-fix, like every live piece's. Its
   * AUDIO is a render-ahead queue item in the runner (last in
   * plan order), synthesized during the tour through the
   * finished-audio seam; audioUrl stays null until then (a
   * non-null audioUrl means the plan arrived with the audio
   * already rendered, and the runner adopts it as-is). Played
   * only when the tour reaches arrival with the plan run out;
   * an early end or an overrun simply never uses it. Null when
   * its text generation failed at preparation, and a failed
   * queue render falls back to the standing closeout line
   * exactly.
   */
  wrapUp?: { text: string; audioUrl: string | null } | null;
}

/** The woven members seated into a plan (see RoutePlan.wovenMembers). */
export interface WovenMembers {
  /** Member story items seated (0..WOVEN_MEMBER_CAP). */
  count: number;
  /** The thread topic the members were seated under ([] when none). */
  topics: string[];
  /** The seated members' unit ids, in plan order. */
  unitIds: string[];
}

// ------------------------------------------------------------ through-line (differentiator 2)

/**
 * The anchor class a thread belongs to (thread re-anchor,
 * Nov 5, 2026): 'destination' | 'onroute' | 'origin' |
 * 'feature' are properties of THIS drive's geography — a
 * place or feature the road actually touches; 'topic' is the
 * gated fallback (an intersecting topic thread). Class order
 * is the selection order: destination → on-route place →
 * origin → feature → topic, with no score comparison across
 * classes.
 */
export type ThreadAnchorKind = 'destination' | 'onroute' | 'origin' | 'feature' | 'topic';

export interface RouteThread {
  /**
   * The thread's member-extension topic: for a topic thread,
   * the topic itself; for an anchored thread, the dominant
   * topic of the anchor's cast — the key the member fetch,
   * the seated-members pass and the portal climax import on.
   * Null when the anchor's cast carries no topic at all (the
   * anchor still threads on its own cast; it simply imports
   * nothing). Topic threads (and every pre-re-anchor thread)
   * always carry their topic here.
   */
  topic: string | null;
  /** Unit ids of the thread's cast in hand — the anchor's geo cast plus its on-path extension carriers. */
  memberIds: string[];
  /**
   * The thread's support size: for a topic thread, the cast
   * in hand plus, when the caller supplies the county index
   * (ComposeOptions.wovenIndexSupport, the member-fetch
   * lever, Nov 4, 2026), the unheard woven-eligible depth the
   * index holds behind the cast. For an anchored thread, the
   * anchor's geo cast size — anchors never count index depth.
   */
  score: number;
  /** The anchor class this thread was selected under ('topic' for every legacy detection). */
  anchorKind: ThreadAnchorKind;
  /**
   * The thread's stable identity: a place_key for place
   * anchors, 'road:<name>' / 'geo:<topic>' for feature
   * anchors, the topic itself for topic threads. The drive
   * record stores it (anchorKey) and the cooldown matches on
   * it across drives.
   */
  anchorKey: string;
  /**
   * The thread's speakable name: the anchor place's name, the
   * road's name, or the topic. The preview, the wrap-up, the
   * manifest and the drive record name the thread by this —
   * a place name for anchors, never a bare tag.
   */
  label: string;
}

/** A thread must be sustainable: at least 3 selectable members along the path. */
export const THREAD_MIN_SCORE = 3;
/** The climax zone: the final third of drive progress (addendum 4). */
export const CLIMAX_ZONE_START = 2 / 3;
/**
 * The off-route portal climax bar (consolidation §4): a
 * county-wide candidate takes the slot only when its weight —
 * the standing sort's strength term, its telling's length —
 * beats the road's own best climax candidate by this factor.
 * Clearly beats, not edges out.
 */
export const PORTAL_CLIMAX_BAR = 1.25;
/** Destination-area radius — the same 1.5 km the corridor test grants the destination pin. */
export const DESTINATION_AREA_M = 1500;

export function isDestinationArea(u: LibraryUnit, destination: GeoPoint): boolean {
  return haversineM({ lat: u.lat, lng: u.lng }, destination) <= DESTINATION_AREA_M;
}

/**
 * Thread detection (offline, pure): from the units the composer
 * can choose among, find a topic thread the route can sustain —
 * a topic shared by ≥3 selectable units along the path, full
 * stop (addendum 4: no destination double-weight, no
 * requirement that the thread terminate at the destination —
 * it ends wherever its last member plays, and the wrap-up
 * ties it off there).
 *
 * Preference: a user-chosen topic that qualifies wins (in the
 * user's own order). When the user picked topics but NONE of
 * theirs qualifies, there is no thread — no theme is ever
 * forced over the listener's own picks. With no user topics,
 * the strongest thread wins (support size, then topic name
 * for determinism). The caller passes the composer's pool, so
 * a thread can only ever be found among units the composer
 * may actually select.
 *
 * Index support (the member-fetch lever, Erik, Nov 4, 2026):
 * the optional third argument carries the county index's
 * depth per topic — unheard, woven-eligible, landmark-class,
 * off-corridor units NOT already in hand (see
 * wovenIndexSupportByTopic). A topic's support is its cast
 * in hand plus that depth, and the thread qualifies on
 * support: the production acceptance battery (54ecb95)
 * showed detection starving from ~drive 14 of a repeat
 * commute because the FETCHED set — the only pool detection
 * could see — held <3 unheard units per topic while the
 * county index held dozens. A thread detected on index
 * depth with a thin corridor cast is valid: that is exactly
 * the exhausted-corridor case the seated members exist for,
 * and the member fetch (plan.wovenMembersSeeking) is what
 * turns the index's promise into selectable units. Member
 * ids remain the cast in hand only — support is a count,
 * never a set of phantom units. Absent the argument,
 * detection is exactly the pre-lever detection.
 */
export function detectRouteThread(
  candidates: LibraryUnit[],
  userTopics: string[],
  indexSupport?: ReadonlyMap<string, number>,
  today?: MonthDay,
): RouteThread | null {
  const byTopic = new Map<string, LibraryUnit[]>();
  for (const u of candidates) {
    for (const t of u.topics) {
      const list = byTopic.get(t) ?? [];
      list.push(u);
      byTopic.set(t, list);
    }
  }
  // A topic the fetched set holds NO cast for can still
  // qualify on index depth alone (the fully exhausted
  // corridor): its memberIds are empty until the member
  // fetch puts real units in hand.
  if (indexSupport) {
    for (const topic of indexSupport.keys()) {
      if (!byTopic.has(topic)) byTopic.set(topic, []);
    }
  }
  const qualifying = [...byTopic.entries()]
    .map(([topic, members]) => ({
      topic,
      memberIds: members.map(u => u.id),
      score: members.length + (indexSupport?.get(topic) ?? 0),
      // On This Day (Dec 5, 2026): a topic whose cast carries
      // today's anniversary has an occasion. The flag only
      // orders qualifying topics (below) — qualification
      // itself (score, THREAD_MIN_SCORE) is untouched.
      dated:
        today !== undefined &&
        members.some(u => anniversaryOn(u.anniversary, today.month, today.day) !== null),
    }))
    .filter(t => t.score >= THREAD_MIN_SCORE)
    // Topics were picked and none of them qualify → no forced theme.
    .filter(t => userTopics.length === 0 || userTopics.includes(t.topic));
  if (qualifying.length === 0) return null;
  const userRank = (topic: string): number => {
    const i = userTopics.indexOf(topic);
    return i === -1 ? Number.POSITIVE_INFINITY : i;
  };
  qualifying.sort(
    (a, b) =>
      userRank(a.topic) - userRank(b.topic) ||
      b.score - a.score ||
      // The date term: after score, before the name tiebreak —
      // an occasioned topic wins a tie, never a qualification.
      (b.dated ? 1 : 0) - (a.dated ? 1 : 0) ||
      (a.topic < b.topic ? -1 : a.topic > b.topic ? 1 : 0),
  );
  const winner = qualifying[0];
  return {
    topic: winner.topic,
    memberIds: winner.memberIds,
    score: winner.score,
    anchorKind: 'topic',
    anchorKey: winner.topic,
    label: winner.topic,
  };
}

// ------------------------------------------------------------ thread re-anchor (Nov 5, 2026)
//
// A detected thread stops being a county-wide topic label
// and becomes a property of THIS drive's geography.
// Candidates are computed in a fixed class order —
// destination → dominant on-route place → origin → route
// feature → intersecting topic — from the SELECTABLE GEO
// POOL ONLY (the composer's partition output): no portal
// pool, no index counts. A topic qualifies only when ≥
// THREAD_MIN_SCORE of its cast is in the geo pool (the
// intersection rule; index depth may rank qualifying topics,
// never qualify one). Imports garnish an anchored thread
// under the standing member caps; they never mint an anchor.
// The thread MENU (Erik's amendment, same evening) offers
// exactly this candidate set after the cast fetch: the menu
// is gating delivered as a choice.

/** The composer's candidate partition — the pools every thread rule reads. */
export interface RoutePools {
  /** Selectable geo units (in-corridor, heard-filtered, presence-cleared, Family-cleared). */
  geoAll: LibraryUnit[];
  /** Selectable off-corridor units (the portal pool). */
  portalAll: LibraryUnit[];
  /** Heard story units on this route's own ground (the preview's prior-subject source). */
  priorHeard: LibraryUnit[];
  /** How many units the heard filter skipped. */
  skippedHeard: number;
  /** Corridor stretches retired by the lifetime telling cap. */
  retiredStretches: Set<string>;
}

/**
 * The ONE partition of a build's fetched units into the
 * composer's pools — shared verbatim by composeRoutePlan
 * and by the App's thread-menu computation, so the menu can
 * only ever offer threads the composer itself could detect
 * on the same cast. The rules (each settled elsewhere, this
 * is only their shared home): greet/filler/intro angles are
 * never route candidacy; heard units are out at story level;
 * a retired stretch's corridor rows are out of every lane;
 * a corridor row whose span an already-selected sibling
 * segment's row claimed is out (offset seating rule,
 * Nov 25, 2026); under the Family coloring, hard-class units
 * are out of every lane.
 */
export function partitionRoutePools(
  units: LibraryUnit[],
  path: GeoPoint[],
  destination: GeoPoint,
  opts: {
    heardKeys: ReadonlySet<string>;
    corridorTellingCounts?: ReadonlyMap<string, number>;
    audience?: RouteAudience;
    /** Rider preset occupants (Dec 14, 2026 — kid tranche): with audience 'family', opens the kid gate. */
    riderOccupants?: RiderOccupants;
  },
): RoutePools {
  const family = opts.audience === 'family';
  const kids = kidGateOpen(opts.riderOccupants, opts.audience);
  const inCorridor = (u: LibraryUnit): boolean =>
    haversineM({ lat: u.lat, lng: u.lng }, destination) <= DESTINATION_RADIUS_M ||
    distanceToPathM({ lat: u.lat, lng: u.lng }, path) <=
      (u.angle.startsWith('landmark') ? LANDMARK_PATH_RADIUS_M : CORRIDOR_PATH_RADIUS_M);
  // Corridor lifetime cap (addendum B): retirement is a fact
  // about the stretch, computed over the whole candidate set,
  // heard rows included.
  const retiredStretches = new Set<string>();
  if (opts.corridorTellingCounts) {
    for (const u of units) {
      if (!isCorridorClassAngle(u.angle)) continue;
      if ((opts.corridorTellingCounts.get(normalizePlaceName(u.placeName)) ?? 0) >= CORRIDOR_TELLING_CAP) {
        retiredStretches.add(u.placeKey);
      }
    }
  }
  let skippedHeard = 0;
  const geoAll: LibraryUnit[] = [];
  const portalAll: LibraryUnit[] = [];
  const priorHeard: LibraryUnit[] = [];
  // Span dedupe (offset seating rule, Nov 25, 2026): the
  // corridor arm banked OFFSET segments whose spans overlap
  // their parents' — a parent and its twin are different
  // place_keys telling substantially the same ground, and the
  // one-unit-per-place tiling law cannot see across keys. The
  // spans of corridor units already selected into the geo pool
  // are held here; a later corridor candidate whose span
  // intersects an already-selected span (same freeway +
  // direction, a DIFFERENT segment) leaves candidacy entirely.
  // Members of one segment's own family (corridor, corridor-2
  // under the one key) resolve to the same segment and never
  // dedupe each other — the composer's per-place tiling still
  // seats at most one of them. A unit whose place name is not
  // a banked segment's display name has no span to judge and
  // passes through exactly as before.
  const selectedCorridorSpans: CorridorSegment[] = [];
  const corridorSegmentOf = (u: LibraryUnit): CorridorSegment | null =>
    CORRIDOR_SEGMENTS.find(s => s.displayName === u.placeName) ?? null;
  for (const u of units) {
    if (u.angle === 'neighborhood_intro_greet' || u.angle === 'filler' || u.angle === 'filler_hosted') continue;
    // Kid pool units (kids_*) are non-location material: they
    // seat only through the kid-pool seat below, never the
    // geographic tiling — excluded here at any gate.
    if (isKidPoolAngle(u.angle)) continue;
    // Kid tranche (Dec 14, 2026): the partition is the fence.
    // Gate closed (every non-Kids build, and Kids overridden
    // off Family), kid rows leave candidacy entirely — geo,
    // portal and prior-heard alike — so adult composition is
    // provably unchanged by their presence on the shelf.
    // Gate open, they are geographic material at their own
    // ground only (below): a kid telling heard OFF its ground
    // as a portal/member is not a seat this tranche offers.
    if (isKidAngle(u.angle) && !kids) continue;
    // Short cuts (Nov 12, 2026): a twin row is version
    // material for its base, never a candidate in its own
    // right — excluded before the heard branch, so a heard
    // twin neither inflates skippedHeard nor joins the
    // preview's prior-subject pool. The composer reaches a
    // twin only through its seated base (the version swap).
    if (isShortCutAngle(u.angle)) continue;
    if (opts.heardKeys.has(u.id)) {
      skippedHeard += 1;
      if (u.angle !== 'neighborhood_intro' && inCorridor(u)) priorHeard.push(u);
      continue;
    }
    if (u.angle === 'neighborhood_intro') continue;
    if (isCorridorClassAngle(u.angle) && retiredStretches.has(u.placeKey)) continue;
    if (family && familyHardExcluded(u)) continue;
    if (isKidAngle(u.angle)) {
      // Gate open (closed returned above): geo pool at its
      // own ground, else nothing. The kid welcome tiles here
      // as the welcome seat — adult intro/greet rows never
      // tile in route at all, so the kid welcome is preferred
      // at that seat by construction; the kid corridor joins
      // the span dedupe with its adult family below.
      if (!inCorridor(u)) continue;
      if (isCorridorClassAngle(u.angle)) {
        const segment = corridorSegmentOf(u);
        if (segment) {
          if (
            selectedCorridorSpans.some(
              s => s.id !== segment.id && corridorSpansIntersect(segment, s),
            )
          ) {
            continue;
          }
          if (!selectedCorridorSpans.some(s => s.id === segment.id)) {
            selectedCorridorSpans.push(segment);
          }
        }
      }
      geoAll.push(u);
      continue;
    }
    if (inCorridor(u)) {
      if (isCorridorAngle(u.angle)) {
        const segment = corridorSegmentOf(u);
        if (segment) {
          if (
            selectedCorridorSpans.some(
              s => s.id !== segment.id && corridorSpansIntersect(segment, s),
            )
          ) {
            continue; // span already selected under a sibling segment's key
          }
          if (!selectedCorridorSpans.some(s => s.id === segment.id)) {
            selectedCorridorSpans.push(segment);
          }
        }
      }
      geoAll.push(u);
    } else portalAll.push(u);
  }
  return { geoAll, portalAll, priorHeard, skippedHeard, retiredStretches };
}

/**
 * One thread this drive can actually carry, computed under
 * the anchor classes. `count` is the honest cast size — geo
 * units only, the number the menu speaks; `score` is the
 * within-class ranking support (for topics, geo cast plus
 * index depth; for anchors, the cast itself).
 */
export interface ThreadCandidate {
  kind: ThreadAnchorKind;
  /** Stable identity (see RouteThread.anchorKey). */
  key: string;
  /** Speakable name: place name, road name, or topic. */
  label: string;
  /** Member-extension topic (the anchor cast's dominant topic; the topic itself for topic/feature-topic candidates). */
  topic: string | null;
  /** Geo cast size — the honest count the menu speaks. */
  count: number;
  /** Within-class ranking support. */
  score: number;
  /** The thread's cast in hand: the anchor's geo cast plus its on-path extension carriers (topic threads: geo ∪ woven carriers). */
  memberIds: string[];
  /** Headlined one of the last THREAD_COOLDOWN_DRIVES drives — demoted at default selection, never hidden. */
  cooled: boolean;
  /** Index into the full drive-record list of this identity's most recent headline (Infinity = never). */
  lastHeadlineIndex: number;
  /**
   * On This Day (Dec 5, 2026): the candidate's cast carries
   * a telling whose keyed anniversary is today — the date
   * gives the thread an occasion (it may join or crown, it
   * never qualifies: score and the ≥3 floor are untouched,
   * and the cooldown still demotes a cooled dated candidate
   * at default selection). False everywhere when the caller
   * supplies no date.
   */
  dated: boolean;
}

/** The candidate set + the detection default (an index into candidates, -1 when none qualify). */
export interface ThreadResolution {
  candidates: ThreadCandidate[];
  defaultIndex: number;
}

/** Cooldown window (Decision 2): a thread identity that headlined any of the last N drives is demoted at detection. */
export const THREAD_COOLDOWN_DRIVES = 3;

/**
 * The geographic subset of the topic vocabulary (scope §2iv):
 * topics a path can physically track. A geographic topic
 * qualifies as a FEATURE only with presence proof — ≥60% of
 * its cast in hand is geo (on-path).
 */
export const GEO_FEATURE_TOPICS: ReadonlySet<string> = new Set([
  'Coast',
  'San Diego River',
  'Mission Chain',
  'Highway',
]);
export const FEATURE_GEO_SHARE = 0.6;

const THREAD_CLASS_ORDER: ThreadAnchorKind[] = ['destination', 'onroute', 'origin', 'feature', 'topic'];

/** The dominant topic of a cast: most carriers, name order on ties. Null when the cast carries no topic at all. */
function dominantTopicOf(cast: LibraryUnit[]): string | null {
  const counts = new Map<string, number>();
  for (const u of cast) for (const t of u.topics) counts.set(t, (counts.get(t) ?? 0) + 1);
  let best: string | null = null;
  let bestN = 0;
  for (const [t, n] of counts) {
    if (n > bestN || (n === bestN && best !== null && t < best)) {
      best = t;
      bestN = n;
    }
  }
  return best;
}

/** A place group's anchor point (the mean of its units) — the point the mid-drive test reads. */
function groupAnchorPoint(group: LibraryUnit[]): GeoPoint {
  let lat = 0;
  let lng = 0;
  for (const u of group) {
    lat += u.lat;
    lng += u.lng;
  }
  return { lat: lat / group.length, lng: lng / group.length };
}

/**
 * Resolve every thread candidate this drive can carry, in
 * menu order (class order; within a class, ranking support
 * then label), plus the detection default under the cooldown
 * demotion. Pure and offline: anchors group the geo pool the
 * build already holds; the cooldown reads the drive records
 * the build already loaded.
 *
 * Qualification is GEO-ONLY for every class: anchors count
 * the geo pool's selectable units; a topic's cast is its
 * geo-pool carriers (woven/portal units never qualify it —
 * they join a qualified topic thread's memberIds as its
 * importable cast, exactly as detection's cast always did).
 */
export function resolveThreadCandidates(args: {
  geoPool: LibraryUnit[];
  wovenSupport: LibraryUnit[];
  path: GeoPoint[];
  destination: GeoPoint;
  destinationPlaceKey?: string | null;
  indexSupport?: ReadonlyMap<string, number>;
  driveRecords?: RouteDriveRecord[];
  /** On This Day (Dec 5, 2026): today's month/day, for the candidates' `dated` flag. Absent = no date layer. */
  today?: MonthDay;
}): ThreadResolution {
  const { geoPool, wovenSupport, path, destination } = args;
  const origin = path[0] ?? destination;
  const geoByTopic = new Map<string, LibraryUnit[]>();
  const wovenByTopic = new Map<string, LibraryUnit[]>();
  const indexInto = (map: Map<string, LibraryUnit[]>, u: LibraryUnit) => {
    for (const t of u.topics) {
      const list = map.get(t) ?? [];
      list.push(u);
      map.set(t, list);
    }
  };
  for (const u of geoPool) indexInto(geoByTopic, u);
  for (const u of wovenSupport) indexInto(wovenByTopic, u);
  // On This Day (Dec 5, 2026): the ids of units whose keyed
  // anniversary is today — a candidate whose cast carries
  // one is `dated` (stamped where cooled is stamped, below,
  // and ordered by the menu sort's date term). The date
  // never qualifies a candidate and never lifts a cooldown:
  // the default below still scans for the first FRESH
  // candidate in sorted order.
  const dateMemberIds = new Set<string>();
  if (args.today) {
    for (const u of [...geoPool, ...wovenSupport]) {
      if (anniversaryOn(u.anniversary, args.today.month, args.today.day) !== null) dateMemberIds.add(u.id);
    }
  }
  const extensionIds = (topic: string | null, base: Set<string>): string[] => {
    const ids = new Set(base);
    if (topic !== null) {
      for (const u of geoByTopic.get(topic) ?? []) ids.add(u.id);
    }
    return [...ids];
  };

  const raw: Omit<ThreadCandidate, 'cooled' | 'lastHeadlineIndex' | 'dated'>[] = [];

  // (i) Destination anchor: the selectable cast inside the
  // destination circle (plus the destination place's own
  // rows when its key is known), ≥ THREAD_MIN_SCORE with at
  // least one landmark-class telling — an intro alone is not
  // a thread. The label is the destination ground's own name:
  // its place_key group's, when known, else the cast's
  // dominant place's.
  {
    const cast = geoPool.filter(
      u =>
        haversineM({ lat: u.lat, lng: u.lng }, destination) <= DESTINATION_AREA_M ||
        (args.destinationPlaceKey != null && u.placeKey === args.destinationPlaceKey),
    );
    if (cast.length >= THREAD_MIN_SCORE && cast.some(u => u.angle.startsWith('landmark'))) {
      const byPlace = new Map<string, LibraryUnit[]>();
      for (const u of cast) {
        const list = byPlace.get(u.placeKey) ?? [];
        list.push(u);
        byPlace.set(u.placeKey, list);
      }
      const labelKey =
        args.destinationPlaceKey != null && byPlace.has(args.destinationPlaceKey)
          ? args.destinationPlaceKey
          : [...byPlace.entries()].sort(
              (a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1),
            )[0][0];
      const topic = dominantTopicOf(cast);
      raw.push({
        kind: 'destination',
        key: labelKey,
        label: byPlace.get(labelKey)![0].placeName,
        topic,
        count: cast.length,
        score: cast.length,
        memberIds: extensionIds(topic, new Set(cast.map(u => u.id))),
      });
    }
  }

  // (iii) Dominant on-route places (candidate order places
  // them above origin; built here with the place groups):
  // a real place the road passes through — ≥3 selectable
  // units, not a corridor-segment place (those are the road
  // itself), its ground strictly mid-drive (in neither the
  // destination nor the origin circle).
  const byPlaceAll = new Map<string, LibraryUnit[]>();
  for (const u of geoPool) {
    const list = byPlaceAll.get(u.placeKey) ?? [];
    list.push(u);
    byPlaceAll.set(u.placeKey, list);
  }
  for (const [placeKey, group] of byPlaceAll) {
    if (group.length < THREAD_MIN_SCORE) continue;
    if (placeKey === args.destinationPlaceKey) continue;
    if (group.every(u => isCorridorClassAngle(u.angle))) continue;
    const anchor = groupAnchorPoint(group);
    if (haversineM(anchor, destination) <= DESTINATION_AREA_M) continue;
    if (haversineM(anchor, origin) <= DESTINATION_AREA_M) continue;
    const topic = dominantTopicOf(group);
    raw.push({
      kind: 'onroute',
      key: placeKey,
      label: group[0].placeName,
      topic,
      count: group.length,
      score: group.length,
      memberIds: extensionIds(topic, new Set(group.map(u => u.id))),
    });
  }

  // (ii) Origin anchor: symmetric to the destination — the
  // departure place's own cast inside the origin circle,
  // preferring the departure place (the circle's dominant
  // place_key group).
  {
    const circle = geoPool.filter(u => haversineM({ lat: u.lat, lng: u.lng }, origin) <= DESTINATION_AREA_M);
    const byPlace = new Map<string, LibraryUnit[]>();
    for (const u of circle) {
      const list = byPlace.get(u.placeKey) ?? [];
      list.push(u);
      byPlace.set(u.placeKey, list);
    }
    const best = [...byPlace.entries()]
      .filter(([, g]) => g.length >= THREAD_MIN_SCORE && g.some(u => u.angle.startsWith('landmark')))
      .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))[0];
    if (best) {
      const [placeKey, group] = best;
      const topic = dominantTopicOf(group);
      raw.push({
        kind: 'origin',
        key: placeKey,
        label: group[0].placeName,
        topic,
        count: group.length,
        score: group.length,
        memberIds: extensionIds(topic, new Set(group.map(u => u.id))),
      });
    }
  }

  // (iv) Route features: the road itself (≥2 corridor units
  // of one dominant road), and geographic topics with
  // presence proof (≥60% of the cast in hand is geo).
  {
    const byRoad = new Map<string, LibraryUnit[]>();
    for (const u of geoPool) {
      if (!isCorridorClassAngle(u.angle)) continue;
      const road = u.placeName.split(':')[0].trim();
      if (!road) continue;
      const list = byRoad.get(road) ?? [];
      list.push(u);
      byRoad.set(road, list);
    }
    const best = [...byRoad.entries()]
      .filter(([, g]) => g.length >= 2)
      .sort((a, b) => b[1].length - a[1].length || (a[0] < b[0] ? -1 : 1))[0];
    if (best) {
      const [road, group] = best;
      const topic = dominantTopicOf(group);
      raw.push({
        kind: 'feature',
        key: `road:${road}`,
        label: road,
        topic,
        count: group.length,
        score: group.length,
        memberIds: extensionIds(topic, new Set(group.map(u => u.id))),
      });
    }
    for (const topic of [...GEO_FEATURE_TOPICS].sort()) {
      const geoCast = geoByTopic.get(topic) ?? [];
      if (geoCast.length < THREAD_MIN_SCORE) continue;
      const wovenCast = wovenByTopic.get(topic) ?? [];
      if (geoCast.length / (geoCast.length + wovenCast.length) < FEATURE_GEO_SHARE) continue;
      raw.push({
        kind: 'feature',
        key: `geo:${topic}`,
        label: topic,
        topic,
        count: geoCast.length,
        score: geoCast.length,
        memberIds: geoCast.map(u => u.id),
      });
    }
  }

  // Topic candidates — the gated fallback: a topic qualifies
  // only on its geo-pool cast (the intersection rule). Index
  // depth ranks qualifying topics against each other; it can
  // no longer qualify one. The memberIds are the full cast in
  // hand (geo ∪ woven carriers), as detection's always were:
  // imports garnish a qualified thread, they just can't mint
  // it any more.
  for (const [topic, geoCast] of geoByTopic) {
    if (geoCast.length < THREAD_MIN_SCORE) continue;
    if (GEO_FEATURE_TOPICS.has(topic)) {
      // A geographic topic that FAILED its presence proof is
      // still a topic candidate (the intersection is real);
      // one that PASSED is the feature above, not both.
      const wovenCast = wovenByTopic.get(topic) ?? [];
      if (geoCast.length / (geoCast.length + wovenCast.length) >= FEATURE_GEO_SHARE) continue;
    }
    raw.push({
      kind: 'topic',
      key: topic,
      label: topic,
      topic,
      count: geoCast.length,
      score: geoCast.length + (args.indexSupport?.get(topic) ?? 0),
      memberIds: [...geoCast, ...(wovenByTopic.get(topic) ?? [])].map(u => u.id),
    });
  }

  // Cooldown (Decision 2): identity match against the newest
  // N records — on the record's anchorKey, or on its thread
  // name against the candidate's topic or label (records
  // written before anchorKey existed still cool the threads
  // they named). Detection-only: menu picks never consult
  // this (the caller applies candidates, not the default,
  // when the listener chooses).
  const records = args.driveRecords ?? [];
  const matches = (c: Omit<ThreadCandidate, 'cooled' | 'lastHeadlineIndex' | 'dated'>, r: RouteDriveRecord): boolean =>
    (r.anchorKey != null && r.anchorKey === c.key) ||
    (r.threadTopic !== null && (r.threadTopic === c.topic || r.threadTopic === c.label));
  const candidates: ThreadCandidate[] = raw.map(c => {
    let lastHeadlineIndex = Number.POSITIVE_INFINITY;
    for (let i = 0; i < records.length; i++) {
      if (matches(c, records[i])) {
        lastHeadlineIndex = i;
        break;
      }
    }
    return {
      ...c,
      cooled: lastHeadlineIndex < THREAD_COOLDOWN_DRIVES,
      lastHeadlineIndex,
      dated: c.memberIds.some(id => dateMemberIds.has(id)),
    };
  });
  // Menu order: class order, then ranking support, then label.
  candidates.sort(
    (a, b) =>
      THREAD_CLASS_ORDER.indexOf(a.kind) - THREAD_CLASS_ORDER.indexOf(b.kind) ||
      b.score - a.score ||
      // The date term (Dec 5, 2026): after score, before the
      // label tiebreak — an occasioned candidate wins a tie
      // inside its class, nothing more.
      (b.dated ? 1 : 0) - (a.dated ? 1 : 0) ||
      (a.label < b.label ? -1 : a.label > b.label ? 1 : 0) ||
      (a.key < b.key ? -1 : 1),
  );
  // The detection default: the first FRESH candidate in
  // class order (a cooled candidate is demoted below every
  // fresh one, across classes); when every candidate is
  // cooled, the least-recently-headlined wins — the cooldown
  // never forces a no-thread episode by itself.
  let defaultIndex = candidates.findIndex(c => !c.cooled);
  if (defaultIndex === -1 && candidates.length > 0) {
    defaultIndex = 0;
    for (let i = 1; i < candidates.length; i++) {
      if (candidates[i].lastHeadlineIndex > candidates[defaultIndex].lastHeadlineIndex) defaultIndex = i;
    }
  }
  return { candidates, defaultIndex };
}

/** The composed thread a candidate becomes (the composer's own construction of a resolution result). */
export function threadFromCandidate(c: ThreadCandidate): RouteThread {
  return {
    topic: c.topic,
    memberIds: [...c.memberIds],
    score: c.count,
    anchorKind: c.kind,
    anchorKey: c.key,
    label: c.label,
  };
}

/** Where a plan's final thread came from (the capture taxonomy, amendment). */
export type ThreadSource = 'menu-pick' | 'default-detected' | 'single-qualifier' | 'none';

/**
 * The thread menu's record — filed on the plan by the App
 * (menu builds) or by the composer (its own resolution, menu
 * never shown), and copied into the episode capture's plan
 * payload: what was offered, whether the listener was asked,
 * and how the final thread was arrived at.
 */
export interface ThreadMenuRecord {
  offered: { kind: ThreadAnchorKind; key: string; label: string; count: number }[];
  menuShown: boolean;
  source: ThreadSource;
  /** The final thread's anchorKey (null when the episode runs with no thread). */
  pickedKey: string | null;
}

/**
 * A settled menu outcome handed to the composer (the App's
 * staging → ComposeOptions.threadChoice): the candidate the
 * build composes on (null = "Just the road — no thread"),
 * with the menu record the plan files. A menu pick is a user
 * pick: exempt from the cooldown, and composition treats it
 * as the episode's thread in full.
 */
export interface ThreadChoice {
  candidate: ThreadCandidate | null;
  menu: ThreadMenuRecord;
}

/** The tie phrase a menu row speaks for its anchor class. */
export function threadTieLabel(kind: ThreadAnchorKind): string {
  switch (kind) {
    case 'destination':
      return 'your destination';
    case 'onroute':
      return 'on your road';
    case 'origin':
      return 'where you start';
    case 'feature':
      return 'the road itself';
    case 'topic':
      return 'on this drive';
  }
}

/**
 * The thread's one-line pitch (field fix F4, Nov 12, 2026 —
 * Erik: threads were "not very obvious or compelling… should
 * have been sold harder"): the stake of this thread on this
 * drive, by anchor class. Deterministic phrases over the
 * candidate's real facts — the pitch claims nothing the cast
 * does not hold, and it never names a story (the menu sells
 * the thread, not items; item promises are the preview's,
 * under the F2 protection gate).
 */
export function threadPitchLine(c: { kind: ThreadAnchorKind; topic: string | null }): string {
  switch (c.kind) {
    case 'destination':
      return 'it all ties off where you are headed';
    case 'onroute':
      return 'the ground mid-drive where the stories gather';
    case 'origin':
      return 'where you start, followed the whole way';
    case 'feature':
      return "the road's own story, mile by mile";
    case 'topic':
      return 'one story told in pieces along the road';
  }
}

/** One menu row's full label: name, tie, pitch, honest cast count ("Navy Century · your destination — it all ties off where you are headed · 8 stories on this drive"). */
export function threadOptionLabel(c: ThreadCandidate): string {
  return `${c.label} · ${threadTieLabel(c.kind)} — ${threadPitchLine(c)} · ${c.count} ${c.count === 1 ? 'story' : 'stories'} on this drive`;
}

// ------------------------------------------------------------
// Tone suggestion (Nov 7, 2026 — Erik's ruling: tone leaves the
// intake form and is SUGGESTED at the seam menu, the way threads
// have been since the Nov 5 re-anchor). Doctrine: no blind
// choices before the road and cast are known — a blind tone pick
// can be unservable, and tone is a soft lever, so it degrades
// silently and the listener concludes the control is fake. The
// composer consumes the final tone exactly as it consumed a
// picked tone (soft, selection-only); only WHEN and HOW the tone
// is chosen changes.

/** Qualification bar: a tone is suggestible when at least this many geo-cast members carry it as their PRIMARY tone. */
export const TONE_QUALIFY_MIN_CAST = 3;

/** One tone this drive can actually lean on, with its honest geo-cast count. */
export interface ToneAlternative {
  tone: string;
  castCount: number;
}

/**
 * The tone resolution over a drive's geo pool: the qualifying
 * tones (primary-tone distribution, ≥ TONE_QUALIFY_MIN_CAST
 * carriers), in menu order (cast count descending; ties break
 * by the closed vocabulary's own order, so the menu is stable),
 * the suggested tone (the plurality qualifier, or null), and
 * the prose tone's standing — an explicit ask outranks the ≥3
 * bar for ROW MEMBERSHIP (it may be offered with a thin cast),
 * but it never becomes the suggestion on its own: the
 * suggestion is always the cast's plurality qualifier.
 */
export interface ToneResolution {
  alternatives: ToneAlternative[];
  suggested: string | null;
  /** The prose-read tone, when it is in the closed vocabulary; null otherwise. */
  proseTone: string | null;
  /** The prose tone's primary-tone carriers in this cast (0 when proseTone is null). */
  proseCastCount: number;
  /** Whether the prose tone clears the qualification bar in this cast. */
  proseQualifies: boolean;
}

/**
 * Resolve the tone suggestion from the SAME geo pool the thread
 * resolver sees (partitionRoutePools' geoAll — the selectable
 * geo cast). Pure and offline. Primary tone only: a story's
 * secondary tone is a lean it can serve, not a vote for what
 * the drive IS — the distribution reads the cast's declared
 * registers, exactly the units' `tone` field.
 */
export function resolveToneSuggestion(args: {
  geoPool: LibraryUnit[];
  proseTone?: string | null;
}): ToneResolution {
  const counts = new Map<string, number>();
  for (const u of args.geoPool) {
    if (u.tone !== null) counts.set(u.tone, (counts.get(u.tone) ?? 0) + 1);
  }
  const vocabOrder = new Map<string, number>(ROUTE_TONES.map((t, i) => [t as string, i]));
  const alternatives = [...counts.entries()]
    .filter(([, n]) => n >= TONE_QUALIFY_MIN_CAST)
    .map(([tone, castCount]) => ({ tone, castCount }))
    .sort(
      (a, b) =>
        b.castCount - a.castCount ||
        (vocabOrder.get(a.tone) ?? Number.MAX_SAFE_INTEGER) - (vocabOrder.get(b.tone) ?? Number.MAX_SAFE_INTEGER),
    );
  const proseTone =
    args.proseTone != null && vocabOrder.has(args.proseTone) ? args.proseTone : null;
  const proseCastCount = proseTone !== null ? (counts.get(proseTone) ?? 0) : 0;
  return {
    alternatives,
    suggested: alternatives.length > 0 ? alternatives[0].tone : null,
    proseTone,
    proseCastCount,
    proseQualifies: proseTone !== null && proseCastCount >= TONE_QUALIFY_MIN_CAST,
  };
}

/** Where a plan's final tone came from (the capture taxonomy, tone suggestion, Nov 7, 2026). */
export type ToneSource = 'detected' | 'prose' | 'menu_pick' | 'none';

/**
 * The tone menu's record — filed on the plan by the App's seam
 * staging through ComposeOptions.toneMenu, and copied into the
 * episode capture's plan payload: what was offered, whether the
 * listener was asked, how the final tone was arrived at, and
 * the final tone itself. 'detected' = the listener kept the
 * cast's suggested lean; 'prose' = the listener kept the tone
 * their own typed words asked for; 'menu_pick' = the listener
 * changed the selection (another tone, or "No lean"); 'none' =
 * no menu, no lean — the build composed with no tone, byte-for-
 * byte today's no-tone behavior.
 */
export interface ToneMenuRecord {
  offered: ToneAlternative[];
  menuShown: boolean;
  source: ToneSource;
  /** The final tone the build composes with (null = no lean). */
  pickedTone: string | null;
}

/** One tone row's full label: name + honest cast count ("Reflective — leans on 9 of this drive's stories"). */
export function toneOptionLabel(a: ToneAlternative): string {
  const name = a.tone.charAt(0).toUpperCase() + a.tone.slice(1);
  return `${name} — leans on ${a.castCount} of this drive's ${a.castCount === 1 ? 'story' : 'stories'}`;
}

export interface ComposeOptions {
  nowMs: number;
  /**
   * Heard keys (place_key|angle) at STORY level (composer v3.1):
   * a key names the one telling that was heard — an unheard
   * angle of a heard place is NOT in this set and stays
   * selectable. The caller derives the set from the heard
   * ledger's filed story texts (heardKeysForStories).
   */
  heardKeys: Set<string>;
  /** Max stories in one plan (keeps a plan build bounded). */
  maxStories?: number;
  /** Hosted-filler units available as budget spackle (angle filler_hosted). */
  fillerUnits?: LibraryUnit[];
  /**
   * The tiling budget. The App always passes budgetSecFor(driveSec)
   * — the Routes drive-time estimate — and when present it is
   * AUTHORITATIVE over any arrival-derived budget. When absent,
   * an input arrival time (parser-only since Nov 3, 2026) still
   * tiles the plan in pure-function tests; with neither, the plan
   * fills to maxStories.
   */
  budgetSecOverride?: number;
  /**
   * The Routes drive-time estimate, seconds. The composer maps
   * path progress to expected time with it (release windows,
   * elastic bridge targets). When absent, the tiling budget is
   * the proxy — it is the drive time in the no-arrival case and
   * the travel window in the arrival case.
   */
  driveSec?: number | null;
  /**
   * Climax-only candidates (consolidation §4): units the
   * caller fetched in the ONE additional bounded fetch after a
   * first compose left the portal-climax slot open
   * (plan.portalClimaxSeeking). They join ONLY the portal-
   * climax evaluation pool — they never tile, never parent or
   * become portal hops, never open chapters. Absent on the
   * first compose of a build.
   */
  climaxOnlyUnits?: LibraryUnit[];
  /**
   * Member units (the member-fetch lever, Nov 4, 2026): full
   * story rows the caller fetched in the ONE bounded member
   * fetch after a compose left the plan's thread short of
   * seatable members (plan.wovenMembersSeeking), already
   * heard-filtered at read time. They join thread support as
   * real units (replacing the index promise that detected
   * the thread) and — through the caller's seating call,
   * which receives them alongside the fetched set — member
   * candidacy. They never tile, never parent or become
   * portal hops, and never join the climax pools: the member
   * fetch answers the seating pass, nothing else. Absent
   * until a build's member fetch has run.
   */
  memberUnits?: LibraryUnit[];
  /**
   * Index-level thread support (the member-fetch lever):
   * per topic, the county index's seatable woven depth NOT
   * already in hand (see wovenIndexSupportByTopic for the
   * counting rule and its heard caveat). Thread detection
   * qualifies topics on cast-in-hand plus this depth, so a
   * repeat commute's thread survives the corridor's
   * exhaustion. The caller recomputes it before every
   * compose with the build's growing fetched set; absent
   * (every pre-lever caller) detection is exactly what it
   * was, and no plan ever seeks a member fetch.
   */
  wovenIndexSupport?: ReadonlyMap<string, number>;
  /**
   * Partner registry for the partner-class rank term (v16.2
   * Slice 1): defaults to the shipped registry; tests inject
   * fixture partners. Only ACTIVE partners whose site the path
   * passes within their serve radius contribute — with the
   * shipped (dormant) registry the term is identically zero
   * and composition is exactly the pre-feature composer's.
   */
  partners?: readonly Partner[];
  /**
   * Profile topic weights for the profile rank term (v16.2
   * Slice 3): the caller's matchInputs().topics — declared
   * story-topic affinities at weight 1, inferred at their aged
   * confidence, already resolved by profile.ts at read time.
   * Absent (every pre-slice caller, the harness, a paused or
   * empty profile — matchInputs empties itself in both cases)
   * the term reads its neutral value for every unit and
   * composition is exactly the pre-feature composer's. The
   * term is a soft, selection-only signal (profileRank.ts owns
   * the doctrine): in every chain it joins it sits below the
   * family boundary, the partner class, the house class and
   * this drive's tone steer, so it reorders within a class and
   * never promotes across one.
   */
  profileTopics?: readonly { topic: string; weight: number }[];
  /**
   * Rider preset familiarity (Dec 13, 2026, W1): 'visitor'/'mixed'
   * adds the imagability term — name-recognition ground preferred,
   * house/register classes de-preferred, memorial never boosted.
   * Absent/'local' = neutral everywhere (parity).
   */
  riderFamiliarity?: RiderFamiliarity;
  /**
   * Rider preset length appetite (W0/W1): 'short' prefers short-cut
   * versions at non-keystone seats, 'deep' prefers full tellings.
   * Absent/'standard' = the density verdict stands (parity).
   */
  riderLength?: RiderLengthAppetite;
  /** Spoken rider acknowledgment for the preview (◆7), one line. */
  riderAck?: string | null;
  /**
   * Rider preset occupants (Dec 14, 2026 — kid tranche +
   * kid surfaces): 'kids' composing under the Family
   * audience opens the kid gate (kidAngles.kidGateOpen) —
   * kid tellings seat ranked first at their ground, kid
   * tissue/pool engage. Absent or any other occupants (and
   * 'kids' overridden to Standard/Unfiltered) the gate is
   * closed and composition is exactly the pre-tranche
   * composer's, kid rows on the shelf notwithstanding; the
   * bank/hosted safety fence still engages for kids
   * occupants under any audience. Occupants itself never
   * rides the RoutePlan/server JSON (preset-blind ◆3).
   */
  riderOccupants?: RiderOccupants;
  /** Non-location kid pool units (spot/counting/riddle/wonder/calm), fetched only under Kids. */
  kidUnits?: LibraryUnit[];
  /** Pre-rendered kid reaction clips; text bank is the floor when absent. */
  kidReactionUnits?: LibraryUnit[];
  /** Kid games heard inside the short cooldown (not twice one drive / not same next day). */
  kidRecentIds?: ReadonlySet<string>;
  /** Riddles/wonder heard inside their long decay — dead on repeat. */
  kidDeadIds?: ReadonlySet<string>;
  /** Road contexts present on this drive; derived from path/cast when absent. */
  kidContexts?: readonly KidContext[];
  /**
   * Prior route drives (addendum 2), newest first, with each
   * record's owed subjects ALREADY filtered against the current
   * heard ledger by the caller (routeHistory.stillOwedSubjects)
   * — the composer matches at most one against this build (see
   * selectPriorDrive) and feeds it to the spoken preview only.
   */
  driveRecords?: RouteDriveRecord[];
  /**
   * The thread menu's settled outcome (thread re-anchor
   * amendment, Nov 5, 2026): present when the build paused
   * after the cast fetch and the listener was offered the
   * drive's qualifying threads. The composer composes on the
   * chosen candidate (re-resolved against each compose's own
   * pools, so the lever's re-composes see the grown cast),
   * or on NO thread when the pick was "Just the road".
   * Absent (every non-menu caller): the composer resolves
   * the candidates itself and takes the detection default.
   */
  threadChoice?: ThreadChoice;
  /**
   * The tone menu's settled record (tone suggestion, Nov 7,
   * 2026): filed onto the plan verbatim for the episode
   * capture. The composer never reads it — the final tone
   * itself travels on the input, exactly as a picked tone
   * always did; this record is the seam's account of how that
   * tone was arrived at. Absent on plans composed without the
   * App's seam staging (harness/grader assemblies).
   */
  toneMenu?: ToneMenuRecord | null;
  /** The destination's library place_key when the build could derive one (addendum 2 matching). */
  destinationPlaceKey?: string | null;
  /**
   * Corridor lifetime telling counts (Nov 4, 2026, addendum
   * B): lifetime tellings per place, keyed by
   * normalizePlaceName(placeName) — the caller builds the map
   * from the cross-day heard ledger's place labels (the
   * ledger files topic = place name; see App.buildRoute). A
   * corridor stretch at CORRIDOR_TELLING_CAP retires: its
   * corridor rows leave route candidacy at partition. Absent
   * (the grader's synthetic worlds) → no retirements, and the
   * plan's corridorRetiredStretches is null.
   */
  corridorTellingCounts?: Map<string, number>;
  /**
   * Situating open (Dec 30, 2026, stage A): the corridor's
   * road summary as the Routes call returned it ("I-5 S"),
   * for the preview's whittle. A LABEL only — composition
   * never reads it; absent/null drops the corridor clause.
   */
  corridorName?: string | null;
  /**
   * Situating open (stage A): an origin label at
   * neighborhood/city grain when the caller has one. The
   * composer prefers the origin intro's own place name
   * (the ground truth in its cast) and falls back to
   * this; absent/null with no intro in hand drops the
   * origin clause.
   */
  originName?: string | null;
}

/**
 * ONE static composition pass at departure (v16.1: no re-planning,
 * no live bridge generation; v2: fairness, windows, portals).
 * Library-first tiling:
 *  1. partition the shelf — geographic stories (inside the
 *     corridor radii: 3 km of path for landmark class, 1.5 km
 *     for the rest), portal candidates (stories outside it);
 *     heard units and the greet/filler/intro angles are never
 *     served by the composer itself, and corridor rows of a
 *     stretch at its lifetime telling cap are retired here;
 *  2. SELECTION IS FAIR ACROSS THE PATH: candidates are bucketed
 *     by progress decile and picked round-robin — every stretch
 *     of the drive contributes before any stretch gets a second
 *     story — under the arrival/drive-time budget (a story that
 *     would overshoot the budget by more than half again is
 *     passed over for a shorter fit in its bucket);
 *  3. within a bucket, rank is tone match first (a user-chosen
 *     tone outranks angle class), then landmark angles over
 *     corridor angles (Erik's lean-away), then progress. A
 *     user-topic pool restriction applies before all of it, as
 *     in phase 1;
 *  4. (retired Nov 4, 2026 — welcome demotion: chapter openers
 *     no longer exist in route; bridges own chapter
 *     transitions, and plain intros serve only as Coverage
 *     Guarantee fill from the fetched set);
 *  5. portal hops: off-corridor units tied by shared topics to a
 *     chosen story, ≤ geoStories/3 (a quarter of story items),
 *     one per parent, inserted directly after the parent;
 *  6. bridges between consecutive units are ELASTIC — their
 *     target length comes from the anchor gap they span on the
 *     expected-time map — and every story carries its release
 *     window for the runner's position-anchored release;
 *  7. the pre-rendered reaction bank, sparingly: at most one
 *     reaction per three stories, at planned points only; a
 *     hosted filler still spackles a sub-60 s remainder.
 * Through-line (differentiator 2) layers onto the same pass,
 * never against it: thread detection on the pool (a rank nudge
 * beside tone in byRank — heard exclusion, budget tiling,
 * anchored windows and the portal caps are untouched),
 * a generalized climax sequenced as the closing story when
 * the early drive stays covered without it (addendum 4: the
 * candidate set is the final third plus any destination units,
 * on equal footing — a commute's climax is its strongest late
 * story, not its workplace), picked by the composer's standing
 * weight with a thread boost, and bridge contexts carrying
 * the thread + real plan facts into the elastic bridge text.
 * With no thread and no repositionable climax, the plan's
 * items, order and windows are exactly composer v2's; only the
 * preview item differs (it frames every plan).
 *
 * THE PRIORITY LADDER (consolidation §1, Erik, Nov 3, 2026 —
 * codified, not redesigned): the differentiator layer decides
 * in exactly this order, and nothing lower re-opens what a
 * higher rung settled —
 *   (1) composer v2 base + the Coverage Guarantee: the hard
 *       constraints live here (heard exclusion, budget,
 *       release windows, corridor) and are NOT re-ordered by
 *       anything below; the guarantee pass itself runs on the
 *       composed plan in the App (routeGapFill). Within this
 *       rung, composer v3 structures selection into ACTS by
 *       progress (opening <15%, middle chapters, climax act =
 *       the final third) with a per-act quality floor: a
 *       corridor-class candidate yields to a window-feasible
 *       landmark-class, thread-member, or portal alternative
 *       in its own act. The floor only DEFERS — gated passes
 *       are followed by a gates-off mop-up in the same pick
 *       order, so a yielded candidate still seats when
 *       nothing stronger took its budget — and the settled
 *       plan carries a compact acts summary into the
 *       decisions record. ROTATION (commit C) lives inside
 *       this rung as well, BELOW the thread: preferences
 *       among the base candidates driven by this route's own
 *       drive records — place recency, second-choice wins,
 *       and a scarcity-aware climax tiebreak. Rotation never
 *       overrides heard exclusion, the budget, the windows,
 *       or the portal bar; it only chooses among candidates
 *       the higher rungs left tied or near-tied;
 *   (2) thread selection — the detected thread, or the
 *       listener's own chosen topic (detectRouteThread);
 *   (3) climax placement — the in-corridor generalized climax,
 *       or the ONE off-route portal climax that clearly beats
 *       it (consolidation §4);
 *   (4) preview / previously / wrap-up context assembly —
 *       narration facts only, assembled from the settled plan;
 *       they never feed back into selection.
 * The route_plan_started telemetry carries the ladder's
 * decisions record so any single plan can be audited against
 * this order after the fact.
 *
 * Composer v3.1 (Erik, Nov 4, 2026) changes the heard
 * predicate's granularity, nothing else in the ladder: heard
 * exclusion is STORY-level (opts.heardKeys names tellings,
 * derived by the caller from the ledger's filed texts — see
 * heardKeysForStories), so an unheard angle of a heard place
 * is a full candidate — it counts toward thread support,
 * climax eligibility and scarcity, and the portal pools —
 * while the sweep seats at most ONE telling per place per
 * plan, so the new depth spends across drives, never twice
 * in one episode. Rotation's place-level rules (recency)
 * still read the drive records' subjects: a place heard
 * yesterday yields today even when it holds an unheard
 * angle, exactly as commit C specified.
 *
 * Welcome demotion (Erik, Nov 4, 2026): plain neighborhood
 * intros no longer seat as chapter openers — the opener lane
 * (and rotation's opener-variation rule, which lived inside
 * it) retired. Bridges own chapter transitions: the item
 * builder bridges every consecutive story pair, so a seam an
 * opener used to sit on is covered by the pair bridge of the
 * stories that now stand adjacent. Intros serve a route only
 * as Coverage Guarantee fill (routeGapFill reads the fetched
 * set directly); the greet variant never tiles anywhere in
 * route. Freeform's welcome system is untouched.
 *
 * Narrative arc (Erik, Dec 30, 2026 — stages A+B+C, from the
 * route narrative-arc audit): route mode situates first and
 * tells a story with a thread, not a queue. (A) The preview
 * opens with a familiarity-gated welcome and a whittle
 * (city → origin neighborhood → corridor → destination →
 * thread) ahead of the standing promise beats, and the
 * origin neighborhood intro seats as item 2 when unheard
 * and window-feasible — the Nov 4 demotion reversed for
 * the opening only, capped at one, budget-reserved before
 * the sweep. (B) With a thread, members and landmark-class
 * stories get first claim on three quarters of the budget
 * (decile fairness demoted to the dead-stretch floor the
 * unrestricted sweep + Coverage Guarantee enforce),
 * threadRank rises above tone/profile for a non-user-chosen
 * tone, an entertainment quality term (storyShape presence
 * + shape) joins byRank, and the strongest window-feasible
 * landmark/thread story in the opening act opens — corridor
 * only if nothing else, doom try-and-verify on the reorder.
 * No-thread composition is unchanged (parity guard).
 * (C) Premise/turn/payoff are designated from protected
 * members at compose; bridges into turn and payoff are
 * obligated to call back the premise; the wrap-up closes
 * on it. The live-authored preview variant sits behind the
 * narration seam OFF (credits depleted); the template is
 * the shipped path.
 *
 * Corridor lifetime cap + landmark radius (Erik, Nov 4,
 * 2026, addendum B): a corridor stretch retires after
 * CORRIDOR_TELLING_CAP lifetime tellings across all its
 * angles (opts.corridorTellingCounts, from the caller's
 * cross-day ledger), and landmark-class candidates are
 * geographic out to twice the corridor path radius — a
 * landmark he keeps passing wins the slot over a fourth
 * telling of a highway stretch. Both are partition/fetch
 * predicates; the ladder below them is unchanged.
 *
 * Woven thread support (Erik, Nov 4, 2026): thread
 * detection's pool is the selectable geo pool UNION the
 * woven-eligible off-route units — an eligible story on a
 * topic is real support for that topic's thread even though
 * it can never tile the corridor, because the seated-
 * members pass (seatWovenMembers, which runs after the
 * Coverage Guarantee in the build staging) can seat it as
 * an episode member, and the portal-climax rung can crown
 * it. Detection with no eligibility flags anywhere is
 * exactly the pre-feature detection.
 *
 * Member-fetch lever (Erik, Nov 4, 2026): the production
 * acceptance battery showed the union above starving on a
 * repeat commute — detection and candidacy saw only the
 * FETCHED set (~53 eligible units, the same every drive),
 * while the county index the app already ships held the
 * depth (Coast 58, Navy Century 51, Food & Drink 55 at
 * audit eligibility). Detection now also counts the
 * caller-supplied index support (opts.wovenIndexSupport),
 * and a plan whose thread cannot seat WOVEN_MEMBER_CAP
 * members from what is in hand declares
 * wovenMembersSeeking: the caller answers with ONE bounded
 * member fetch (selectMemberFetchEntries — landmark-class,
 * eligible, on-topic, off-corridor, capped reads) and a
 * single re-compose with the survivors as opts.
 * memberUnits. Exactly one fetch, like the portal climax's;
 * seating rules never change, only the supply does.
 *
 * Thread-carried episodes (Erik, Nov 4, 2026): the lever's
 * acceptance battery isolated the remaining failure as a
 * COMPOSITION rule, not supply — members could fill an
 * episode's silence but never BE the episode, so a corridor
 * heard to exhaustion produced no episode at all despite a
 * detected thread and fetched members. The exhausted-case
 * rule: when the post-guarantee plan's geo-anchored
 * coverage (stories + guarantee fills, members excluded)
 * covers less than half the drive (THREAD_CARRIED_FLOOR),
 * the staging assesses the plan thread-carried
 * (assessThreadCarried) and the seating pass runs again in
 * its anchoring mode — members may anchor the episode
 * along the timeline under a raised cap, and the strongest
 * member takes the climax position when the road offered
 * none. The composer only PREDICTS the mode here (its own
 * geo coverage sets wovenMemberNeed, the seat count the
 * member fetch provisions for); the assessment itself is
 * the staging's, on the guaranteed plan. Below the floor
 * is the only behavioral delta — a geo-healthy plan is
 * composed, fetched, and seated exactly as before.
 * The plan is a value, not a promise: nothing here touches the
 * network, so the harness can prove every invariant offline.
 */
export function composeRoutePlan(
  units: LibraryUnit[],
  path: GeoPoint[],
  destination: GeoPoint,
  destinationName: string,
  input: ParsedRouteInput,
  opts: ComposeOptions,
): RoutePlan {
  const maxStories = opts.maxStories ?? 40;
  // The day-of-year bank partition (Dec 6, 2026): units
  // stamped dayBank are today's bank tellings, fetched by
  // identity for this build. They are partitioned OUT of
  // every place pool before the pools form — a bank
  // telling's only seat is the bank's filler seat (below),
  // so it can never displace place content — and a bank
  // unit whose telling ALSO stands in the window cast is
  // dropped outright: the place seat is the telling's
  // home, and a ground serve is the day's date beat (the
  // precedence the bank stands down under). allUnits keeps
  // the full cast for the item loop's anniversary stamps.
  const allUnits = units;
  const placeUnits = units.filter(u => u.dayBank == null);
  const placeUnitIds = new Set(placeUnits.map(u => u.id));
  // Kid rows never take the bank seat (Dec 14, 2026), at any
  // gate — a bank registry that ever names a kid angle finds
  // the seat shut here, whatever the caller fetched.
  const bankUnits = units.filter(
    u => u.dayBank != null && !placeUnitIds.has(u.id) && !isKidAngle(u.angle),
  );
  units = placeUnits;
  // Audience coloring (Nov 5, 2026): the rating this build
  // composes under. 'family' engages the class machinery
  // below (hard-exclusion at partition, the rank term, the
  // tone stand-down, gist suppression); 'standard' leaves
  // every one of those terms at exactly zero, so a Standard
  // plan's composition is byte-identical to the pre-feature
  // composer on the same inputs.
  const audience: RouteAudience = input.audience ?? 'standard';
  const family = audience === 'family';
  // Kid surfaces (Dec 14, 2026): tissue/pool require Kids
  // occupants under the Family rating. The safety fence for
  // lanes that bypass partition (day bank, hosted filler)
  // engages for Family OR kids occupants — a Standard override
  // may choose adult stories, it may not seat a spooky bank
  // telling in a car the preset says holds kids.
  const kidsInCar = opts.riderOccupants === 'kids' && family;
  const fenceFamily = family || opts.riderOccupants === 'kids';
  const fenceRank = (u: LibraryUnit): number => (fenceFamily ? familyRankOf(u) : 0);
  const progressCache = new Map<string, number>();
  const prog = (u: LibraryUnit): number => {
    let p = progressCache.get(u.id);
    if (p === undefined) {
      p = progressAlongPath({ lat: u.lat, lng: u.lng }, path);
      progressCache.set(u.id, p);
    }
    return p;
  };
  // The candidate partition (thread re-anchor, Nov 5, 2026:
  // extracted verbatim into partitionRoutePools so the App's
  // thread menu resolves candidates from the SAME pools this
  // compose will tile — the menu can only offer threads the
  // composer itself could detect on this cast). The rules
  // live there: corridor membership at the class-aware radii
  // (addendum B), the corridor lifetime cap's retired
  // stretches, the heard filter collecting priorHeard (the
  // opening preview's "Previously on Miles" subjects), the
  // welcome-demotion and greet/filler exclusions, and the
  // Family hard-exclusion rung (Nov 5, 2026: a hard-class
  // unit is out of EVERY lane, because every pool draws from
  // geoAll / portalAll).
  const kids = kidGateOpen(opts.riderOccupants, audience);
  const { geoAll, portalAll, priorHeard, skippedHeard, retiredStretches } = partitionRoutePools(units, path, destination, {
    heardKeys: opts.heardKeys,
    corridorTellingCounts: opts.corridorTellingCounts,
    audience,
    riderOccupants: opts.riderOccupants,
  });

  const topicSet = new Set(input.topics);
  const topicMatches = topicSet.size > 0 ? geoAll.filter(u => u.topics.some(t => topicSet.has(t))) : [];
  // Kid tellings are the Kids preset's point, not a topic
  // pick: a topic restriction never pools them out (their
  // tags may also be unregistered until the tranche regen).
  const pool =
    topicMatches.length > 0
      ? kids
        ? [...topicMatches, ...geoAll.filter(u => isKidAngle(u.angle) && !topicMatches.includes(u))]
        : topicMatches
      : geoAll;
  const topicsMatched = topicMatches.length > 0;

  // Through-line (differentiator 2): detect the thread on the
  // selectable pool, before selection — its only powers are a
  // rank nudge below and the bridge context at item build time.
  // It never touches heard exclusion, the budget, the windows,
  // or the caps.
  //
  // Woven support (Nov 4, 2026 — seated members): the
  // detection pool also carries the WOVEN-ELIGIBLE off-route
  // units (the fetched portal pool's presence-cleared
  // members). A thread is something the EPISODE can sustain,
  // and since the seated-members build an eligible off-route
  // story on the thread's topic is real episode material —
  // it can hold a seat in a silent gap (seatWovenMembers,
  // after the Coverage Guarantee) and contest the portal
  // climax. The union is exactly the support the v3.1 woven
  // simulations (commits F + the seated follow-up) modeled:
  // thread detection over corridor ∪ woven. Units without
  // the eligibility flag (every pre-feature caller) add
  // nothing, so detection is unchanged for them.
  //
  // Member-fetch lever (Nov 4, 2026): member units the
  // caller already fetched join the support union as real
  // units. Under the pre-re-anchor detection (the blind-pick
  // path below) they also lent the thread their topics, and
  // the caller-supplied index support could qualify one on
  // the county's depth when the fetched cast ran thin — the
  // exhausted-corridor case (see detectRouteThread).
  const wovenSupport = [
    ...portalAll.filter(u => u.wovenEligible === true),
    ...(opts.memberUnits ?? []).filter(u => u.wovenEligible === true && !isKidAngle(u.angle)),
  ];

  // Thread determination (thread re-anchor, Nov 5, 2026).
  // Three paths, in precedence order:
  //  1. The menu's settled choice (opts.threadChoice): the
  //     build composes on the picked candidate — re-resolved
  //     against THIS compose's own pools, so the lever's
  //     re-composes see the grown cast — or on no thread when
  //     the pick was "Just the road". A menu pick is a user
  //     pick: cooldown-exempt by construction (the resolver
  //     is consulted for membership only, never the default).
  //  2. The legacy blind-pick path (input.topics non-empty):
  //     detection over the topic-restricted pool, exactly as
  //     before the re-anchor — the harness's blind-pick-era
  //     contracts and any caller's explicit topics keep their
  //     meaning. The App no longer produces this input (the
  //     menu replaced the chips); it is not a user surface.
  //  3. The re-anchored detection: resolve the drive's
  //     candidates from the full selectable geo pool and take
  //     the default (class order, cooldown demotion applied).
  //     The plan files the menu record of what was offered,
  //     so capture can read the detection's own menu even
  //     when no listener was ever asked.
  // On This Day (Dec 5, 2026): the build's date, read off
  // the composer's own clock in the driver's local calendar.
  // Every date term below is a preference at equal fit; when
  // no pool unit carries this date they all read neutral and
  // the build is arithmetically the pre-feature build.
  const today = monthDayOf(opts.nowMs);
  const resolveArgs = {
    geoPool: geoAll,
    wovenSupport,
    path,
    destination,
    destinationPlaceKey: opts.destinationPlaceKey ?? null,
    indexSupport: opts.wovenIndexSupport,
    driveRecords: opts.driveRecords,
    today,
  };
  let thread: RouteThread | null;
  let threadMenu: ThreadMenuRecord | null;
  if (opts.threadChoice !== undefined) {
    const choice = opts.threadChoice;
    threadMenu = choice.menu;
    if (choice.candidate) {
      const live = resolveThreadCandidates(resolveArgs).candidates.find(c => c.key === choice.candidate!.key);
      thread = threadFromCandidate(live ?? choice.candidate);
    } else {
      thread = null;
    }
  } else if (input.topics.length > 0) {
    thread = detectRouteThread([...pool, ...wovenSupport], input.topics, opts.wovenIndexSupport, today);
    threadMenu = null;
  } else {
    const resolution = resolveThreadCandidates(resolveArgs);
    const def = resolution.defaultIndex >= 0 ? resolution.candidates[resolution.defaultIndex] : null;
    thread = def ? threadFromCandidate(def) : null;
    threadMenu = {
      offered: resolution.candidates.map(c => ({ kind: c.kind, key: c.key, label: c.label, count: c.count })),
      menuShown: false,
      source: !thread ? 'none' : resolution.candidates.length === 1 ? 'single-qualifier' : 'default-detected',
      pickedKey: thread?.anchorKey ?? null,
    };
  }
  const threadMemberIds = new Set(thread?.memberIds ?? []);

  // "Previously on Miles", drive level (addendum 2): with the
  // thread known, match at most one prior drive — same
  // destination first, same thread second — for the opening
  // preview's continuity nod. A record whose thread and owed
  // list are both empty carries nothing the preview can say.
  // The thread's continuity identity for record matching:
  // its topic when it carries one, else its anchor label —
  // the same name the drive record will store (the runner
  // writes threadTopic exactly this way), so an anchored
  // thread's drives still find each other across builds.
  const threadIdentity = thread ? (thread.topic ?? thread.label) : null;
  const priorDriveRecord = opts.driveRecords?.length
    ? selectPriorDrive(opts.driveRecords, {
        destinationPlaceKey: opts.destinationPlaceKey ?? null,
        destinationName,
        threadTopic: threadIdentity,
      })
    : null;
  const priorDrive =
    priorDriveRecord && (priorDriveRecord.threadTopic !== null || priorDriveRecord.owedSubjects.length > 0)
      ? { threadTopic: priorDriveRecord.threadTopic, stillOwedSubjects: priorDriveRecord.owedSubjects.slice(0, 2) }
      : null;

  // Rotation state (composer v3, commit C): this route's own
  // recent drives — the records relevance-tiered exactly like
  // selectPriorDrive (destination key, then destination name,
  // then thread topic), newest-first as stored, windowed to
  // the last 3. The head of the window is the immediately
  // prior drive on this route. Place identity is the
  // normalized place name, the drive records' own currency.
  const routeRecords: RouteDriveRecord[] = (() => {
    const recs = opts.driveRecords ?? [];
    if (recs.length === 0) return [];
    const key = opts.destinationPlaceKey ?? null;
    if (key) {
      const byKey = recs.filter(r => r.destinationPlaceKey !== null && r.destinationPlaceKey === key);
      if (byKey.length > 0) return byKey;
    }
    const wanted = normalizePlaceName(destinationName);
    if (wanted) {
      const byName = recs.filter(r => normalizePlaceName(r.destinationName) === wanted);
      if (byName.length > 0) return byName;
    }
    const topic = threadIdentity;
    if (topic) return recs.filter(r => r.threadTopic !== null && r.threadTopic === topic);
    return [];
  })();
  const recentRouteRecords = routeRecords.slice(0, 3);
  const playedOnLastDrive = new Set(
    (recentRouteRecords[0]?.playedSubjects ?? []).map(normalizePlaceName),
  );
  const playedRecently = new Set(recentRouteRecords.flatMap(r => r.playedSubjects).map(normalizePlaceName));

  // Budget: the caller-supplied drive-time budget (budgetSecFor)
  // wins whenever present — since Nov 3, 2026 it is the ONLY
  // budget the App ever builds with. An input arrival time tiles
  // the plan only when no override was passed (pure-function
  // tests); without either, maxStories is the only cap.
  const budgetSec =
    opts.budgetSecOverride ??
    (input.arrivalTimeMs !== null
      ? Math.max(60, Math.round((input.arrivalTimeMs - opts.nowMs) / 1000))
      : Number.POSITIVE_INFINITY);
  // Expected-time map for windows + elastic bridges: the Routes
  // drive time when the caller passes it, else the budget (the
  // drive time in the no-arrival case, the travel window in the
  // arrival case), else a floor under the pool's own length.
  const driveDur =
    opts.driveSec ?? (Number.isFinite(budgetSec) ? budgetSec : Math.max(600, pool.reduce((s, u) => s + u.durationSec, 0)));

  // Situating open (Dec 30, 2026, stage A — Erik approved):
  // the origin neighborhood intro seats as item 2, directly
  // after the preview, when unheard and window-feasible.
  // This reverses the Nov 4 welcome demotion for the
  // OPENING only, capped at one: intros still never tile,
  // never open chapters, and serve elsewhere only as
  // Coverage Guarantee fill. The candidate is the nearest
  // intro to the origin point inside the opening act and
  // the corridor radius — the ground the drive sets out
  // from. Its duration is RESERVED against the budget
  // before the sweep (it displaces the marginal story,
  // never rides leftover), its place joins the one-telling-
  // per-place set, and every downstream pass (portal
  // safety, doom, promise discipline) prices it in the
  // sequence like any story. Window-feasible means its
  // window is still open when the preview ends at the
  // serial model's pace. Fences: a finite budget of at
  // least ten minutes (a short hop is all preview), the
  // intro at most a quarter of the budget, never memorial,
  // never a house, Family hard-exclusion honored, and no
  // seat under Kids (the kid welcome owns that ground).
  // The origin NAME for the preview's whittle is read off
  // the same nearest intro heard or not — where the drive
  // sets out from is a fact either way — falling back to
  // the caller's label.
  const originPoint = path[0] ?? destination;
  const originIntros = units
    .filter(
      u =>
        u.angle === 'neighborhood_intro' &&
        prog(u) <= ACT_OPENING_END &&
        haversineM({ lat: u.lat, lng: u.lng }, originPoint) <= CORRIDOR_PATH_RADIUS_M,
    )
    .sort(
      (a, b) =>
        haversineM({ lat: a.lat, lng: a.lng }, originPoint) -
          haversineM({ lat: b.lat, lng: b.lng }, originPoint) ||
        prog(a) - prog(b) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  const originName = originIntros[0]?.placeName ?? opts.originName ?? null;
  const originIntro: LibraryUnit | null =
    !kidsInCar && Number.isFinite(budgetSec) && budgetSec >= 600
      ? (originIntros.find(
          u =>
            !opts.heardKeys.has(u.id) &&
            !u.memorial &&
            !isHouseStory(u) &&
            !(family && familyHardExcluded(u)) &&
            u.durationSec <= budgetSec * 0.25 &&
            storyWindow(prog(u), u.durationSec, driveDur).expire * driveDur >=
              SERIAL_PREVIEW_EST_SEC * SERIAL_PACE_SAFETY,
        ) ?? null)
      : null;

  // Rank within a bucket: tone match (user-chosen) → angle class
  // → progress. Two coloring amendments ride this rank (Nov 5,
  // 2026): the tone read is the EFFECTIVE tone (under Family a
  // spooky/somber pick stands down — see effectiveRouteTone),
  // and the Family rank term LEADS the chain in a Family build
  // — clean before gray — because the rating is the drive's
  // content boundary and tone steers inside a class; a term
  // seated after toneRank could never flip a tone-conflicted
  // pair, which is precisely the pair the de-preference
  // exists for. Gated on the build being Family, so in
  // Standard every added term is identically 0 and the chain
  // is arithmetically today's.
  const steerTone = effectiveRouteTone(input);
  const toneRank = (u: LibraryUnit): number =>
    steerTone && (u.tone === steerTone || u.toneSecondary === steerTone) ? 0 : 1;
  const familyRank = (u: LibraryUnit): number =>
    u.generatedKid ? (kidsInCar ? -1 : 2) : family ? familyRankOf(u) : 0;
  // Partner class (v16.2 Slice 1, Nov 16, 2026): a unit in an
  // ACTIVE partner's frozen, approved set wins its bucket when
  // this drive passes within the partner's serve radius of the
  // partner's site — the route form of the pilot's core promise
  // (the partner's approved telling of their own property,
  // told first on their ground). The term sits directly under
  // the Family boundary (a safety boundary outranks a business
  // one) and ABOVE the house demotion: the demotion is an
  // ordering backstop for generic registry houses, and a
  // partner house museum must not be sunk by it on its own
  // ground. It outranks tone and thread for the same reason —
  // those are taste; this is a commitment. Radius-bounded by
  // construction: the path-proximity set is computed once per
  // compose, a partner whose site the drive does not approach
  // contributes nothing, and with no active partner in range
  // every unit reads 1, so the chain is arithmetically today's.
  const partnerList = opts.partners ?? PARTNERS;
  const pathActivePartners = new Set(
    activePartners(partnerList)
      .filter(p => distanceToPathM({ lat: p.site.lat, lng: p.site.lng }, path) <= p.serveRadiusM)
      .map(p => p.id),
  );
  const partnerRank = (u: LibraryUnit): number => {
    if (pathActivePartners.size === 0) return 1;
    const owner = partnerForUnit(u.id, partnerList);
    return owner && pathActivePartners.has(owner.id) ? 0 : 1;
  };
  // Profile signal (v16.2 Slice 3, Nov 16, 2026): the stored
  // taste profile as a soft rank term, the tone lever's
  // sibling — selection-only, fed by the caller's declared +
  // inferred story-topic affinities (profileRank.ts owns the
  // doctrine and the fences). It sits directly under toneRank
  // in every chain it joins: a stored taste yields to the
  // steer the listener chose for THIS drive, and both yield
  // to the structural terms above them (family boundary,
  // partner class, house class). A unit's term is 1 − its
  // strongest topic weight, so a declared match (0) beats an
  // inferred one (0 < term < 1) beats no match (1) — and with
  // no weights at all every unit reads 1, the neutral value,
  // and the chains are arithmetically today's.
  const profileWeights = profileWeightMap(opts.profileTopics);
  const profileRank = (u: LibraryUnit): number => profileRankOf(u.topics, profileWeights);
  // Rider familiarity (Dec 13, 2026, W1 — the imagability
  // principle as a serving weight, visitors in the car only):
  // landmark / neighborhood-intro angles and canonical-topic
  // tellings read 0 (a name guests will know), house/register
  // classes read 2, everything else the neutral 1. Memorial
  // ground is NEVER boosted (spec §10) — it reads neutral, so a
  // visitor term can never promote a memorial as a landmark.
  // Sits directly under profileRank: structural terms still win.
  // Local/absent reads 1 for every unit — arithmetically parity.
  const riderVisitor = opts.riderFamiliarity === 'visitor' || opts.riderFamiliarity === 'mixed';
  const familiarityRank = (u: LibraryUnit): number => {
    if (!riderVisitor || u.memorial) return 1;
    if (isHouseStory(u) || u.topics.includes('Architecture')) return 2;
    if (
      u.angle.startsWith('landmark') ||
      u.angle === 'neighborhood_intro' ||
      u.topics.some(t => (ROUTE_TOPICS as readonly string[]).includes(t))
    )
      return 0;
    return 1;
  };
  const threadRank = (u: LibraryUnit): number => (threadMemberIds.has(u.id) ? 0 : 1);
  // Thread-first selection (Dec 30, 2026, stage B — Erik
  // approved): when the plan has a thread and the tone was
  // NOT user-chosen (a detected suggestion the listener
  // merely kept, or no tone at all), thread membership
  // outranks tone/profile/familiarity in the taste chain —
  // the thread is the episode's subject, and a suggested
  // mood does not outvote it. A tone the listener actually
  // chose (menu pick or their own prose; a tone with no
  // menu record at all reads as chosen, the conservative
  // direction for pre-menu callers) keeps its standing
  // precedence exactly. No thread → the chain is today's,
  // term for term (the parity guard).
  const toneUserChosen = opts.toneMenu
    ? opts.toneMenu.source === 'menu_pick' || opts.toneMenu.source === 'prose'
    : input.tone !== null;
  const threadFirst = thread !== null && !toneUserChosen;
  const tasteRank = (a: LibraryUnit, b: LibraryUnit): number =>
    threadFirst
      ? threadRank(a) - threadRank(b) ||
        toneRank(a) - toneRank(b) ||
        profileRank(a) - profileRank(b) ||
        familiarityRank(a) - familiarityRank(b)
      : toneRank(a) - toneRank(b) ||
        profileRank(a) - profileRank(b) ||
        familiarityRank(a) - familiarityRank(b) ||
        threadRank(a) - threadRank(b);
  // Entertainment / first-tell quality (stage B): the
  // shelf's own audited shape data (storyShape — presence
  // band + narrative shape class per telling) as a rank
  // term, so thread-first selection draws from compelling
  // stock instead of merely on-topic stock. Presence leads
  // (a telling that puts the listener THERE), shape
  // follows (scene/question-led over chronicle over
  // plaque). Existing data only — an unregistered telling
  // reads the registry's neutral middle, and memorial
  // ground reads neutral too (never boosted as
  // entertainment, the familiarity term's precedent).
  // Gated on a thread existing: no-thread composition is
  // arithmetically today's (parity guard).
  const qualityRank = (u: LibraryUnit): number => {
    if (!thread || u.memorial) return 6;
    const s = storyShapeFor(u.placeKey, u.angle);
    const presence = s.presenceBand === 'present' ? 0 : s.presenceBand === 'thin' ? 1 : 2;
    const shape =
      s.shapeClass === 'scene' || s.shapeClass === 'question-led'
        ? 0
        : s.shapeClass === 'then-now'
          ? 1
          : s.shapeClass === 'chronicle'
            ? 2
            : 3;
    return presence * 4 + shape;
  };
  // Kid rank (Dec 14, 2026): under the Kids preset a kid
  // telling ranks FIRST at its ground — ahead of partner,
  // house, tone, profile and thread terms, behind only the
  // Family boundary (adult-clean fill behind kid tellings;
  // a gray adult telling still yields to a clean one). The
  // kid-vs-kid sub-order (landmark, welcome, corridor) rides
  // directly beneath it. Gate closed the partition holds no
  // kid rows and both terms read their neutral value for
  // every unit — arithmetically parity.
  const kidRank = (u: LibraryUnit): number => (kids && isKidAngle(u.angle) ? 0 : 1);
  const kidSubRank = (u: LibraryUnit): number => (kids ? kidAngleRank(u.angle) : 1);
  // On This Day (Dec 5, 2026): the GPS-triggered shape as a
  // rank term — at its own ground on its own date, the
  // anniversary telling outranks an undated telling of EQUAL
  // fit. The term sits last in the selection chain, directly
  // above raw position (prog): every structural and taste
  // term outranks it, and below the thread rung in the
  // climax chain it argues without re-opening thread
  // selection. Parity: no dated unit in the pool → every
  // unit reads 1 → the chains are today's chains.
  const dateRank = (u: LibraryUnit): number => dateRankOf(u, today);
  // House demotion (field fix F1, Nov 12, 2026): the house /
  // architecture class sorts below everything else it competes
  // with — Erik's ruling after the Nov 12 drive chained four
  // registry spec houses. The term sits directly under the
  // Family boundary (a content boundary outranks taste) and
  // ABOVE tone and thread: thread membership is not an
  // exemption, and neither is a tone match. Ordering only — a
  // house still seats when nothing stronger competes.
  const byRank = (a: LibraryUnit, b: LibraryUnit): number =>
    familyRank(a) - familyRank(b) ||
    kidRank(a) - kidRank(b) ||
    kidSubRank(a) - kidSubRank(b) ||
    partnerRank(a) - partnerRank(b) ||
    houseRank(a) - houseRank(b) ||
    tasteRank(a, b) ||
    qualityRank(a) - qualityRank(b) ||
    angleClassRank(a.angle) - angleClassRank(b.angle) ||
    dateRank(a) - dateRank(b) ||
    prog(a) - prog(b);

  // Fair selection: round-robin across progress deciles. An
  // overshoot-skipped candidate yields to its bucket's next fit.
  const buckets = new Map<number, LibraryUnit[]>();
  for (const u of pool) {
    const b = progressBucket(prog(u));
    const list = buckets.get(b) ?? [];
    list.push(u);
    buckets.set(b, list);
  }
  for (const list of buckets.values()) list.sort(byRank);

  // Acts (composer v3, commit B): per-act portal availability
  // for the quality floor — an off-corridor unit whose
  // projected progress falls in the act and which shares a
  // topic with the act's selectable pool counts as a portal
  // alternative for that act. Whether it ultimately hops is
  // the portal pass's business; if it never lands, the mop-up
  // sweep below can still seat the yielded candidate.
  const actOf = (u: LibraryUnit): number => actIndexForProgress(prog(u));
  const poolTopicsByAct: Set<string>[] = [new Set(), new Set(), new Set()];
  for (const u of pool) for (const t of u.topics) poolTopicsByAct[actOf(u)].add(t);
  const portalAltInAct = [false, false, false];
  for (const u of portalAll) {
    const a = actOf(u);
    if (u.topics.some(t => poolTopicsByAct[a].has(t))) portalAltInAct[a] = true;
  }
  // Floor substitutions by act: set when a bucket scan that
  // passed over a yielded candidate seats a pick instead.
  const floorSubByAct = [false, false, false];

  const chosen: LibraryUnit[] = [];
  const chosenIds = new Set<string>();
  // One telling per place per plan (composer v3.1): with
  // story-level heard granularity, a place can offer several
  // unheard angles to the SAME plan — the sweep seats at most
  // one of them. The other angles stay unheard for a future
  // drive; that rotation across drives is the depth the
  // shelf's angles exist for.
  const chosenPlaces = new Set<string>();
  // Spliced-audio cap (Dec 30, 2026 — Erik approved; see
  // splicedAudio.ts): at most ONE landmark_archival* /
  // landmark_ambient* telling per plan, both stems combined
  // — one spliced-audio surprise per tour. The sweep tracks
  // the seat here; every later door into the sequence
  // (portal climax, portal hops, date filler, day bank)
  // re-reads the sequence itself, and the passes after
  // compose (woven members, Coverage Guarantee fill) read
  // the settled plan, so no lane can seat a second surprise
  // around this flag.
  let splicedSeated = false;
  // Leading-question ration (Dec 31, 2026 — Erik approved;
  // see leadingQuestion.ts): at most TWO
  // landmark_leading_question* tellings per plan, never
  // adjacent in the story sequence. Unlike the spliced
  // cap, adjacency is positional: the sweep judges a
  // candidate at the seat it would take in route order
  // (chosen sorted as playback will sort it), and a
  // candidate refused only for adjacency is passed over
  // WITHOUT consuming — a plain story seating between
  // the two quiz opens on a later pass makes the seat
  // lawful. The cap itself is permanent: a third leading
  // candidate is consumed like a sibling angle. Every
  // later door (portal climax, portal hops, date filler,
  // day bank) re-reads the sequence itself, the passes
  // after compose (woven members, Coverage Guarantee
  // fill) read the settled plan, and a final enforcement
  // pass before settleDoom removes any offender a reorder
  // or removal pass seated into adjacency.
  const leadingSeatOkInChosen = (cand: LibraryUnit): boolean => {
    if (!isLeadingQuestionAngle(cand.angle)) return true;
    const ordered = [...chosen].sort((a, b) => prog(a) - prog(b) || byRank(a, b));
    let at = ordered.findIndex(
      u => prog(u) > prog(cand) || (prog(u) === prog(cand) && byRank(u, cand) > 0),
    );
    if (at === -1) at = ordered.length;
    return canSeatLeadingQuestionAt(
      ordered.map(u => u.angle),
      at,
    );
  };
  // Situating open (stage A): the origin intro's place is
  // spoken for before the sweep — one telling per place
  // binds it exactly as it binds a story — and its
  // duration is reserved in `total` below, so the sweep
  // tiles around the opening it will actually sound.
  if (originIntro) chosenPlaces.add(originIntro.placeKey);
  // Fit-skipped candidates are consumed permanently — total
  // only grows, so a candidate that cannot fit now never fits
  // later. This is the pointer sweep's exact semantics,
  // restated as a set so the gates below can pass a candidate
  // over WITHOUT consuming it.
  const consumed = new Set<string>();
  let total = originIntro ? originIntro.durationSec : 0;
  // The story cap counts the origin intro's seat (stage A).
  const sweepCap = Math.max(0, maxStories - (originIntro ? 1 : 0));
  // Drive-level arc (Dec 7, 2026 — the levers build): the
  // length class of the sweep's most recent pick, in sweep
  // order — the unlike-length preference's only memory. It
  // is a tie-break state, not a plan property: the portal
  // pass and the climax splice below neither read nor set
  // it.
  let lastPickClass: LengthClass | null = null;
  const fitOk = (cand: LibraryUnit): boolean =>
    !Number.isFinite(budgetSec) ||
    chosen.length === 0 ||
    total + cand.durationSec <= budgetSec * 1.5;
  /**
   * The act quality floor: a corridor-class candidate that is
   * not itself carrying the thread yields while a stronger
   * candidate — landmark-class, a thread member, or a portal
   * alternative — is window-feasible in the same act (the
   * sweep's own budget-fit rule is the feasibility test).
   * Every existing cap still binds the alternative: heard
   * exclusion already partitioned it out, and budget, windows
   * and the portal caps apply downstream as before.
   */
  const floorYields = (cand: LibraryUnit): boolean => {
    if (angleClassRank(cand.angle) === 0) return false;
    if (threadMemberIds.has(cand.id)) return false;
    const a = actOf(cand);
    if (portalAltInAct[a]) return true;
    for (const alt of pool) {
      if (alt.id === cand.id || consumed.has(alt.id) || chosenIds.has(alt.id)) continue;
      if (chosenPlaces.has(alt.placeKey)) continue;
      if (actOf(alt) !== a) continue;
      if (angleClassRank(alt.angle) !== 0 && !threadMemberIds.has(alt.id)) continue;
      if (fitOk(alt)) return true;
    }
    return false;
  };
  /**
   * Rotation rule 1 (place recency): a candidate whose place
   * sounded on the immediately prior drive on this route
   * yields while a comparable alternative — a different place,
   * budget-feasible — exists in the same act. Like the floor,
   * the yield defers without consuming: the mop-up seats the
   * candidate when it is the act's only feasible tile or the
   * alternatives left budget behind.
   */
  const recencyYields = (cand: LibraryUnit): boolean => {
    if (playedOnLastDrive.size === 0) return false;
    if (!playedOnLastDrive.has(normalizePlaceName(cand.placeName))) return false;
    const a = actOf(cand);
    const candPlace = normalizePlaceName(cand.placeName);
    for (const alt of pool) {
      if (alt.id === cand.id || consumed.has(alt.id) || chosenIds.has(alt.id)) continue;
      if (chosenPlaces.has(alt.placeKey)) continue;
      if (actOf(alt) !== a) continue;
      if (normalizePlaceName(alt.placeName) === candPlace) continue;
      if (fitOk(alt)) return true;
    }
    return false;
  };
  const byRankTotal = (a: LibraryUnit, b: LibraryUnit): number =>
    byRank(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  /**
   * The strongest seatable alternative to cand in its act
   * (rotation rule 3's runner-up): unpicked, unconsumed,
   * budget-feasible, a different place, and itself passing
   * the gates — a runner-up that would only yield is no
   * runner-up. Null when cand stands alone in its act.
   */
  const bestAlternativeInAct = (
    cand: LibraryUnit,
    eligible?: (u: LibraryUnit) => boolean,
  ): LibraryUnit | null => {
    const a = actOf(cand);
    const candPlace = normalizePlaceName(cand.placeName);
    let best: LibraryUnit | null = null;
    for (const alt of pool) {
      // Thread-first phase (stage B): a runner-up swap may
      // not smuggle an ineligible candidate into the phase
      // that exists to give the thread first claim.
      if (eligible && !eligible(alt)) continue;
      if (alt.id === cand.id || consumed.has(alt.id) || chosenIds.has(alt.id)) continue;
      if (chosenPlaces.has(alt.placeKey)) continue;
      // Spliced-audio cap: a runner-up swap never seats the
      // plan's second surprise.
      if (splicedSeated && isSplicedAudioAngle(alt.angle)) continue;
      // Leading-question ration: a runner-up swap never
      // seats a third quiz open, nor one adjacent to a
      // seated quiz open in route order.
      if (!leadingSeatOkInChosen(alt)) continue;
      if (actOf(alt) !== a) continue;
      if (normalizePlaceName(alt.placeName) === candPlace) continue;
      if (!fitOk(alt)) continue;
      if (floorYields(alt) || recencyYields(alt)) continue;
      if (!best || byRankTotal(alt, best) < 0) best = alt;
    }
    return best;
  };
  /**
   * One round-robin pass over the decile buckets, in the
   * pointer sweep's exact pick order (bucket by bucket, byRank
   * within, one pick per bucket per pass, fit-skips consumed).
   * With gates on, the act floor may pass a candidate over
   * without consuming it; commit C's rotation gates join it
   * here. Returns true when the pass picked or consumed
   * anything — passes repeat until one makes no progress.
   */
  const sweepPass = (
    gates: boolean,
    eligible?: (u: LibraryUnit) => boolean,
    budgetCap?: number,
  ): boolean => {
    let progressMade = false;
    // Yielders passed anywhere earlier in THIS pass: the pick
    // that follows them (usually a later bucket in the same
    // round) is the substitution they yielded to. A pass that
    // seats nothing records no substitution — the mop-up
    // resolving a deferral to the same candidate is not one.
    const passedYielders: LibraryUnit[] = [];
    for (let b = 0; b < FAIRNESS_BUCKETS; b++) {
      if (chosen.length >= sweepCap) break;
      // Thread-first claim cap (stage B): the phase stops
      // claiming once its share is spent, mid-pass if need
      // be — the fairness floor's quarter is not negotiable
      // by round-robin momentum.
      if (budgetCap !== undefined && total >= budgetCap) break;
      const list = buckets.get(b);
      if (!list) continue;
      // The bucket's first pickable, in the pointer sweep's
      // exact semantics: the scan applies its side effects
      // (fit/sibling/budget consumption, yielder records) as
      // it goes and stops at the first candidate that would
      // seat. `pick` is the EFFECTIVE pick — rotation rule 3
      // may already have swapped the candidate for its
      // runner-up.
      let firstPick: LibraryUnit | null = null;
      let firstPickIdx = -1;
      for (let i = 0; i < list.length; i++) {
        const cand = list[i];
        if (chosen.length >= sweepCap) break;
        // Thread-first phase (stage B): an ineligible
        // candidate is passed over WITHOUT consuming it —
        // no budget/sibling side effects — so the fairness
        // phase behind it sees the pool exactly as the
        // standing sweep would have.
        if (eligible && !eligible(cand)) continue;
        if (consumed.has(cand.id) || chosenIds.has(cand.id)) continue;
        if (chosenPlaces.has(cand.placeKey)) {
          // A sibling angle of a place this plan already tells:
          // consumed for this plan, untouched for future drives.
          consumed.add(cand.id);
          progressMade = true;
          continue;
        }
        if (splicedSeated && isSplicedAudioAngle(cand.angle)) {
          // Spliced-audio cap (Dec 30, 2026): the plan's one
          // surprise is seated — a second archival/ambient
          // telling is consumed for this plan, untouched for
          // future drives, exactly like a sibling angle.
          consumed.add(cand.id);
          progressMade = true;
          continue;
        }
        if (isLeadingQuestionAngle(cand.angle) && !leadingSeatOkInChosen(cand)) {
          // Leading-question ration (Dec 31, 2026): the cap
          // is permanent — a third quiz open is consumed for
          // this plan, untouched for future drives. An
          // adjacency refusal is positional, not permanent:
          // pass over WITHOUT consuming, so a plain story
          // seating between the quiz opens on a later pass
          // makes this seat lawful.
          if (leadingQuestionCapReached(chosen.map(u => u.angle))) {
            consumed.add(cand.id);
            progressMade = true;
          }
          continue;
        }
        if (Number.isFinite(budgetSec) && total >= budgetSec) {
          consumed.add(cand.id);
          progressMade = true;
          continue;
        }
        if (!fitOk(cand)) {
          consumed.add(cand.id);
          progressMade = true;
          continue;
        }
        if (gates && floorYields(cand)) {
          passedYielders.push(cand);
          continue;
        }
        if (gates && recencyYields(cand)) {
          continue;
        }
        // Rotation rule 3 (second-choice wins): a candidate
        // whose place sounded on a recent drive on this route
        // (last 3) loses its seat to the act's runner-up when
        // the margin between them is small — under 15% of the
        // top's weight (its telling's length, the composer's
        // standing weight). The loser is not consumed: it may
        // still seat later in the plan if budget remains.
        let pick = cand;
        if (gates && playedRecently.has(normalizePlaceName(cand.placeName))) {
          const runnerUp = bestAlternativeInAct(cand, eligible);
          if (runnerUp && cand.durationSec - runnerUp.durationSec < 0.15 * cand.durationSec) {
            pick = runnerUp;
          }
        }
        firstPick = pick;
        firstPickIdx = i;
        break;
      }
      if (!firstPick) continue;
      let pick = firstPick;
      // Drive-level arc (Dec 7, 2026 — the levers build): an
      // unlike-length preference among this bucket's
      // pickables, a tie-break INSIDE the pick the sweep was
      // already going to make — never a new seat, never a
      // coverage change. When the previous pick (in sweep
      // order) and this bucket's first pickable share a
      // length class, and a LATER candidate in the same
      // bucket would also seat this pass at a different
      // class, that candidate seats instead; the displaced
      // first pickable is not consumed and can still seat on
      // a later pass. The lookahead is side-effect-free: it
      // applies the scan's predicates as pure reads, so a
      // pass that finds no different-class pickable is
      // bit-for-bit the pre-lever pass. (Fit in the lookahead
      // is priced as the bucket's pick — the swap seats the
      // candidate INSTEAD of the first pickable, never in
      // addition to it.)
      if (lastPickClass !== null && lengthClassOfSec(firstPick.durationSec) === lastPickClass) {
        const seen = new Set<string>([firstPick.id]);
        for (let i = firstPickIdx + 1; i < list.length; i++) {
          const cand = list[i];
          if (eligible && !eligible(cand)) continue;
          if (consumed.has(cand.id) || chosenIds.has(cand.id)) continue;
          if (chosenPlaces.has(cand.placeKey) || cand.placeKey === firstPick.placeKey) continue;
          if (Number.isFinite(budgetSec) && total >= budgetSec) continue;
          // Priced as the bucket's pick — the swap seats the
          // candidate INSTEAD of the first pickable, so its
          // fit is the scan's own fitOk against the standing
          // total, not an addition to the displaced pick.
          if (!fitOk(cand)) continue;
          if (gates && floorYields(cand)) continue;
          if (gates && recencyYields(cand)) continue;
          let eff = cand;
          if (gates && playedRecently.has(normalizePlaceName(cand.placeName))) {
            const runnerUp = bestAlternativeInAct(cand, eligible);
            if (runnerUp && cand.durationSec - runnerUp.durationSec < 0.15 * cand.durationSec) {
              eff = runnerUp;
            }
          }
          if (seen.has(eff.id)) continue;
          seen.add(eff.id);
          if (eff.placeKey === firstPick.placeKey) continue;
          // Spliced-audio cap: the arc swap never seats the
          // plan's second surprise (the displaced first pick
          // stays unconsumed, so the scan gate above is the
          // backstop if it seats on a later pass).
          if (splicedSeated && isSplicedAudioAngle(eff.angle)) continue;
          // Leading-question ration: the arc swap never
          // seats a quiz open the scan gate would refuse.
          if (!leadingSeatOkInChosen(eff)) continue;
          if (lengthClassOfSec(eff.durationSec) !== lastPickClass) {
            pick = eff;
            break;
          }
        }
      }
      chosen.push(pick);
      chosenIds.add(pick.id);
      chosenPlaces.add(pick.placeKey);
      if (isSplicedAudioAngle(pick.angle)) splicedSeated = true;
      total += pick.durationSec;
      lastPickClass = lengthClassOfSec(pick.durationSec);
      progressMade = true;
      if (gates) for (const y of passedYielders) floorSubByAct[actOf(y)] = true;
    }
    return progressMade;
  };
  // Thread-first selection (Dec 30, 2026, stage B — Erik
  // approved): when a thread exists, its members and
  // landmark-class stories get FIRST CLAIM on the budget —
  // a gated sweep restricted to them, still round-robin
  // across deciles so the claim spreads along the road —
  // and decile fairness is demoted from round-robin
  // equality to a dead-stretch FLOOR: the unrestricted
  // gated sweep behind it fills what the thread left
  // quiet, and the Coverage Guarantee enforces the floor
  // on the settled plan exactly as before. The first claim
  // is capped at three quarters of a finite budget (the
  // portal cap's quarter, mirrored): the fairness floor
  // always keeps budget to fill a stretch the thread
  // cannot reach, so compulsion never buys a dead zone.
  // Heard exclusion, windows, the budget, the act floor
  // and rotation all bind inside the phase exactly as
  // they bind the standing sweep. No thread → no phase:
  // the sweep below is the standing sweep, pass for pass
  // (the parity guard).
  if (thread) {
    const threadFirstEligible = (u: LibraryUnit): boolean =>
      threadMemberIds.has(u.id) || angleClassRank(u.angle) === 0;
    const firstClaimCap = Number.isFinite(budgetSec) ? budgetSec * 0.75 : Number.POSITIVE_INFINITY;
    while (
      chosen.length < sweepCap &&
      total < firstClaimCap &&
      sweepPass(true, threadFirstEligible, firstClaimCap)
    ) {
      // thread-first rounds
    }
  }
  // Gated passes until one makes no progress, then mop-up
  // passes with every gate off: the floor defers a corridor
  // candidate — it never starves the plan of it. On a sparse
  // shelf (a single feasible candidate in an act) nothing
  // yields and the tiling is exactly the pre-acts tiling.
  while (chosen.length < sweepCap && sweepPass(true)) {
    // gated rounds
  }
  while (chosen.length < sweepCap && sweepPass(false)) {
    // mop-up rounds
  }
  // Playback order is route order; rank breaks near-ties.
  chosen.sort((a, b) => prog(a) - prog(b) || byRank(a, b));

  const toneMatched =
    input.tone !== null && chosen.some(u => u.tone === input.tone || u.toneSecondary === input.tone);

  // Generalized climax (addendum 4): NOT destination-geared —
  // route mode must work for a commute, and a work
  // destination's shelf is the fastest to exhaust. Candidates
  // are the plan's stories anchored in the final third of
  // drive progress PLUS any destination-area stories, all on
  // equal footing. The winner is picked by the composer's
  // standing weight — angle class, tone, thread boost, longest
  // telling, latest ground. (The consolidation cut the
  // fit-term and the opening-pairing preference: this sort is
  // the whole rule.) The winner is sequenced LAST — moved to
  // the end of the chosen order and re-anchored into the
  // climax zone — unless it is the drive's only coverage of
  // the ground before the zone: then natural order stands and
  // the mode degrades to 'natural' (coverage beats drama, the
  // Coverage Guarantee's values in code). A winner already
  // last is sequenced without a move and keeps its natural
  // anchor. When the plan holds a single story there is
  // nothing to climax against.
  const openingUnit = chosen[0] ?? null;
  let climaxUnitId: string | null = null;
  let climaxMode: RoutePlan['climaxMode'] = 'natural';
  let climaxSubject: string | null = null;
  let climaxAnchor: number | null = null;
  let climaxSequenced = false;
  let climaxDistanceKm: number | null = null;
  let portalClimaxUnit: LibraryUnit | null = null;
  let portalClimaxSeeking: string | null = null;
  // The opening story is NOT excluded from candidacy: a
  // destination unit can anchor the drive's start and still
  // be its climax (sequencing moves it last; the next story
  // opens instead).
  // A kid telling is never the climax (Dec 14, 2026): 45–60 s
  // rapid-fire is the tranche's form, and the close belongs to
  // a full telling. Kid rows seat at their ground in natural
  // order; the climax rung simply does not see them.
  const climaxCandidates = chosen.filter(
    u => !isKidAngle(u.angle) && (prog(u) >= CLIMAX_ZONE_START || isDestinationArea(u, destination)),
  );
  let climaxWinner: LibraryUnit | null = null;
  // Rotation rule 4 (climax scarcity): for each candidate,
  // count the UNHEARD story units in the fetched pool that
  // share its place or a topic — the alternatives a future
  // drive could still spend there. Among near-equal
  // candidates the plentiful place wins and the unique one is
  // saved; heard exclusion is never re-opened (heard units
  // count for nothing here, exactly as in selection).
  const climaxAltCount = new Map<string, number>();
  if (climaxCandidates.length >= 2) {
    const storyish = (u: LibraryUnit): boolean =>
      u.angle !== 'neighborhood_intro' &&
      u.angle !== 'neighborhood_intro_greet' &&
      u.angle !== 'filler' &&
      u.angle !== 'filler_hosted';
    for (const c of climaxCandidates) {
      let n = 0;
      for (const u of units) {
        if (u.id === c.id || opts.heardKeys.has(u.id) || !storyish(u)) continue;
        if (u.placeKey === c.placeKey || u.topics.some(t => c.topics.includes(t))) n += 1;
      }
      climaxAltCount.set(c.id, n);
    }
  }
  if (chosen.length >= 2 && climaxCandidates.length > 0) {
    climaxWinner = [...climaxCandidates].sort((a, b) => {
      const head =
        angleClassRank(a.angle) - angleClassRank(b.angle) ||
        familyRank(a) - familyRank(b) ||
        houseRank(a) - houseRank(b) ||
        // Thread-first (stage B): the payoff reads the same
        // taste order as selection — thread above a merely
        // suggested tone, a chosen tone's precedence intact.
        tasteRank(a, b) ||
        qualityRank(a) - qualityRank(b) ||
        // The date argues for the close (Dec 5, 2026): inside
        // the head chain, below the thread rung — an argument
        // within the standing weight, never an override; the
        // scarcity band and raw length still decide below it,
        // and the Decision-5 re-anchor contest is untouched.
        dateRank(a) - dateRank(b);
      if (head !== 0) return head;
      // The scarcity band: weights within ~10% of each other
      // are near-equal, and remaining alternatives decide
      // before raw length does. A pairwise band is not a
      // total order, but the candidates enter the sort in
      // fixed plan order, so the outcome is deterministic.
      const band = 0.1 * Math.max(a.durationSec, b.durationSec);
      if (Math.abs(a.durationSec - b.durationSec) <= band) {
        const scar = (climaxAltCount.get(b.id) ?? 0) - (climaxAltCount.get(a.id) ?? 0);
        if (scar !== 0) return scar;
      }
      return b.durationSec - a.durationSec || prog(b) - prog(a);
    })[0];
  }

  // Thread re-anchor, Decision 5 (Nov 5, 2026): when a thread
  // member holds the final-third reservation and a
  // destination-area story that is NOT a thread member also
  // contested it, the member keeps the slot only by clearly
  // beating the destination candidate — the standing portal
  // bar (PORTAL_CLIMAX_BAR; the destination wins ties). The
  // destination is the drive's own ending; a thread may earn
  // the close, it may not inherit it. A member that IS itself
  // a destination story needs no contest, and with no
  // destination-area candidate the reservation stands as won.
  if (thread && climaxWinner && threadMemberIds.has(climaxWinner.id) && !isDestinationArea(climaxWinner, destination)) {
    const destBest =
      climaxCandidates
        .filter(u => u.id !== climaxWinner!.id && !threadMemberIds.has(u.id) && isDestinationArea(u, destination))
        .sort((a, b) => b.durationSec - a.durationSec || prog(b) - prog(a))[0] ?? null;
    if (destBest && !(climaxWinner.durationSec >= destBest.durationSec * PORTAL_CLIMAX_BAR)) {
      climaxWinner = destBest;
    }
  }

  // The off-route portal climax (consolidation §4, ladder
  // rung 3): Erik's point — something from across the county
  // that isn't on the route might still be the climax, when
  // it is the story the drive has been about. ONE per plan,
  // behind a high bar. The pool is the build's already-fetched
  // off-corridor candidates plus any climax-only units the
  // caller fetched for this slot (see ComposeOptions): unheard,
  // landmark-class, carrying the plan's thread topic — or,
  // with no thread, the listener's first chosen topic; with
  // neither, the slot never opens. The bar: the pool's best
  // must CLEARLY beat the in-corridor winner's weight (its
  // telling's length × PORTAL_CLIMAX_BAR); when the road
  // offered no late candidate at all, the strongest unit on
  // the topic takes the open slot outright.
  // (Thread re-anchor, Nov 5, 2026: an anchored thread with
  // no extension topic opens NO portal slot — the input's
  // first topic is only the fallback when there is no thread
  // at all, as before.)
  const portalTopic = thread ? thread.topic : (input.topics[0] ?? null);
  if (portalTopic !== null && chosen.length >= 1) {
    const chosenIds = new Set(chosen.map(u => u.id));
    // Lane 4: when the pool carries a place+angle's woven
    // twin, the twin is the portal-climax candidate — the
    // presence original stands down (same story, told ABOUT
    // the place instead of AT it).
    const climaxPool = [...portalAll, ...(opts.climaxOnlyUnits ?? [])];
    const climaxTwins = wovenTwinsByBase(climaxPool);
    const best =
      climaxPool
        .filter(
          u =>
            !shadowedByTwin(u, climaxTwins) &&
            !chosenIds.has(u.id) &&
            !opts.heardKeys.has(u.id) &&
            // Portal-or-nothing (Nov 14, 2026): a house is
            // never the portal climax — the climax rides the
            // sequence's tail, and nothing follows the tail
            // to be a house's payload.
            !isHouseStory(u) &&
            // Kid rows never take the portal climax (off-ground
            // seat; climax-only fetches bypass the partition).
            !isKidAngle(u.angle) &&
            // Spliced-audio cap: the portal climax is a seat
            // like any other — it never becomes the plan's
            // second surprise.
            !(splicedSeated && isSplicedAudioAngle(u.angle)) &&
            // Leading-question ration: the portal climax
            // rides the tail — it never becomes a third
            // quiz open, nor a quiz open adjacent to the
            // closing story when that story is itself one.
            !(
              isLeadingQuestionAngle(u.angle) &&
              !canSeatLeadingQuestionAt(
                chosen.map(c => c.angle),
                chosen.length,
              )
            ) &&
            u.angle.startsWith('landmark') &&
            u.topics.includes(portalTopic) &&
            // Family (Nov 5, 2026): climax-only candidates
            // never passed the partition, so the hard
            // predicate applies here at the pool's own filter.
            (!family || !familyHardExcluded(u)),
        )
        .sort(
          (a, b) =>
            familyRank(a) - familyRank(b) ||
            b.durationSec - a.durationSec ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        )[0] ?? null;
    if (best && (climaxWinner === null || best.durationSec >= climaxWinner.durationSec * PORTAL_CLIMAX_BAR)) {
      portalClimaxUnit = best;
    } else {
      // The slot stays open on this topic: the App may answer
      // with ONE additional bounded fetch (climax-only
      // candidates) and a single re-compose — never a loop.
      portalClimaxSeeking = portalTopic;
    }
  }
  if (portalClimaxUnit) {
    climaxUnitId = portalClimaxUnit.id;
    climaxSubject = portalClimaxUnit.placeName;
    climaxMode = 'portal';
    climaxSequenced = true; // it rides the sequence's tail (below)
    climaxDistanceKm =
      Math.round((distanceToPathM({ lat: portalClimaxUnit.lat, lng: portalClimaxUnit.lng }, path) / 1000) * 10) / 10;
  } else if (climaxWinner) {
    const winner = climaxWinner;
    climaxUnitId = winner.id;
    climaxSubject = winner.placeName;
    const soleEarlyCoverage =
      prog(winner) < CLIMAX_ZONE_START &&
      !chosen.some(u => u.id !== winner.id && prog(u) < CLIMAX_ZONE_START);
    if (!soleEarlyCoverage) {
      climaxSequenced = true;
      const at = chosen.findIndex(u => u.id === winner.id);
      if (at !== chosen.length - 1) {
        chosen.splice(at, 1);
        chosen.push(winner);
        climaxAnchor = Math.max(
          prog(winner),
          Math.min(0.98, Math.max(CLIMAX_ZONE_START, 1 - winner.durationSec / driveDur)),
        );
      }
      climaxMode = isDestinationArea(winner, destination) ? 'destination' : 'late';
    }
  }

  // (No pre-climax guard — see the levers build report,
  // Dec 7, 2026: a guard that swapped the unit before a
  // sequenced climax into a different length class was
  // built and REMOVED on route-harness evidence (fieldfix
  // F2a/F2b/F4 + the Monte Carlo portal invariant). The
  // composer's positional machinery — the serial doom
  // model, window protection, portal adjacency, bridge
  // naming — prices the post-splice order as load-bearing:
  // moving a unit across the climax's shoulder re-pairs
  // bridges and re-prices doom the fieldfix suites pin.
  // The bucket preference above survives because it acts
  // at the sweep's own decision point, where rotation
  // rule 3 already swaps picks and everything downstream
  // prices whatever the sweep seats.)

  // The playback sequence: the origin intro (stage A, when
  // seated), chosen stories, then portal hops spliced after
  // their parents. (Chapter openers stay retired with the
  // welcome demotion — bridges own the transitions; the
  // origin intro is the opening's one exception.)
  interface SeqEntry {
    unit: LibraryUnit;
    /** The situating open's seat (stage A): item 2, after the preview. Windowed like any story. */
    originIntro?: boolean;
    portal?: boolean;
    portalParentId?: string;
    sharedTopic?: string;
    portalClimax?: boolean;
    /**
     * The day-bank seat (Dec 6, 2026): a bank telling
     * seated as silence filler. Windowless like a portal
     * hop — it releases by sequence position, in the
     * plan's largest silence — and protected by
     * construction in the doom model, exactly like the
     * hosted filler it keeps company with.
     */
    dayBank?: boolean;
    /** Non-location kid-pool seat: windowless, no pair bridge, never coverage/preview. */
    kidPool?: boolean;
    kidKind?: KidPoolKind;
    kidAnchorProgress?: number;
    /**
     * Short-cut version swap (Nov 12, 2026): set when the
     * version pass below replaced this entry's unit with its
     * short cut. baseUnitId is the seated story's own id —
     * the ONLY id pre-swap computations (settleDoom, thread
     * membership) may be read against once the swap lands.
     */
    shortCut?: boolean;
    baseUnitId?: string;
  }
  const sequence: SeqEntry[] = chosen.map(u => ({ unit: u }));
  // The portal climax rides the sequence's tail (consolidation
  // §4): appended after the chosen order, before hops assemble
  // around it — the hop exclusions key off climaxUnitId, so the
  // tail entry is protected exactly like a sequenced
  // in-corridor winner.
  if (portalClimaxUnit) sequence.push({ unit: portalClimaxUnit, portalClimax: true });

  // The serial sounding model over a sequence (estimated
  // tissue, SERIAL_PACE_SAFETY pace): the set of windowed
  // story ids whose windows the serial sounding predictably
  // burns. Consumers: the opening-act rule and the portal
  // placement safety pass below (which repairs doom the
  // portals cause) and the
  // promise discipline (field fix F2, Nov 12, 2026), for which
  // this set DEFINES "window-protected" at settle — a story
  // outside the set is scheduled inside its window with
  // margin; a story inside it may be seated but may never be
  // PROMISED (not by the preview, not by a bridge, not by a
  // suppression commission). One model, one definition, so
  // the surfaces can never disagree about what was promised.
  const serialDoom = (seq: SeqEntry[]): Set<string> => {
      const doomed = new Set<string>();
      let t = seq.some(e => e.unit.angle !== 'filler_hosted') ? SERIAL_PREVIEW_EST_SEC : 0;
      let sinceReaction = 0;
      seq.forEach((e, i) => {
        if (i > 0 && e.unit.angle !== 'filler_hosted' && seq[i - 1].unit.angle !== 'filler_hosted' && e.dayBank !== true && seq[i - 1].dayBank !== true && e.kidPool !== true && seq[i - 1].kidPool !== true) {
          t += SERIAL_BRIDGE_EST_SEC;
        }
        const windowless = e.portal === true || e.portalClimax === true || e.dayBank === true || e.kidPool === true || e.unit.angle === 'filler_hosted';
        if (!windowless) {
          const anchor =
            climaxUnitId !== null && e.unit.id === climaxUnitId && climaxSequenced && climaxAnchor !== null
              ? climaxAnchor
              : prog(e.unit);
          const win = storyWindow(anchor, e.unit.durationSec, driveDur);
          if ((t * SERIAL_PACE_SAFETY) / driveDur > win.expire) doomed.add(e.unit.id);
          t = Math.max(t, win.release * driveDur) + e.unit.durationSec;
        } else {
          t += e.unit.durationSec;
        }
        sinceReaction += 1;
        if (sinceReaction >= 3 && i < seq.length - 1) {
          t += SERIAL_REACTION_EST_SEC;
          sinceReaction = 0;
        }
      });
      return doomed;
  };

  // Situating open (stage A): the origin intro takes its
  // seat at the sequence's head — item 2, directly after
  // the preview item the item builder unshifts. It seats
  // only into an episode that exists (a story-less plan
  // composes exactly as before; the reservation simply
  // went unspent on a shelf that had nothing to tile).
  // From here every pass prices it: portal safety, the
  // owed-protection pass, doom, promise discipline.
  if (originIntro && chosen.length > 0) {
    sequence.unshift({ unit: originIntro, originIntro: true });
  }

  // Opening-act rule (Dec 30, 2026, stage B): with a
  // thread, the strongest window-feasible landmark/thread
  // story in the opening act (first 15%) opens the episode
  // after the preview (and the origin intro, when seated)
  // — a corridor story opens only when nothing stronger
  // stands in the act. Playback order is otherwise route
  // order: this is the one authored exception, and it is
  // try-and-verify against the serial doom model — the
  // reorder is refused if it newly dooms ANY entry (the
  // displaced opener included) or dooms the winner
  // itself, so the strong open never buys a dropped story
  // or a dead stretch. The climax never opens (its seat
  // is the close), kid tellings keep natural order, and
  // no-thread plans are untouched (parity guard).
  if (thread && chosen.length >= 2) {
    const openerIdx = sequence.findIndex(e => e.originIntro !== true);
    const opener = openerIdx >= 0 ? sequence[openerIdx] : null;
    const strength = (u: LibraryUnit): number[] => [
      threadRank(u),
      qualityRank(u),
      angleClassRank(u.angle),
      -u.durationSec,
      prog(u),
    ];
    const stronger = (a: LibraryUnit, b: LibraryUnit): boolean => {
      const sa = strength(a);
      const sb = strength(b);
      for (let i = 0; i < sa.length; i++) {
        if (sa[i] !== sb[i]) return sa[i] < sb[i];
      }
      return false;
    };
    const winner = sequence
      .filter(
        e =>
          e.originIntro !== true &&
          e.portalClimax !== true &&
          !isKidAngle(e.unit.angle) &&
          e.unit.id !== climaxUnitId &&
          prog(e.unit) < ACT_OPENING_END &&
          (threadMemberIds.has(e.unit.id) || angleClassRank(e.unit.angle) === 0),
      )
      .sort((x, y) => (stronger(x.unit, y.unit) ? -1 : stronger(y.unit, x.unit) ? 1 : 0))[0];
    if (opener && winner && winner !== opener && stronger(winner.unit, opener.unit)) {
      const doomBefore = serialDoom(sequence);
      const at = sequence.indexOf(winner);
      sequence.splice(at, 1);
      sequence.splice(openerIdx, 0, winner);
      const doomAfter = serialDoom(sequence);
      const newlyDoomed = [...doomAfter].some(id => !doomBefore.has(id));
      if (newlyDoomed || doomAfter.has(winner.unit.id)) {
        // Refused: restore route order exactly.
        sequence.splice(openerIdx, 1);
        sequence.splice(at, 0, winner);
      }
    }
  }

  // Portal hops (item 4): connection = shared topics with a
  // chosen geographic story; user-chosen topics strengthen the
  // score; tone is the last tiebreak. One hop per parent.
  const maxPortals = Math.floor(chosen.length / PORTAL_CAP_DIVISOR);
  if (maxPortals > 0 && portalAll.length > 0 && chosen.length > 0) {
    interface PortalScore {
      cand: LibraryUnit;
      parent: LibraryUnit;
      shared: number;
      userOverlap: number;
      toneTie: number;
      topic: string;
    }
    const scored: PortalScore[] = [];
    // Lane 4: a presence original whose woven twin is in the
    // pool is not scored — the twin is scored in its place
    // (its topics are inherited, its duration its own).
    const hopTwins = wovenTwinsByBase(portalAll);
    for (const cand of portalAll) {
      if (shadowedByTwin(cand, hopTwins)) continue;
      // The presence wall (road anchoring §1.4, Nov 20,
      // 2026 — absolute): a presence-register corridor
      // segment seats off-route only when its extent
      // overlaps the driven extent. Corridor tellings are
      // written as if the listener is ON the stretch;
      // serving one for a stretch the driver never traverses
      // is a falsehood in the copy, not a distance
      // preference, so this lane gets no graded negotiation
      // and no keystone waiver. Interim form: the pin test
      // (corridorPinInDrivenSpan). The wall judges the
      // presence original only — a corridor story whose
      // woven twin stands in the pool is shadowed above and
      // the TWIN is scored in its place: woven register is
      // told ABOUT the place and may honestly travel.
      if (isCorridorClassAngle(cand.angle) && !corridorPinInDrivenSpan(cand, path)) continue;
      // The portal climax is never ALSO a hop: it already holds
      // the tail slot (consolidation §4).
      if (climaxUnitId !== null && cand.id === climaxUnitId) continue;
      let best: PortalScore | null = null;
      for (const g of chosen) {
        // A sequenced climax never parents a portal: the hop
        // would sound after the closing story.
        if (climaxSequenced && g.id === climaxUnitId) continue;
        const sharedTopics = cand.topics.filter(t => g.topics.includes(t));
        if (sharedTopics.length === 0) continue;
        const entry: PortalScore = {
          cand,
          parent: g,
          shared: sharedTopics.length,
          userOverlap: cand.topics.filter(t => topicSet.has(t)).length,
          toneTie:
            input.tone && (cand.tone === input.tone || cand.toneSecondary === input.tone)
              ? 1
              : g.tone !== null && cand.tone === g.tone
                ? 1
                : 0,
          topic: sharedTopics[0],
        };
        if (
          !best ||
          entry.shared > best.shared ||
          (entry.shared === best.shared && entry.userOverlap > best.userOverlap) ||
          (entry.shared === best.shared && entry.userOverlap === best.userOverlap && entry.toneTie > best.toneTie)
        ) {
          best = entry;
        }
      }
      if (best) scored.push(best);
    }
    scored.sort(
      (a, b) =>
        b.shared - a.shared ||
        b.userOverlap - a.userOverlap ||
        // Audience coloring (Nov 5, 2026): within equally
        // thread-affine hops the family class decides before
        // the tone tie — the rating leads mood in every sort,
        // as in byRank (Standard: the term is identically 0).
        familyRank(a.cand) - familyRank(b.cand) ||
        houseRank(a.cand) - houseRank(b.cand) ||
        b.toneTie - a.toneTie ||
        prog(a.parent) - prog(b.parent),
    );
    const usedParents = new Set<string>();
    let portalsAdded = 0;
    // Spliced-audio cap: hops seat after the sweep and the
    // portal climax, so the count seeds from the sequence
    // as it stands and binds every hop this pass adds.
    let splicedInPlan = sequence.reduce(
      (n, e) => n + (isSplicedAudioAngle(e.unit.angle) ? 1 : 0),
      0,
    );
    for (const s of scored) {
      if (portalsAdded >= maxPortals) break;
      if (usedParents.has(s.parent.id)) continue;
      if (splicedInPlan >= 1 && isSplicedAudioAngle(s.cand.angle)) continue;
      if (Number.isFinite(budgetSec) && total + s.cand.durationSec > budgetSec * 1.5) continue;
      const at = sequence.findIndex(x => x.unit.id === s.parent.id);
      if (at === -1) continue;
      // Leading-question ration: a hop seats immediately
      // after its parent in the story sequence — a leading
      // hop never lands beside a leading parent or a
      // leading next story, and never as a third quiz open
      // (read live off the sequence, hops seated earlier
      // in this pass included).
      if (isLeadingQuestionAngle(s.cand.angle)) {
        const storyAngles = sequence
          .filter(e => e.unit.angle !== 'filler_hosted' && e.kidPool !== true)
          .map(e => e.unit.angle);
        const parentStoryAt = sequence
          .slice(0, at + 1)
          .filter(e => e.unit.angle !== 'filler_hosted' && e.kidPool !== true).length;
        if (!canSeatLeadingQuestionAt(storyAngles, parentStoryAt)) continue;
      }
      sequence.splice(at + 1, 0, {
        unit: s.cand,
        portal: true,
        portalParentId: s.parent.id,
        sharedTopic: s.topic,
      });
      usedParents.add(s.parent.id);
      total += s.cand.durationSec;
      portalsAdded += 1;
      if (isSplicedAudioAngle(s.cand.angle)) splicedInPlan += 1;
    }
  }

  // Hosted-filler spackle: a remainder under 60 s gets one filler
  // rather than a story that cannot fit — never dead air, never a
  // clipped story.
  const fillers = (opts.fillerUnits ?? [])
    .filter(
      f =>
        !opts.heardKeys.has(f.id) &&
        !isKidAngle(f.angle) &&
        !kidsInCar &&
        (!fenceFamily || (!familyHardExcluded(f) && !f.memorial)),
    )
    .sort((a, b) => fenceRank(a) - fenceRank(b));
  if (Number.isFinite(budgetSec) && fillers.length > 0 && total < budgetSec && budgetSec - total < 60) {
    const f = fillers[0];
    sequence.push({ unit: f });
    total += f.durationSec;
  }

  // Portal placement safety (field fix lane 2, Nov 5, 2026):
  // a windowless hop sounds in sequence, so its bulk is spent
  // against every window behind it. The field episode seated
  // a 266 s hop fourth, ahead of geo stories whose windows it
  // helped burn. Repair rule: a windowed story doomed WITH
  // the portals but safe WITHOUT them is the portals' doing —
  // relocate the nearest hop to just after the endangered
  // story (never past the climax) when that saves it, else
  // drop the hop from the plan. Doom that exists without any
  // portal is the tiling's own fact, not this pass's to
  // repair. Member seating (seatWovenMembers) needs no twin
  // of this pass: members fit ENTIRELY inside silent gaps
  // bounded by the next story's release, and a window's slack
  // past its release is its own duration + lead — verified
  // against planDoomedStoryIds in the harness.
  {
    const baselineDoom = serialDoom(sequence.filter(e => e.portal !== true && e.portalClimax !== true));
    for (let guard = 0; guard < 32; guard++) {
      const victimId = [...serialDoom(sequence)].find(id => !baselineDoom.has(id));
      if (victimId === undefined) break;
      const victimIdx = sequence.findIndex(e => e.unit.id === victimId);
      const portalIdxs: number[] = [];
      sequence.forEach((e, i) => {
        if (e.portal === true && i < victimIdx) portalIdxs.push(i);
      });
      if (portalIdxs.length === 0) break; // attributable doom with no hop ahead of it: not this pass's shape
      let moved = false;
      // Nearest hop first — its bulk is the marginal bulk.
      for (const pi of [...portalIdxs].reverse()) {
        const p = sequence[pi];
        sequence.splice(pi, 1);
        const insertAt = sequence.findIndex(e => e.unit.id === victimId) + 1;
        const cIdx = sequence.findIndex(e => climaxUnitId !== null && e.unit.id === climaxUnitId);
        if (cIdx >= 0 && insertAt > cIdx) {
          sequence.splice(pi, 0, p); // a hop never lands after the climax
          continue;
        }
        sequence.splice(insertAt, 0, p);
        if (!serialDoom(sequence).has(victimId)) {
          moved = true;
          break;
        }
        sequence.splice(sequence.indexOf(p), 1);
        sequence.splice(pi, 0, p);
      }
      if (!moved) sequence.splice(portalIdxs[portalIdxs.length - 1], 1); // no safe slot: the nearest hop drops out
    }
  }

  // Owed-story window protection (field fix F2b, Nov 12,
  // 2026): a story the previous drive left owed carries a
  // promise the moment it seats — the closeout teased it, and
  // the Nov 12 preview named both owed stories (Pacific
  // Islander Festival, Marine Corps Recruit Depot) before
  // both dropped stale-window AGAIN. So an owed story seated
  // in serial doom gets the portal repair's own medicine,
  // ahead of every ordinary consideration: hops ahead of it
  // drop out (relocation cannot help — the debt is not the
  // hop's fault, the queue ahead of it is simply too long)
  // until its window is protected or no hops remain. If
  // protection is impossible the story still seats (it may
  // yet sound — the model is a prediction), but the preview
  // gate below will not name it: protection, not seating, is
  // what licenses the name.
  if (priorDrive && priorDrive.stillOwedSubjects.length > 0) {
    const owedNames = new Set(priorDrive.stillOwedSubjects.map(s => normalizePlaceName(s)));
    for (const entry of sequence) {
      if (!owedNames.has(normalizePlaceName(entry.unit.placeName))) continue;
      if (entry.portal === true || entry.portalClimax === true) continue;
      let guard = 0;
      while (serialDoom(sequence).has(entry.unit.id) && guard++ < 8) {
        const idx = sequence.indexOf(entry);
        const hopIdx = sequence.findIndex((e, i) => i < idx && e.portal === true);
        if (hopIdx === -1) break;
        sequence.splice(hopIdx, 1);
      }
    }
  }

  // House portal-or-nothing (Erik's ruling, Nov 14, 2026 —
  // housePortal.ts carries the doctrine and the linkage):
  // a house story seats in a plan ONLY as a portal — the
  // next story in the sequence must be the stronger story it
  // opens onto (a subject link, or a non-house story on the
  // house's own ground inside the neighborhood radius), and
  // that story sounds immediately after it as the payload.
  // A house followed by anything else — another house, an
  // unlinked story, or nothing at all (the plan's tail; the
  // climax seat included) — comes out of the sequence here,
  // before every promise computation below reads it. Removal,
  // not relocation: a house is garnish, never coverage, and
  // the repair passes above already own the plan's shape.
  // Hops parented to a removed house lose their parent and
  // come out with it. A removed climax simply leaves the
  // plan undesigned — the closing story is read off the
  // sequence as usual.
  {
    const storyAfter = (idx: number): SeqEntry | null => {
      for (let j = idx + 1; j < sequence.length; j++) {
        if (sequence[j].unit.angle !== 'filler_hosted') return sequence[j];
      }
      return null;
    };
    const removedIds = new Set<string>();
    for (let i = sequence.length - 1; i >= 0; i--) {
      const e = sequence[i];
      if (e.unit.angle === 'filler_hosted' || !isHouseStory(e.unit)) continue;
      const next = storyAfter(i);
      if (next && isPortalTarget(e.unit, next.unit)) continue;
      sequence.splice(i, 1);
      removedIds.add(e.baseUnitId ?? e.unit.id);
      total -= e.unit.durationSec;
      if (climaxUnitId !== null && (e.baseUnitId ?? e.unit.id) === climaxUnitId) {
        climaxUnitId = null;
        climaxSubject = null;
        climaxMode = 'natural';
        climaxSequenced = false;
        climaxAnchor = null;
        climaxDistanceKm = null;
        portalClimaxUnit = null;
      }
    }
    if (removedIds.size > 0) {
      for (let i = sequence.length - 1; i >= 0; i--) {
        const e = sequence[i];
        if (e.portal === true && e.portalParentId && removedIds.has(e.portalParentId)) {
          sequence.splice(i, 1);
          total -= e.unit.durationSec;
        }
      }
    }
  }

  // On This Day, shape (a) — the silence-filler seat
  // (Dec 5, 2026): an anniversary telling that is in the
  // selectable pool but did NOT win a story seat may ride
  // the plan's leftover room as seasoning, in route order
  // at its own ground. The seat is fenced on every side:
  //   · at most DATE_FILLER_CAP per plan (one per drive);
  //   · a STRICT budget fit — the telling must fit inside
  //     the leftover (total + duration ≤ budget), never the
  //     sweep's 1.5× allowance, and with no finite budget
  //     there is no leftover to ride, so the seat stays shut;
  //   · never a chosen story, never a second telling of a
  //     chosen place, never past the story cap;
  //   · never a memorial-class telling (the memorial
  //     register governs dated ground exactly as undated —
  //     a disaster's anniversary is memorial material or
  //     not told, never light seasoning) and never a house
  //     (portal-or-nothing admits no second door);
  //   · never at any chosen story's expense: the seat is
  //     tried against the composer's own serial doom model
  //     and refused if seating it would newly doom ANY
  //     entry, itself included;
  //   · never at the thread's expense: if the plan's
  //     silence could seat its largest member candidate,
  //     it still can after the filler seats (member room
  //     is measured, not assumed);
  //   · and it is excluded from the coverage accounting
  //     (geoCoverageOfItems skips its span): the Coverage
  //     Guarantee behaves as if it weren't there — the
  //     leftover IS the quiet moment the filler class
  //     exists to season, and a date fact never closes a
  //     coverage gap.
  // The entry is a plain sequence entry: the standing
  // version pass below may swap it to its short cut like
  // any other seat (density sets the cut — the swap only
  // shrinks sounding time, so the budget and doom proofs
  // above, priced at full length, stand). The item stamp
  // follows the entry's BASE identity, so a swapped serve
  // still carries its date. With no dated unit in the pool
  // the candidate list is empty and the sequence passes
  // through untouched.
  let dateFillerUnitId: string | null = null;
  const keyedToday = pool.reduce((n, u) => n + (dateRank(u) === 0 ? 1 : 0), 0);
  // The seat seasons a composed plan; it never constitutes
  // one — with no chosen story standing in the sequence
  // (every seat removed downstream, the degenerate corner)
  // there is nothing to season, and the seat stays shut.
  const composedStories = sequence.reduce((n, e) => n + (e.unit.angle !== 'filler_hosted' && e.kidPool !== true ? 1 : 0), 0);
  // The span machinery both date seats share (hoisted
  // Dec 6, 2026 for the day-bank seat): each entry's
  // sounding span on the expected-time map (windowless
  // entries — portals, the portal climax, hosted filler,
  // bank filler — at their anchors; windowed stories
  // across their windows), the largest silent span a
  // sequence leaves, and the thread's member room
  // measured BEFORE any date seat fills anything.
  const seqSpans = (seq: SeqEntry[]): { start: number; end: number; entry: SeqEntry }[] => {
    const out: { start: number; end: number; entry: SeqEntry }[] = [];
    for (const e of seq) {
      const u = e.unit;
      if (e.portal === true || e.portalClimax === true || e.dayBank === true || e.kidPool === true || u.angle === 'filler_hosted') {
        const anchor =
          e.portalClimax === true
            ? Math.min(0.98, Math.max(CLIMAX_ZONE_START, 1 - u.durationSec / driveDur))
            : e.kidPool === true && e.kidAnchorProgress !== undefined
              ? e.kidAnchorProgress
              : prog(u);
        const start = anchor * driveDur;
        out.push({ start, end: start + u.durationSec, entry: e });
      } else {
        const anchor =
          climaxUnitId !== null && u.id === climaxUnitId && climaxSequenced && climaxAnchor !== null
            ? climaxAnchor
            : prog(u);
        const win = storyWindow(anchor, u.durationSec, driveDur);
        out.push({ start: win.release * driveDur, end: win.expire * driveDur, entry: e });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  };
  const largestSilentSpan = (seq: SeqEntry[]): number => {
    let cursor = 0;
    let best = 0;
    for (const s of seqSpans(seq)) {
      if (s.start > cursor) best = Math.max(best, s.start - cursor);
      cursor = Math.max(cursor, s.end);
    }
    return Math.max(best, driveDur - cursor);
  };
  // The largest member the seating pass could be asked to
  // seat (unheard woven support); 0 when there is none, in
  // which case the thread's room is not in play.
  const memberRoom = wovenSupport
    .filter(u => !opts.heardKeys.has(u.id))
    .reduce((m, u) => Math.max(m, u.durationSec), 0);
  const memberRoomBefore = memberRoom > 0 ? largestSilentSpan(sequence) : 0;
  if (DATE_FILLER_CAP > 0 && keyedToday > 0 && composedStories > 0 && Number.isFinite(budgetSec)) {
    const candidates = pool
      .filter(
        u =>
          dateRank(u) === 0 &&
          // Kid rows never take a filler seat (Dec 14, 2026) —
          // the date seat included, anniversary or not.
          !isKidAngle(u.angle) &&
          // Spliced-audio cap: the date seat never becomes
          // the plan's second surprise.
          !(
            isSplicedAudioAngle(u.angle) &&
            splicedAudioCapReached(sequence.map(e => e.unit.angle))
          ) &&
          // Leading-question ration: the date seat never
          // becomes a third quiz open (adjacency is judged
          // at the insert seat below).
          !(
            isLeadingQuestionAngle(u.angle) &&
            leadingQuestionCapReached(sequence.map(e => e.unit.angle))
          ) &&
          !chosenIds.has(u.id) &&
          !chosenPlaces.has(u.placeKey) &&
          !u.memorial &&
          !isHouseStory(u),
      )
      .sort((a, b) => prog(a) - prog(b) || byRank(a, b));
    for (const u of candidates) {
      if (dateFillerUnitId !== null) break; // the cap: one per drive
      if (composedStories >= maxStories) break;
      if (total + u.durationSec > budgetSec) continue; // strict fit into the leftover only
      // Route-order seat: before the first story entry past
      // its ground, never past the climax or the portal
      // climax (the close is the close), and ahead of the
      // hosted-filler spackle when it would otherwise land
      // last.
      let insertAt = -1;
      let spackleAt = -1;
      for (let i = 0; i < sequence.length; i++) {
        const e = sequence[i];
        if (e.unit.angle === 'filler_hosted') {
          if (spackleAt === -1) spackleAt = i;
          continue;
        }
        if (
          e.portalClimax === true ||
          (climaxUnitId !== null && e.unit.id === climaxUnitId) ||
          prog(e.unit) > prog(u)
        ) {
          insertAt = i;
          break;
        }
      }
      if (insertAt === -1) insertAt = spackleAt === -1 ? sequence.length : spackleAt;
      const candidateSeq = [...sequence];
      candidateSeq.splice(insertAt, 0, { unit: u });
      // Leading-question ration: the date seat's story
      // neighbours must not themselves be quiz opens.
      if (
        isLeadingQuestionAngle(u.angle) &&
        !leadingQuestionSequenceOk(
          candidateSeq
            .filter(e => e.unit.angle !== 'filler_hosted' && e.kidPool !== true)
            .map(e => e.unit.angle),
        )
      )
        continue;
      // Doom try-and-verify: the seat is refused if it newly
      // dooms any entry under the composer's own model.
      const doomBefore = serialDoom(sequence);
      let newlyDoomed = false;
      for (const id of serialDoom(candidateSeq)) {
        if (!doomBefore.has(id)) {
          newlyDoomed = true;
          break;
        }
      }
      if (newlyDoomed) continue;
      // Member room: the filler never takes the silence the
      // thread's largest member needs.
      if (memberRoom > 0 && memberRoomBefore >= memberRoom && largestSilentSpan(candidateSeq) < memberRoom) {
        continue;
      }
      sequence.splice(insertAt, 0, { unit: u });
      total += u.durationSec;
      dateFillerUnitId = u.id;
    }
  }


  // Non-location kid pool seat (Dec 14, 2026): spot-its,
  // counting games, riddles/jokes, wonder nuggets, and calm-
  // down beats ride the plan's silent spans under Kids+Family.
  // They outrank adult fill (hosted spackle stands down above;
  // this seat runs before the day bank), but they never
  // displace place content: strict leftover fit, serial-doom
  // try-and-verify, member-room guard, no coverage credit, no
  // preview promise, no pair bridge. Caps by kind: games at
  // most one per ~15 minutes, riddles ≤2, wonder ≤2, calm ≤1
  // and late-drive only on a parent-length drive. Never in
  // the first two minutes, never after the climax/arrival,
  // never adjacent to memorial/somber material.
  const kidPoolUnitIds: string[] = [];
  if (kidsInCar && (opts.kidUnits?.length ?? 0) > 0 && composedStories > 0 && Number.isFinite(budgetSec)) {
    const pathDistM = path.reduce(
      (sum, pt, i) => (i === 0 ? sum : sum + haversineM(path[i - 1], pt)),
      0,
    );
    const avgSpeed = driveDur > 0 ? pathDistM / driveDur : 0;
    const castText = [destinationName, ...sequence.map(e => e.unit.placeName)].join(' ').toLowerCase();
    const castTopics = new Set(sequence.flatMap(e => e.unit.topics));
    const derivedContexts: KidContext[] = [];
    if (
      avgSpeed >= 20 ||
      castTopics.has('Highway') ||
      sequence.some(e => isCorridorAngle(e.unit.angle)) ||
      /interstate|freeway|state route/.test(castText)
    ) {
      derivedContexts.push('freeway');
    }
    if (
      castTopics.has('Coast') ||
      castTopics.has('Surf') ||
      /beach|coast|ocean|shore|lagoon|harbor|bay/.test(castText) ||
      path.some(pt => pt.lng <= -117.24)
    ) {
      derivedContexts.push('coast');
    }
    if (
      /downtown|gaslamp|hillcrest|north park|south park|university heights|normal heights|kensington|city heights|old town|balboa park|zoo/.test(castText) ||
      composedStories / Math.max(1, driveDur / 60) >= 0.25
    ) {
      derivedContexts.push('city');
    }
    if (avgSpeed < 17 || derivedContexts.length === 0) derivedContexts.push('residential');
    const kidContexts = new Set<KidContext>(opts.kidContexts?.length ? opts.kidContexts : derivedContexts);
    const daySeed = new Date(opts.nowMs).toISOString().slice(0, 10);
    const rotationRank = (u: LibraryUnit): number => {
      let h = 2166136261;
      const key = `${daySeed}|${u.id}`;
      for (let i = 0; i < key.length; i++) {
        h ^= key.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return h >>> 0;
    };
    const contextRank = (u: LibraryUnit): number => {
      const ctx = kidContextOf(u.angle);
      if (!ctx) return 0;
      const idx = [...kidContexts].indexOf(ctx);
      return idx === -1 ? 99 : idx;
    };
    const kidCandidates = (opts.kidUnits ?? [])
      .filter(u => {
        const kind = kidPoolKindOf(u.angle);
        if (!kind || kind === 'reaction') return false;
        if (u.memorial || isHouseStory(u) || familyHardExcluded(u)) return false;
        const ctx = kidContextOf(u.angle);
        if ((kind === 'spot' || kind === 'counting') && (!ctx || !kidContexts.has(ctx))) return false;
        if ((kind === 'spot' || kind === 'counting') && opts.kidRecentIds?.has(u.id)) return false;
        if ((kind === 'riddle' || kind === 'wonder') && (opts.kidDeadIds?.has(u.id) || opts.heardKeys.has(u.id))) return false;
        return true;
      })
      .sort((a, b) => contextRank(a) - contextRank(b) || rotationRank(a) - rotationRank(b));
    const totalCap = Math.min(6, Math.max(1, Math.floor(budgetSec / 900) + (budgetSec >= 1200 ? 1 : 0)));
    const kindCaps: Record<Exclude<KidPoolKind, 'reaction'>, number> = {
      spot: Math.max(1, Math.ceil(budgetSec / 900)),
      counting: Math.max(1, Math.ceil(budgetSec / 900)),
      riddle: 2,
      wonder: 2,
      calm: budgetSec >= 1800 ? 1 : 0,
    };
    const gameCap = Math.max(1, Math.ceil(budgetSec / 900));
    const seatedByKind = new Map<KidPoolKind, number>();
    const kindOrder: Exclude<KidPoolKind, 'reaction'>[] = [
      'spot',
      'riddle',
      'counting',
      'wonder',
      'spot',
      'counting',
      'riddle',
      'wonder',
      'calm',
    ];
    const somberAdjacent = (e: SeqEntry | undefined): boolean =>
      !!e && (e.unit.memorial === true || e.unit.protectedRegister === true || e.unit.tone === 'somber' || e.unit.toneSecondary === 'somber');
    for (const wantKind of kindOrder) {
      if (kidPoolUnitIds.length >= totalCap) break;
      if ((seatedByKind.get(wantKind) ?? 0) >= kindCaps[wantKind]) continue;
      const gamesSeated = (seatedByKind.get('spot') ?? 0) + (seatedByKind.get('counting') ?? 0);
      if ((wantKind === 'spot' || wantKind === 'counting') && gamesSeated >= gameCap) continue;
      for (const u of kidCandidates) {
        if (kidPoolKindOf(u.angle) !== wantKind) continue;
        if (kidPoolUnitIds.includes(u.id)) continue;
        if (total + u.durationSec > budgetSec) continue;
        // Enumerate silent gaps on the expected-time map and
        // try the largest eligible one first.
        const spans = seqSpans(sequence);
        const gaps: { start: number; end: number; insertAt: number }[] = [];
        let cursor = 0;
        let cursorEntry: SeqEntry | null = null;
        for (const span of spans) {
          if (span.start > cursor) {
            gaps.push({
              start: cursor,
              end: span.start,
              insertAt: cursorEntry ? sequence.indexOf(cursorEntry) + 1 : 0,
            });
          }
          if (span.end > cursor) {
            cursor = span.end;
            cursorEntry = span.entry;
          }
        }
        if (driveDur > cursor) gaps.push({ start: cursor, end: driveDur, insertAt: sequence.length });
        gaps.sort((a, b) => b.end - b.start - (a.end - a.start));
        let seated = false;
        for (const gap of gaps) {
          if (gap.insertAt < 1) continue;
          if (gap.start < 120) continue;
          if (gap.end - gap.start < Math.min(60, u.durationSec * 0.5)) continue;
          const prevEntry = sequence[gap.insertAt - 1];
          const nextEntry = sequence[gap.insertAt];
          if (!nextEntry) continue; // never after the arrival story
          if (somberAdjacent(prevEntry) || somberAdjacent(nextEntry)) continue;
          if (climaxUnitId !== null && prevEntry?.unit.id === climaxUnitId) continue;
          if (wantKind === 'calm') {
            if (gap.start < driveDur * 0.55) continue;
            if (climaxUnitId !== null && nextEntry.unit.id === climaxUnitId) continue;
          }
          const entry: SeqEntry = {
            unit: u,
            kidPool: true,
            kidKind: wantKind,
            kidAnchorProgress: Math.max(0, Math.min(0.98, gap.start / driveDur)),
          };
          const candidateSeq = [...sequence];
          candidateSeq.splice(gap.insertAt, 0, entry);
          const doomBefore = serialDoom(sequence);
          let newlyDoomed = false;
          for (const id of serialDoom(candidateSeq)) {
            if (!doomBefore.has(id)) {
              newlyDoomed = true;
              break;
            }
          }
          if (newlyDoomed) continue;
          if (memberRoom > 0 && memberRoomBefore >= memberRoom && largestSilentSpan(candidateSeq) < memberRoom) {
            continue;
          }
          sequence.splice(gap.insertAt, 0, entry);
          total += u.durationSec;
          kidPoolUnitIds.push(u.id);
          seatedByKind.set(wantKind, (seatedByKind.get(wantKind) ?? 0) + 1);
          seated = true;
          break;
        }
        if (seated) break;
      }
    }
  }

  // On This Day, shape (d) — THE DAY-BANK SEAT (Dec 6,
  // 2026, Erik's direction): today's bank tellings (the
  // day's biggest one or two dated events, partitioned
  // out of the place pools at the top of this compose)
  // may fill the plan's silence, anywhere in the county —
  // the date is the ground they stand on. The seat is
  // fenced like shape (a)'s, with the bank's own terms:
  //   · at most the day's bank (DAY_BANK_CAP, and never
  //     more than the bank holds), in bank rank order;
  //   · PRECEDENCE: when a ground anniversary seats at
  //     its own ground in this plan (a chosen story
  //     carrying today's date, or the shape-(a) filler),
  //     that serve IS the day's date beat and the bank
  //     stands down for the whole tour;
  //   · a STRICT budget fit into the leftover, the same
  //     serial doom try-and-verify, and the same member-
  //     room guard as shape (a);
  //   · never a memorial-class telling, never a house,
  //     never a heard telling, never a second telling of
  //     a chosen place, never past the story cap;
  //   · seated WINDOWLESS at the plan's largest silent
  //     span — the silence it exists to fill — releasing
  //     by sequence position like the hosted filler;
  //   · and, like shape (a), excluded from the coverage
  //     accounting (its item stamp carries role 'filler'):
  //     the bank seasons silence; it never closes a
  //     coverage gap and never displaces place content.
  // The serve is NAMED — by the telling's own framing
  // (the bank's tellings carry their dates in their
  // opening lines; nothing is generated) — and the item
  // stamp carries bank: true beside role 'filler'.
  let dayBankUnitIds: string[] = [];
  const groundDateSeated =
    dateFillerUnitId !== null ||
    sequence.some(e => (e.baseUnitId ?? e.unit.id) !== dateFillerUnitId && dateRank(e.unit) === 0);
  if (bankUnits.length > 0 && composedStories > 0 && Number.isFinite(budgetSec) && !groundDateSeated) {
    for (const u of [...bankUnits].sort((a, b) => fenceRank(a) - fenceRank(b))) {
      if (dayBankUnitIds.length >= Math.min(DAY_BANK_CAP, bankUnits.length)) break;
      if (composedStories + dayBankUnitIds.length >= maxStories) break;
      if (u.memorial || isHouseStory(u)) continue;
      if (fenceFamily && familyHardExcluded(u)) continue;
      if (opts.heardKeys.has(u.id)) continue;
      if (chosenPlaces.has(u.placeKey)) continue;
      // Spliced-audio cap: the bank seat never becomes the
      // plan's second surprise (read live — a bank telling
      // seated earlier in this loop counts).
      if (
        isSplicedAudioAngle(u.angle) &&
        splicedAudioCapReached(sequence.map(e => e.unit.angle))
      )
        continue;
      // Leading-question ration: the bank seat never
      // becomes a third quiz open (read live; adjacency
      // judged at the insert seat below).
      if (
        isLeadingQuestionAngle(u.angle) &&
        leadingQuestionCapReached(sequence.map(e => e.unit.angle))
      )
        continue;
      if (total + u.durationSec > budgetSec) continue; // strict fit into the leftover only
      // Seat at the largest silent span: the entry goes
      // immediately after the entry whose span bounds the
      // gap (at the head when the gap leads the plan; the
      // tail gap appends).
      const spans = seqSpans(sequence);
      let cursor = 0;
      let bestGap = -1;
      let insertAt = sequence.length;
      for (const s of spans) {
        if (s.start - cursor > bestGap) {
          bestGap = s.start - cursor;
          insertAt = sequence.indexOf(s.entry);
        }
        cursor = Math.max(cursor, s.end);
      }
      if (driveDur - cursor > bestGap) insertAt = sequence.length;
      const candidateSeq = [...sequence];
      candidateSeq.splice(insertAt, 0, { unit: u, dayBank: true });
      // Leading-question ration: the bank seat's story
      // neighbours must not themselves be quiz opens.
      if (
        isLeadingQuestionAngle(u.angle) &&
        !leadingQuestionSequenceOk(
          candidateSeq
            .filter(e => e.unit.angle !== 'filler_hosted' && e.kidPool !== true)
            .map(e => e.unit.angle),
        )
      )
        continue;
      // Doom try-and-verify, as shape (a): refused if it
      // newly dooms any entry, itself included.
      const doomBefore = serialDoom(sequence);
      let newlyDoomed = false;
      for (const id of serialDoom(candidateSeq)) {
        if (!doomBefore.has(id)) {
          newlyDoomed = true;
          break;
        }
      }
      if (newlyDoomed) continue;
      // Member room: the bank never takes the silence the
      // thread's largest member needs.
      if (memberRoom > 0 && memberRoomBefore >= memberRoom && largestSilentSpan(candidateSeq) < memberRoom) {
        continue;
      }
      sequence.splice(insertAt, 0, { unit: u, dayBank: true });
      total += u.durationSec;
      dayBankUnitIds.push(u.id);
    }
  }

  // Leading-question ration, final enforcement (Dec 31,
  // 2026): every door above gates its own seat, but the
  // reorder/removal passes between them (climax move,
  // opening-act reorder, portal placement safety, owed
  // protection, house removal) can seat two quiz opens
  // into adjacency by moving or removing what stood
  // between them. The settled sequence is the law: while
  // it violates the ration, remove the offending leading
  // entry — the later of an adjacent pair, or any beyond
  // the cap — preferring to keep a climax/portal-climax
  // seat (remove its leading neighbour instead). Removal
  // here is before every promise computation, so no
  // preview or bridge ever names a removed telling.
  {
    const storyEntries = () =>
      sequence.filter(e => e.unit.angle !== 'filler_hosted' && e.kidPool !== true);
    let guard = 0;
    while (
      !leadingQuestionSequenceOk(storyEntries().map(e => e.unit.angle)) &&
      guard++ < 8
    ) {
      const stories = storyEntries();
      let remove: SeqEntry | null = null;
      let leadingSeen = 0;
      for (let i = 0; i < stories.length; i++) {
        if (!isLeadingQuestionAngle(stories[i].unit.angle)) continue;
        leadingSeen += 1;
        const adjacent =
          i > 0 && isLeadingQuestionAngle(stories[i - 1].unit.angle);
        if (adjacent || leadingSeen > LEADING_QUESTION_CAP_PER_TOUR) {
          const cur = stories[i];
          const prev = stories[i - 1];
          const curIsClimax =
            cur.portalClimax === true ||
            (climaxUnitId !== null && cur.unit.id === climaxUnitId);
          remove =
            adjacent && curIsClimax && prev ? prev : cur;
          break;
        }
      }
      if (!remove) break;
      const at = sequence.indexOf(remove);
      if (at === -1) break;
      sequence.splice(at, 1);
      total -= remove.unit.durationSec;
      if (dateFillerUnitId !== null && remove.unit.id === dateFillerUnitId) {
        dateFillerUnitId = null;
      }
      dayBankUnitIds = dayBankUnitIds.filter(id => id !== remove!.unit.id);
    }
  }

  // The settle-time doom set the promise discipline reads:
  // computed once, after every repair, over the final
  // sequence. entryProtected is the per-entry predicate —
  // windowless entries (portal hops, the portal climax,
  // hosted filler) are protected by construction; windowed
  // entries are protected exactly when the model clears them.
  const settleDoom = serialDoom(sequence);
  const entryProtected = (e: SeqEntry): boolean =>
    e.portal === true ||
    e.portalClimax === true ||
    e.dayBank === true ||
    e.kidPool === true ||
    e.unit.angle === 'filler_hosted' ||
    // The SEQUENCED climax is protected by construction: the
    // composer re-anchored it to the drive's end, and its
    // window is that placement, not ground truth the serial
    // model can judge — the model prices the climax's start
    // after every story it was sequenced past, double-counting
    // sounding time the runner actually spends inside the
    // climax's own window geography (the runner feeds it by
    // position, in its window, as the payoff). A NATURAL
    // climax — an ordinary windowed story that merely happens
    // to be strongest — takes no exemption: the model judges
    // it like any story, which is the Nov 12 Naval Medical
    // Center shape (promised as the tie-off, never played).
    (climaxUnitId !== null && climaxSequenced && (e.baseUnitId ?? e.unit.id) === climaxUnitId) ||
    // Base-id keying (short cuts, Nov 12, 2026): settleDoom
    // was computed over BASE ids, before the version swap;
    // after a swap e.unit.id is the twin's, the lookup would
    // miss, the entry would read as protected, and a bridge
    // could NAME a doomed story the episode then drops —
    // the Nov 12 Kate Sessions defect, reopened by the swap
    // itself. Every post-swap read of a pre-swap set keys on
    // the base id (baseUnitId ?? unit.id).
    !settleDoom.has(e.baseUnitId ?? e.unit.id);

  // Late-presence material (field fix F3, Nov 12, 2026):
  // the woven twin of every windowed story in the final
  // sequence, when the build's pool holds the twin unheard
  // and the twin is not itself seated anywhere in the plan.
  // Attached to the story item; the RUNNER decides at feed
  // time whether the conversion fires (it owns the live
  // position) — see PlanItem.lateTwin.
  const lateTwinByBase = wovenTwinsByBase(units.filter(u => !opts.heardKeys.has(u.id)));
  const sequenceUnitIds = new Set(sequence.map(e => e.unit.id));
  const lateTwinFor = (e: SeqEntry): LibraryUnit | undefined => {
    if (e.portal === true || e.portalClimax === true || e.kidPool === true || e.unit.angle === 'filler_hosted') return undefined;
    const twin = lateTwinByBase.get(e.unit.id);
    if (!twin || twin.id === e.unit.id || sequenceUnitIds.has(twin.id)) return undefined;
    return twin;
  };
  // F3 material is resolved BEFORE the version swap below:
  // lateTwinFor keys on the BASE id, and after a swap the
  // entry's unit is the twin — the lookup would silently
  // find nothing and the conversion would die for exactly
  // the dense-corridor stories it was built for.
  const lateTwinMaterial = new Map<SeqEntry, LibraryUnit>();
  for (const e of sequence) {
    const t = lateTwinFor(e);
    if (t) lateTwinMaterial.set(e, t);
  }

  // Short-cut version assignment (Nov 12, 2026 — Erik's
  // ruling: "density sets the cut"). In sequence space,
  // after EVERY promise-relevant computation: seating is
  // final (the tiling, climax, hops, placement safety, the
  // owed-protection pass all read full durations and are
  // untouched), settleDoom is settled (it prices FULL
  // lengths; a short cut only shrinks sounding time, so a
  // story window-protected at full length is protected at
  // short length — the promise discipline prices the worst
  // case and a swap can never break it; doom is NOT
  // recomputed), and the F3 material above is resolved.
  // What the swap changes is only which row's audio sounds
  // at each seat — and every downstream surface that names
  // stories names PLACE NAMES, which the two versions
  // share, so the preview, the sell, and the bridges are
  // version-invisible by construction.
  const shortTwins = shortCutTwinsByBase(units.filter(u => !opts.heardKeys.has(u.id)));
  // Forward supply per progress decile over the canonical
  // geo pool (twins never enter geoAll — partition saw to
  // that — so counts are per-story, never per-row).
  const decileSupply: number[] = new Array(FAIRNESS_BUCKETS).fill(0);
  for (const u of geoAll) decileSupply[progressBucket(prog(u))] += 1;
  const geoWindows = geoAll.map(u => ({ id: u.id, win: storyWindow(prog(u), u.durationSec, driveDur) }));
  // The forward gap after a seat: expected seconds from the
  // seat's window end to the next canonical candidate's
  // window release FORWARD of the seat's own release (the
  // soundingSpans interval model applied to the candidate
  // pool); with no candidate following, the gap runs to the
  // drive's end. Strictly forward: anchors quantize to
  // segment midpoints, so a neighbor can share the seat's
  // exact release — that neighbor sounds in the seat's own
  // window, not after it, and counting it would zero every
  // gap on quantized ground (the SC-2 veto sim caught this:
  // a tied release is not dead road ahead, it is company).
  const forwardGapSecFor = (e: SeqEntry): number => {
    const anchor =
      climaxUnitId !== null && e.unit.id === climaxUnitId && climaxSequenced && climaxAnchor !== null
        ? climaxAnchor
        : prog(e.unit);
    const win = storyWindow(anchor, e.unit.durationSec, driveDur);
    let nextRelease = Number.POSITIVE_INFINITY;
    for (const { id, win: w } of geoWindows) {
      if (id === e.unit.id) continue;
      if (w.release > win.release && w.release < nextRelease) nextRelease = w.release;
    }
    const gapEnd = Number.isFinite(nextRelease) ? nextRelease : 1;
    return Math.max(0, (gapEnd - win.expire) * driveDur);
  };
  // Keystone seats always play FULL: the climax (any mode),
  // any story on destination ground, and the anchor cast of
  // an anchored thread (destination / onroute / origin /
  // feature). A pure topic thread has no geographic anchor
  // cast — its members are the bulk cast, and density rules
  // them.
  const isKeystoneSeat = (e: SeqEntry): boolean =>
    (climaxUnitId !== null && e.unit.id === climaxUnitId) ||
    e.portalClimax === true ||
    isDestinationArea(e.unit, destination) ||
    (thread !== null && thread.anchorKind !== 'topic' && threadMemberIds.has(e.unit.id));
  const shortVerdictByBaseId = new Map<string, boolean>();
  for (const e of sequence) {
    if (e.portal === true || e.portalClimax === true || e.kidPool === true || e.unit.angle === 'filler_hosted') continue;
    const twin = shortTwins.get(e.unit.id);
    if (!twin || twin.id === e.unit.id || sequenceUnitIds.has(twin.id)) {
      shortVerdictByBaseId.set(e.unit.id, false);
      continue;
    }
    // Rider length appetite (Dec 13, 2026): 'short' takes the
    // short cut at every non-keystone seat that has one (the
    // car asked for shorter stories — density no longer gates);
    // 'deep' keeps full tellings. Keystones always full, and a
    // genuinely large forward gap still vetoes the cut (silence
    // is not a length appetite). Standard/absent: density rules.
    const short =
      opts.riderLength === 'deep'
        ? false
        : opts.riderLength === 'short'
          ? !isKeystoneSeat(e) && forwardGapSecFor(e) < SHORT_CUT_SPARSE_GAP_SEC
          : shortCutVerdict({
              keystone: isKeystoneSeat(e),
              forwardSupply: decileSupply[progressBucket(prog(e.unit))],
              forwardGapSec: forwardGapSecFor(e),
            });
    shortVerdictByBaseId.set(e.unit.id, short);
    if (short) {
      e.baseUnitId = e.unit.id;
      e.unit = servedShortCutUnit(e.unit, twin);
      e.shortCut = true;
    }
  }
  // Portal hops are windowless and sound right after their
  // parent; a hop takes its PARENT seat's verdict (its local
  // density is its parent's segment — it has no ground of
  // its own). The portal climax is a climax seat: never
  // swapped.
  for (const e of sequence) {
    if (e.portal !== true || !e.portalParentId) continue;
    if (shortVerdictByBaseId.get(e.portalParentId) !== true) continue;
    const twin = shortTwins.get(e.unit.id);
    if (!twin || twin.id === e.unit.id || sequenceUnitIds.has(twin.id)) continue;
    e.baseUnitId = e.unit.id;
    e.unit = servedShortCutUnit(e.unit, twin);
    e.shortCut = true;
  }

  // Interleave plan-time bridges + sparing reactions,
  // and stamp each story with its release window.
  const items: PlanItem[] = [];
  let storiesSinceReaction = 0;
  // Through-line bookkeeping: the plan's closing story (the
  // sequenced climax when there is one, else the last
  // non-filler entry) is what the preview promises, and the
  // payoff bridge may only claim a promise that was actually
  // composed — the preview item exists by the time any bridge
  // is built, so the promise is a settled fact, not a hope.
  const closingEntry = [...sequence].reverse().find(e => e.unit.angle !== 'filler_hosted' && e.kidPool !== true);
  // Promise discipline (field fix F2a, Nov 12, 2026): the
  // preview may name only window-protected items. The Nov 12
  // preview promised San Diego River "halfway there" and
  // Naval Medical Center San Diego as the arrival tie-off —
  // River dropped stale-window and NMC never played. So:
  // the climax is promised only when its own window is
  // protected; the closing subject is the last PROTECTED
  // story (an unprotected actual closer is simply not named —
  // closingNamed=false when no story at all is protected);
  // the mid hook is drawn from protected entries only (the
  // Kate Sessions shape — promised halfway, dropped — dies
  // here at the preview surface too); owed subjects pass the
  // same gate at the previewCtx build below.
  const closingProtectedEntry = [...sequence]
    .reverse()
    .find(e => e.unit.angle !== 'filler_hosted' && e.kidPool !== true && entryProtected(e));
  // The preview teases the ACTUAL climax (addendum 4): the
  // winner and its mode when the plan has one; without a
  // winner, the closing story itself, rendered 'late' (it
  // truly is last). F2a: a doomed winner is not teased — the
  // preview falls back to the protected closing subject.
  const climaxEntry = climaxUnitId ? sequence.find(e => e.unit.id === climaxUnitId) : undefined;
  const climaxCtx = climaxUnitId
    ? climaxEntry && entryProtected(climaxEntry)
      ? { subject: climaxSubject ?? '', mode: climaxMode, sequenced: climaxSequenced }
      : null
    : closingEntry && entryProtected(closingEntry)
      ? { subject: closingEntry.unit.placeName, mode: 'late' as const, sequenced: false }
      : null;
  // The spoken episode preview (consolidation §2): the plan's
  // own FIRST item, no longer a job folded into the first
  // bridge. It draws the listener in with the destination, the
  // closing story, and ONE mid-drive subject to listen for.
  // The mid hook is a real story entry strictly between the
  // departure story and the closing story, nearest the drive's
  // midpoint (a thread member wins a near tie — the middle
  // chapter is best on-theme).
  const storyEntries = sequence.filter(e => e.unit.angle !== 'filler_hosted' && e.kidPool !== true);
  // The departure story for mid-hook purposes is the first
  // story after the origin intro (stage A) — the intro
  // situates, the departure story opens, and the mid hook
  // stands strictly between it and the close.
  const departureIdx = Math.max(0, storyEntries.findIndex(e => e.originIntro !== true));
  const midEntry =
    storyEntries.length > 2
      ? storyEntries
          .slice(departureIdx + 1)
          .filter(e => e !== closingEntry && entryProtected(e))
          .sort(
            (a, b) =>
              Math.abs(prog(a.unit) - 0.5) - Math.abs(prog(b.unit) - 0.5) ||
              threadRank(a.unit) - threadRank(b.unit) ||
              prog(a.unit) - prog(b.unit),
          )[0]
      : undefined;
  // "Previously on Miles": ONE previously-heard subject from
  // this route's own ground — destination-area subjects first
  // (the strongest "we came this way" signal), then earliest
  // along the drive. Null when the ledger holds nothing here:
  // the nod is never invented.
  const priorHeardSubject =
    [...priorHeard].sort(
      (a, b) =>
        Number(isDestinationArea(b, destination)) - Number(isDestinationArea(a, destination)) ||
        prog(a) - prog(b) ||
        (a.id < b.id ? -1 : 1),
    )[0]?.placeName ?? null;
  // Owed subjects pass the promise gate by name (F2a): a
  // still-owed subject may be NAMED as owed only when its
  // story is seated in this plan WITH window protection
  // (the F2b pass above fought for exactly that). An owed
  // subject that fails the gate — unseated, or seated in
  // doom — is not named; when every owed subject fails, the
  // tease stays generic (owedUnnamed): a debt acknowledged,
  // no title promised.
  const protectedSubjects = new Set(
    sequence.filter(e => e.kidPool !== true && entryProtected(e)).map(e => normalizePlaceName(e.unit.placeName)),
  );
  const owedKept = (priorDrive?.stillOwedSubjects ?? []).filter(s =>
    protectedSubjects.has(normalizePlaceName(s)),
  );
  const owedUnnamed =
    priorDrive !== null && priorDrive.stillOwedSubjects.length > 0 && owedKept.length === 0;
  const priorDriveForPreview = priorDrive
    ? { threadTopic: priorDrive.threadTopic, stillOwedSubjects: owedKept }
    : null;
  // Thread sell (field fix F4, Nov 12, 2026): the preview
  // sells the thread like a cold open — but a sold promise
  // is still a promise, so the what's-coming is drawn ONLY
  // from window-protected thread members (F2 binds the
  // sell): the protected member count, and the first and
  // last protected member subjects in sequence order.
  const protectedMembers = thread
    ? sequence.filter(
        e =>
          e.unit.angle !== 'filler_hosted' &&
          e.kidPool !== true &&
          // Base-id keying: memberIds are base ids; a swapped
          // member's unit id is its twin's (see entryProtected).
          thread.memberIds.includes(e.baseUnitId ?? e.unit.id) &&
          entryProtected(e),
      )
    : [];
  const threadSell =
    thread && protectedMembers.length > 0
      ? {
          count: protectedMembers.length,
          firstSubject: protectedMembers[0].unit.placeName,
          lastSubject: protectedMembers[protectedMembers.length - 1].unit.placeName,
        }
      : null;
  // Authored arc beats (Dec 30, 2026, stage C — Erik
  // approved): premise, turn, payoff designated HERE, at
  // compose, from the thread's window-protected members
  // only — promise discipline binds every arc subject
  // exactly as it binds the climax and the sell (a beat
  // that may drop is never designated, never named).
  // Premise is the opening member; payoff is the climax
  // when the climax is a protected member, else the
  // closing protected member; turn is the protected
  // member nearest the drive's midpoint standing between
  // them in sequence — and the preview's mid hook IS the
  // turn when one stands, so the hook the preview speaks
  // and the bridge that must call back the premise are
  // the same story. Portal hops never carry a beat (their
  // bridge is the hop framing); the portal climax may
  // carry the payoff. Fewer than two distinct protected
  // members → no arc, and every surface behaves as today.
  const arcMembers = protectedMembers.filter(e => e.portal !== true && e.originIntro !== true);
  const arcPremiseEntry = arcMembers[0] ?? null;
  const arcPayoffEntry =
    (climaxEntry && arcMembers.includes(climaxEntry) ? climaxEntry : arcMembers[arcMembers.length - 1]) ??
    null;
  const arcTurnEntry =
    arcPremiseEntry && arcPayoffEntry && arcPremiseEntry !== arcPayoffEntry
      ? (arcMembers
          .filter(
            e =>
              e !== arcPremiseEntry &&
              e !== arcPayoffEntry &&
              // The turn stands BETWEEN premise and payoff in
              // sequence — its bridge calls back a premise the
              // listener has actually reached, never one still
              // ahead (callback honesty, the bridge ledger's
              // own rule).
              sequence.indexOf(e) > sequence.indexOf(arcPremiseEntry) &&
              sequence.indexOf(e) < sequence.indexOf(arcPayoffEntry),
          )
          .sort(
            (a, b) =>
              Math.abs(prog(a.unit) - 0.5) - Math.abs(prog(b.unit) - 0.5) || prog(a.unit) - prog(b.unit),
          )[0] ?? null)
      : null;
  const arcBeats: ArcBeats | null =
    arcPremiseEntry &&
    arcPayoffEntry &&
    arcPremiseEntry !== arcPayoffEntry &&
    sequence.indexOf(arcPayoffEntry) > sequence.indexOf(arcPremiseEntry)
      ? {
          premiseSubject: arcPremiseEntry.unit.placeName,
          premiseUnitId: arcPremiseEntry.baseUnitId ?? arcPremiseEntry.unit.id,
          turnUnitId: arcTurnEntry ? (arcTurnEntry.baseUnitId ?? arcTurnEntry.unit.id) : null,
          payoffUnitId: arcPayoffEntry.baseUnitId ?? arcPayoffEntry.unit.id,
        }
      : null;
  const previewCtx =
    storyEntries.length > 0
      ? buildPreviewContext({
          thread,
          destinationName,
          storyCount: storyEntries.length,
          closing: closingProtectedEntry?.unit ?? closingEntry?.unit ?? null,
          closingNamed: closingProtectedEntry !== undefined,
          climax: climaxCtx,
          // Stage C: the preview's mid hook is the arc's
          // turn when one stands (see arc designation).
          mid: (arcTurnEntry ?? midEntry)?.unit ?? null,
          previouslyHeardSubject: priorHeardSubject,
          priorDrive: priorDriveForPreview,
          owedUnnamed,
          threadSell,
          audience,
          riderAck: opts.riderAck ?? null,
          kidsInCar,
          // Situating open (stage A): origin/corridor/
          // duration facts + the welcome register's inputs.
          // Drive minutes only from a real estimate (the
          // Routes drive time or the budget it set) — never
          // from the pool-sum fallback, which would invent
          // a duration the drive does not have.
          originName,
          corridorName: opts.corridorName ?? null,
          driveMinutes:
            opts.driveSec != null
              ? Math.round(opts.driveSec / 60)
              : Number.isFinite(budgetSec)
                ? Math.round(budgetSec / 60)
                : null,
          familiarity: opts.riderFamiliarity ?? null,
          repeatRider:
            priorDrive !== null || priorHeardSubject !== null || (opts.driveRecords?.length ?? 0) > 0,
          premiseSubject: arcBeats?.premiseSubject ?? null,
        })
      : null;
  const previewText = previewCtx ? previewTextFor(previewCtx) : null;
  const promiseMade = previewText !== null && climaxCtx !== null;
  const previewFacts =
    previewText !== null
      ? {
          threadPromised: thread !== null,
          previouslyDrive: priorDrive !== null,
          previouslySubject: priorHeardSubject !== null,
        }
      : null;
  // The episode's bridge ledger (field fix lane 1b): one
  // ledger threaded through every bridge this compose authors,
  // in plan order — openings rotate, the thread callout fires
  // once, and no connective-bank line can repeat (lane 1: bank
  // lines no longer author into bridges at all).
  const bridgeLedger = newBridgeEpisodeState();
  // Planned silence (Nov 11, 2026): composed beats seated at
  // named seams — after the climax, after a memorial/somber
  // story, before a chapter across a long corridor stretch.
  // Guards: never in the first 60 s of the tour (the seam's
  // expected start is the preceding story's expected end),
  // never back-to-back, at most 3 per tour. The beat is a queue
  // item, not an absence: the runner plays it as occupied time
  // over the ambience bed.
  // On This Day (Dec 5, 2026): today's anniversary tellings
  // among the build's units, by id — the item loop stamps
  // serves from this map (base identities; see the stamp).
  const todaysAnniversaries = new Map<string, StoryDate>();
  for (const u of allUnits) {
    const matched = anniversaryOn(u.anniversary, today.month, today.day);
    if (matched !== null) {
      todaysAnniversaries.set(u.id, matched);
    }
  }
  let silencesSeated = 0;
  sequence.forEach((entry, i) => {
    const u = entry.unit;
    // Bridges join story → story only: a filler spackle gets no
    // pair bridge (it is not a place the bridge can name), and
    // neither does a day-bank seat (Dec 6, 2026 — the bank is
    // not a place this drive is going; a bridge naming it
    // would lie about the road).
    if (
      i > 0 &&
      u.angle !== 'filler_hosted' &&
      sequence[i - 1].unit.angle !== 'filler_hosted' &&
      entry.dayBank !== true &&
      sequence[i - 1].dayBank !== true &&
      entry.kidPool !== true &&
      sequence[i - 1].kidPool !== true
    ) {
      const prev = sequence[i - 1].unit;
      // Elastic target: the expected travel time from the
      // previous story's END to this story's window opening,
      // clamped to the bridge bounds.
      const gapSec = Math.max(0, (prog(u) - prog(prev)) * driveDur - prev.durationSec);
      const target = Math.max(
        BRIDGE_MIN_SEC,
        Math.min(BRIDGE_MAX_SEC, Math.round(gapSec - WINDOW_LEAD_SEC)),
      );
      // Portal bridges keep their authored connection line and
      // take no thread context; every other bridge gets real
      // connective context (thread, the pair, and — for
      // callbacks — only items earlier in THIS plan). The
      // bridge into the portal climax additionally carries the
      // off-route flag: its framing must be honest about the
      // hop (consolidation §4).
      const context = entry.portal
        ? undefined
        : buildBridgeContext({
            earlier: sequence.slice(0, i).map(e => e.unit),
            prev,
            next: u,
            thread,
            isClimaxBridge: climaxUnitId !== null && u.id === climaxUnitId,
            climaxLast: climaxSequenced,
            promiseMade,
            offRoute: entry.portalClimax === true,
            // Promise discipline (F2c): a bridge into a story
            // seated in serial doom may not name it — the
            // story is not committed, and the Nov 12 Kate
            // Sessions bridge spoke a name the episode then
            // dropped. entryProtected is the settle-time
            // verdict; the runner re-checks live for drops
            // the plan did not predict.
            nextUncommitted: !entryProtected(entry),
            audience,
            kidsInCar,
            // Authored arc (stage C): the bridge into the
            // turn / payoff carries the obligation to call
            // back the premise (base-id keying, as ever).
            arcBeat:
              arcBeats && (entry.baseUnitId ?? entry.unit.id) === arcBeats.turnUnitId
                ? ('turn' as const)
                : arcBeats && (entry.baseUnitId ?? entry.unit.id) === arcBeats.payoffUnitId
                  ? ('payoff' as const)
                  : undefined,
            premiseSubject: arcBeats?.premiseSubject ?? null,
          });
      const text = bridgeTextFor(prev, u, {
        targetSec: target,
        portalTopic: entry.portal ? entry.sharedTopic : undefined,
        context,
        episode: bridgeLedger,
        kidsInCar,
      });
      items.push({
        kind: 'bridge',
        id: `bridge:${prev.id}>${u.id}`,
        label: `Bridge — ${prev.placeName} to ${u.placeName}`,
        durationSec: spokenSec(text),
        prevUnitId: prev.id,
        nextUnitId: u.id,
        text,
        ready: true,
        targetDurationSec: target,
      });
    }
    const isFiller = u.angle === 'filler_hosted' || entry.dayBank === true || entry.kidPool === true;
    // On This Day (Dec 5, 2026): the anniversary serve stamp —
    // the keyed date (year + the seed's own label) and whether
    // the serve is named under the loudness policy (named at
    // the ground; the filler seat quiet). Read off the entry's
    // BASE identity: a short-cut swap replaces the entry's
    // unit with the cut row (whose own stamp is null — the
    // registry keys the base angle), and the serve is still
    // the dated telling. Undated units and dated units
    // serving on any other day carry no stamp.
    const annDate: StoryDate | null = !isFiller || entry.dayBank === true
      ? (todaysAnniversaries.get(entry.baseUnitId ?? u.id) ?? null)
      : null;
    const annRole: 'story' | 'filler' =
      (dateFillerUnitId !== null && (entry.baseUnitId ?? u.id) === dateFillerUnitId) || entry.dayBank === true
        ? 'filler'
        : 'story';
    // The climax flag marks the winner in every mode (the
    // manifest, the wrap-up and telemetry read it); the
    // re-anchor applies only when sequencing actually moved it.
    const isClimax = climaxUnitId !== null && u.id === climaxUnitId;
    // The portal climax is windowless (consolidation §4): it
    // releases by sequence position in the final stretch, so
    // it carries a synthetic late anchor — where it SOUNDS on
    // the expected-time map — and no release window at all.
    const anchor = entry.portalClimax
      ? Math.min(0.98, Math.max(CLIMAX_ZONE_START, 1 - u.durationSec / driveDur))
      : entry.kidPool === true && entry.kidAnchorProgress !== undefined
        ? entry.kidAnchorProgress
        : isClimax && climaxSequenced && climaxAnchor !== null
          ? climaxAnchor
          : prog(u);
    const win =
      !isFiller && !entry.portal && !entry.portalClimax ? storyWindow(anchor, u.durationSec, driveDur) : null;
    items.push({
      kind: isFiller ? 'filler' : 'story',
      id: u.id,
      label: u.placeName,
      durationSec: u.durationSec,
      unit: u,
      ready: true,
      anchorProgress: anchor,
      ...(win ? { releaseProgress: win.release, expireProgress: win.expire } : {}),
      ...(isClimax ? { climax: true } : {}),
      ...(entry.portal ? { portal: true, portalParentId: entry.portalParentId } : {}),
      ...(entry.kidPool ? { kidPool: true, kidKind: entry.kidKind } : {}),
      ...(entry.portalClimax ? { portalClimax: true } : {}),
      ...(!isFiller && lateTwinMaterial.get(entry) ? { lateTwin: lateTwinMaterial.get(entry) } : {}),
      ...(entry.shortCut ? { shortCut: true, versionOf: entry.baseUnitId } : {}),
      ...(annDate
        ? {
            onThisDay: {
              year: annDate.year,
              label: annDate.label,
              // The bank's serve is named by direction
              // (Dec 6, 2026): the telling voices its own
              // date. Place-key serves keep the loudness
              // policy exactly as it stood.
              named: entry.dayBank === true ? true : namedForServe(annRole),
              role: annRole,
              ...(entry.dayBank === true ? { bank: true } : {}),
            },
          }
        : {}),
    });
    // Planned silence seating (Nov 11, 2026): directly after
    // the story whose seam it is, ahead of any reaction tissue.
    if (!isFiller && silencesSeated < 3 && items[items.length - 1]?.kind !== 'silence') {
      const expectedEndSec = anchor * driveDur + u.durationSec;
      let seam: { name: string; sec: number } | null = null;
      if (memorialClassFor(u) || colorSuppressedFor(u)) {
        seam = { name: 'post-memorial', sec: 4 };
      } else if (isClimax) {
        seam = { name: 'post-climax', sec: 3 };
      } else if (i < sequence.length - 1) {
        const nextU = sequence[i + 1].unit;
        const corridorGapSec = Math.max(0, (prog(nextU) - prog(u)) * driveDur - u.durationSec);
        if (corridorGapSec >= 300) seam = { name: 'corridor', sec: 3 };
      }
      if (seam && expectedEndSec >= 60) {
        items.push({
          kind: 'silence',
          id: `silence:after-${u.id}`,
          label: 'Planned silence',
          durationSec: seam.sec,
          ready: true,
          seam: seam.name,
          prevUnitId: u.id,
          ...(i < sequence.length - 1 ? { nextUnitId: sequence[i + 1].unit.id } : {}),
        });
        silencesSeated += 1;
      }
    }
    if (!isFiller) storiesSinceReaction += 1;
    if (storiesSinceReaction >= 3 && i < sequence.length - 1) {
      const reactionIndex = Math.floor(i / 3);
      if (kidsInCar && (opts.kidReactionUnits?.length ?? 0) > 0) {
        const clips = opts.kidReactionUnits as LibraryUnit[];
        const dayOffset = Math.floor(opts.nowMs / 86400000);
        const clip = clips[(dayOffset + reactionIndex) % clips.length];
        items.push({
          kind: 'reaction',
          id: `reaction:${i}`,
          label: clip.placeName,
          durationSec: clip.durationSec,
          text: clip.storyText ?? undefined,
          unit: clip,
          kidPool: true,
          kidKind: 'reaction',
          ready: true,
        });
      } else {
        const bank = kidsInCar ? KID_REACTION_BANK : REACTION_BANK;
        const reaction = spokenFormText(bank[reactionIndex % bank.length]);
        items.push({
          kind: 'reaction',
          id: `reaction:${i}`,
          label: 'Reaction',
          durationSec: estimateDurationSec(reaction),
          text: reaction,
          ready: true,
        });
      }
      storiesSinceReaction = 0;
    }
  });

  // The preview item stands FIRST (consolidation §2): ~30 s of
  // framing before the departure story. It is not a story — no
  // unit, no anchor, no window — and nothing downstream counts
  // it as one (the manifest reads story items; the runner's
  // heard/owed accounting reads story items; the gap pass
  // reads story windows).
  if (previewText !== null) {
    items.unshift({
      kind: 'preview',
      id: 'preview',
      label: 'Episode preview',
      durationSec: spokenSec(previewText),
      text: previewText,
      ready: true,
    });
  }

  // Acts summary (composer v3, commit B): the settled plan's
  // shape by act, counted from the final items — story items
  // only, seated by anchor (the portal climax's synthetic late
  // anchor seats it in the climax act, where it sounds). The
  // floor flags come from the sweep; the rest is the plan as
  // built, so the decisions record describes what shipped.
  const actsSummary: ActsSummary = {
    opening: { stories: 0, landmark: 0, corridor: 0, floorSub: floorSubByAct[0] },
    middle: { stories: 0, landmark: 0, corridor: 0, floorSub: floorSubByAct[1] },
    climax: { stories: 0, landmark: 0, corridor: 0, floorSub: floorSubByAct[2] },
  };
  const actLines = [actsSummary.opening, actsSummary.middle, actsSummary.climax];
  for (const it of items) {
    if (it.kind !== 'story' || !it.unit) continue;
    const line = actLines[actIndexForProgress(it.anchorProgress ?? 0)];
    line.stories += 1;
    if (it.unit.angle.startsWith('landmark')) line.landmark += 1;
    else if (isCorridorClassAngle(it.unit.angle)) line.corridor += 1;
  }

  // Member seeking (the member-fetch lever): the plan asks
  // for the ONE bounded member fetch when the thread's
  // seatable supply in hand — the seating pass's own
  // candidacy filter over the fetched set plus any member
  // units already fetched — cannot fill the member cap,
  // while the county index still promises depth on the
  // topic. No index support supplied → never seeking (the
  // pre-lever shape); local candidacy at the cap → no
  // fetch, however deep the index runs.
  let wovenMembersSeeking: string | null = null;
  // Thread-carried seat need (Nov 4, 2026): the floor is
  // ASSESSED post-guarantee in the build staging, but the
  // member fetch is sized from THIS plan, before the
  // guarantee runs. The composed plan's own geo coverage is
  // the predictor, and it is conservative in the safe
  // direction: the guarantee only ADDS geo-anchored
  // coverage, so a plan at or above the floor here can
  // never engage the mode (its need stays the standing
  // cap), while a plan below the floor here is provisioned
  // for the carried cap whether or not the guarantee
  // ultimately lifts it back over — the fetch then simply
  // over-provisions, bounded and once.
  let wovenMemberNeed = WOVEN_MEMBER_CAP;
  if (thread && geoCoverageOfItems(items, driveDur) < THREAD_CARRIED_FLOOR) {
    wovenMemberNeed = WOVEN_MEMBER_CAP_CARRIED;
  }
  // (Thread re-anchor, Nov 5, 2026: an anchored thread with
  // no extension topic seeks nothing — there is no topic for
  // the member fetch to fetch on.)
  if (thread && thread.topic !== null && (opts.wovenIndexSupport?.get(thread.topic) ?? 0) > 0) {
    const usedIds = new Set<string>();
    const usedPlaces = new Set<string>();
    for (const it of items) {
      if (it.kind === 'story' && it.unit) {
        usedIds.add(it.unit.id);
        usedPlaces.add(it.unit.placeKey);
      }
    }
    const inHand = wovenMemberCandidates([...units, ...(opts.memberUnits ?? [])], {
      topic: thread.topic,
      heardKeys: opts.heardKeys,
      climaxUnitId,
      usedIds,
      usedPlaces,
      path,
      destination,
      audience,
    });
    if (inHand.length < wovenMemberNeed) wovenMembersSeeking = thread.topic;
  }

  const totalSec = items.reduce((s, it) => s + it.durationSec, 0);
  return {
    destinationName,
    destination,
    path,
    audience,
    driveSec: null,
    budgetSec: Number.isFinite(budgetSec) ? budgetSec : totalSec,
    items,
    totalSec,
    skippedHeard,
    topicsMatched,
    toneMatched,
    thread,
    // (Thread re-anchor, Nov 5, 2026: a thread the listener
    // picked off the menu is a user thread — the decisions
    // record's vocabulary is unchanged; the finer source
    // story lives in the menu record below.)
    threadSource: !thread
      ? null
      : opts.threadChoice !== undefined
        ? threadMenu?.source === 'menu-pick'
          ? 'user'
          : 'detected'
        : thread.topic !== null && input.topics.includes(thread.topic)
          ? 'user'
          : 'detected',
    threadMenu,
    toneMenu: opts.toneMenu ?? null,
    climaxUnitId,
    climaxMode,
    climaxSubject,
    climaxDistanceKm,
    portalClimaxSeeking,
    wovenMembersSeeking,
    wovenMemberNeed,
    // The composer never assesses thread-carried — the
    // staging does, post-guarantee (assessThreadCarried).
    threadCarried: null,
    previewFacts,
    // Preset-blind storage (◆3): kid register shaped the text above;
    // the retained context must not label the server episode row.
    previewContext: previewCtx ? { ...previewCtx, kidsInCar: undefined, familiarity: undefined } : null,
    // The opening subject is the sequence's first story —
    // the origin intro when seated (stage A), else the
    // opening-act winner / departure story (stage B).
    openingSubject: storyEntries[0]?.unit.placeName ?? openingUnit?.placeName ?? null,
    arcBeats,
    actsSummary,
    corridorRetiredStretches: opts.corridorTellingCounts ? retiredStretches.size : null,
    // The composer seats no woven members itself — seating is
    // the post-guarantee pass (seatWovenMembers), so a freshly
    // composed plan carries the empty record.
    wovenMembers: { count: 0, topics: [], unitIds: [] },
    // On This Day (Dec 5, 2026): the date record — always
    // present, so the decisions telemetry has one shape.
    onThisDay: {
      dateKey: `${today.month}-${today.day}`,
      keyedToday,
      fillerUnitId: dateFillerUnitId,
      dayBankUnitIds,
      namedUnitIds: items.filter(it => it.onThisDay?.named).map(it => it.id),
    },
    kidPoolUnitIds,
  };
}

/**
 * Hard cap on woven members per episode (Nov 4, 2026): the
 * seated-members simulation's winning configuration. The cap
 * is a COUNT, never a seconds share — the sim proved a
 * 25–40% woven-seconds cap arithmetically inert (a substantive
 * episode needs ≥ half the budget covered, and a capped share
 * below that line can never cross it in a corridor-dead
 * drive), so no seconds cap exists here by design.
 */
export const WOVEN_MEMBER_CAP = 4;

/**
 * The member cap inside a thread-carried episode (Nov 4,
 * 2026): when the road cannot fill half the drive, members
 * anchor the episode and the cap rises to fill — 8 members
 * at the shelf's ~250 s telling length is ~2,000 s, enough
 * to cross the substance line (half of a 2,400 s budget)
 * that 4 members arithmetically cannot. Bounded, and in
 * thread-carried mode only: a normal episode never seats
 * more than WOVEN_MEMBER_CAP.
 */
export const WOVEN_MEMBER_CAP_CARRIED = 8;

/**
 * The thread-carried floor: the mode engages only when the
 * plan's geo-anchored coverage — stories plus Coverage
 * Guarantee fills, woven members excluded — covers less
 * than this fraction of the drive. "The road cannot fill
 * roughly half the drive" (Erik, Nov 4, 2026), measured
 * with the codebase's standing interval model (the same
 * sounding spans the guarantee walks and the grader scores
 * silence with), on the post-guarantee plan.
 */
export const THREAD_CARRIED_FLOOR = 0.5;

/** The build staging's thread-carried verdict on a plan (see assessThreadCarried). */
export interface ThreadCarried {
  /** The mode engaged: a thread exists and geo coverage sits below the floor. */
  active: boolean;
  /** Geo-anchored coverage as a fraction of the drive, members excluded, post-guarantee. */
  geoCoverageFraction: number;
  /** The member cap seating runs under for this plan (the carried cap when active). */
  memberCap: number;
}

/**
 * Geo-anchored coverage of an item list, as a fraction of
 * the drive: the union of the sounding spans of every
 * story/filler item that is NOT a woven member — composed
 * geo stories, portal hops and the portal climax, hosted
 * fillers, and the Coverage Guarantee's fills all count
 * (they are the road's own material); members never do
 * (they are what the floor measures the NEED for). One
 * exception (Dec 5, 2026): the On This Day date-filler
 * seat's span does not count — a date fact never closes a
 * coverage gap. The
 * standing interval model throughout: windowed stories
 * sound across their windows, windowless ones at their
 * anchors.
 */
function geoCoverageOfItems(items: PlanItem[], driveSec: number): number {
  if (!(driveSec > 0)) return 0;
  let covered = 0;
  let cursor = 0;
  for (const span of soundingSpans(items, driveSec)) {
    if (span.item.woven) continue;
    // On This Day (Dec 5, 2026): the date-filler seat never
    // counts as coverage — the Coverage Guarantee (and the
    // thread-carried floor measured from this fraction)
    // behaves as if the seasoning weren't there. A date
    // fact never closes a coverage gap.
    if (span.item.onThisDay?.role === 'filler') continue;
    if (span.item.kidPool) continue;
    if (span.end <= cursor) continue;
    covered += span.end - Math.max(span.start, cursor);
    cursor = Math.max(cursor, span.end);
  }
  return covered / driveSec;
}

/** A settled plan's geo-anchored coverage fraction (see geoCoverageOfItems). */
export function geoCoverageFraction(plan: RoutePlan): number {
  return geoCoverageOfItems(plan.items, plan.driveSec ?? plan.budgetSec);
}

/**
 * The serial sounding check over a BUILT plan (field fix lane
 * 2): walk the items in plan order, accumulating real
 * durations; a windowed story is DOOMED when the stage would
 * only free for it after its window has closed at the safety
 * pace — the runner's gate would drop it stale even on a
 * drive that merely outruns the map modestly. Windowless
 * items (portals, members, fillers) and tissue simply consume
 * sequence time. The composer's portal repair runs the same
 * walk over the pre-build sequence with estimated tissue;
 * this items-level form is the verification surface (the
 * harness asserts composed and member-seated plans carry no
 * doomed geo story).
 */
export function planDoomedStoryIds(
  items: PlanItem[],
  driveSec: number,
  paceFactor: number = SERIAL_PACE_SAFETY,
): string[] {
  if (!(driveSec > 0)) return [];
  const doomed: string[] = [];
  let t = 0;
  for (const it of items) {
    if (it.kind === 'story' && it.releaseProgress !== undefined && it.expireProgress !== undefined) {
      if ((t * paceFactor) / driveSec > it.expireProgress) doomed.push(it.id);
      t = Math.max(t, it.releaseProgress * driveSec) + it.durationSec;
    } else {
      t += it.durationSec;
    }
  }
  return doomed;
}

/**
 * The thread-carried assessment (Nov 4, 2026): run by the
 * build staging on the POST-GUARANTEE plan — the Coverage
 * Guarantee has claimed its ground (its fills are geo
 * coverage and count), the normal seating pass has run
 * (its members are excluded from the measure by
 * construction, so the verdict is the same before or after
 * it). Active requires a thread: without one there is no
 * pool to carry the episode, whatever the road's silence.
 * The record rides the plan into the route_plan_started
 * decisions telemetry.
 */
export function assessThreadCarried(plan: RoutePlan): ThreadCarried {
  const fraction = geoCoverageFraction(plan);
  // Road anchoring (Nov 20, 2026): a thread the seating pass
  // demoted to flavor (threadCarry.carries=false — its cast
  // is mostly far) anchors no carried rebuild, however quiet
  // the road: the mode exists to let a LOCAL thread carry an
  // episode, and a demoted thread's members are exactly what
  // the carry test refused. Plans no seating pass has judged
  // (threadCarry absent) assess exactly as before.
  const active =
    plan.thread !== null && fraction < THREAD_CARRIED_FLOOR && plan.threadCarry?.carries !== false;
  return {
    active,
    geoCoverageFraction: fraction,
    memberCap: active ? WOVEN_MEMBER_CAP_CARRIED : WOVEN_MEMBER_CAP,
  };
}

/** One sounding span of a plan, in expected travel seconds (a story or a filler). */
interface SoundingSpan {
  item: PlanItem;
  start: number;
  end: number;
}

/**
 * When each story SOUNDS, in expected travel seconds — the
 * Coverage Guarantee's interval model (routeGapFill's
 * storyIntervalsSec, mirrored, the way this codebase mirrors
 * shared geometry across the seam): a windowed story sounds
 * across [release, expire]; a windowless one (portal, woven
 * member, hosted filler) sounds at its anchor for its
 * duration. Bridges, reactions and the preview are tissue,
 * never coverage.
 */
function soundingSpans(items: PlanItem[], driveSec: number): SoundingSpan[] {
  const out: SoundingSpan[] = [];
  for (const it of items) {
    if ((it.kind !== 'story' && it.kind !== 'filler') || !it.unit) continue;
    const anchorSec = (it.anchorProgress ?? 0) * driveSec;
    const start = it.releaseProgress !== undefined ? it.releaseProgress * driveSec : anchorSec;
    const end = it.expireProgress !== undefined ? it.expireProgress * driveSec : start + it.durationSec;
    out.push({
      item: it,
      start: Math.max(0, Math.min(driveSec, start)),
      end: Math.max(0, Math.min(driveSec, end)),
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

interface MemberGap {
  /** The silent span, in expected travel seconds. */
  start: number;
  end: number;
  /** The sounding items bounding the span (null at the drive's edges). */
  prev: PlanItem | null;
  next: PlanItem | null;
}

/**
 * The plan's silent gaps: the complement of the sounding
 * spans inside [0, driveSec], in drive order, each carrying
 * the items that bound it (bridge surgery needs the pair).
 * Two closures: when the plan has a climax item, gaps at or
 * after the climax's own span are closed — a member never
 * sounds after the closing story; and the departure edge
 * (the silence before the first sounding story) is closed —
 * the episode opens with the preview and the road's own
 * first story, and a member needs a sounding story before
 * it for its bridge in to hang from.
 *
 * Thread-carried mode (openDeparture) lifts the second
 * closure only: a member may open the episode (the preview
 * frames it, and the first story of a composed plan never
 * needed a bridge in either). The climax closure is NOT
 * lifted — a member still never sounds after the closing
 * story, whether that story is the road's or the
 * designated member climax.
 */
function memberGaps(items: PlanItem[], driveSec: number, openDeparture = false): MemberGap[] {
  const spans = soundingSpans(items, driveSec);
  const climaxItem = items.find(i => i.climax) ?? null;
  const climaxStart = climaxItem
    ? (spans.find(s => s.item === climaxItem)?.start ?? Number.POSITIVE_INFINITY)
    : Number.POSITIVE_INFINITY;
  const gaps: MemberGap[] = [];
  let cursor = 0;
  let prev: PlanItem | null = null;
  for (const span of spans) {
    if (span.start > cursor) gaps.push({ start: cursor, end: span.start, prev, next: span.item });
    cursor = Math.max(cursor, span.end);
    prev = span.item;
  }
  if (cursor < driveSec) gaps.push({ start: cursor, end: driveSec, prev, next: null });
  return gaps.filter(g => (openDeparture || g.prev !== null) && g.start < climaxStart);
}

// ------------------------------------------------------------ road anchoring (Nov 20, 2026)
//
// The graded negotiation (road-anchoring-design-2026-11-20,
// Erik's Item 3 ruling at the Nov 20 gate): distance argues,
// it doesn't veto. Anchoring enters member selection as a
// MULTIPLIER on the ranking score — never a per-member
// binary gate (the rejected design) — priced on two axes
// (projectionAlongPath): lateral distance to the polyline,
// and along-track displacement outside the driven span.
// Three harder rules ride on the graded core:
//  - the thread-carry test (§1.3): the cast's aggregate
//    anchoredness decides whether a thread seats members at
//    all, or demotes to flavor (seatWovenMembers);
//  - the presence wall (§1.4): a presence-register corridor
//    segment seats off-route only when its extent overlaps
//    the driven extent — register truth, absolute, the one
//    binary that survives (corridorPinInDrivenSpan, applied
//    at the portal-hop lane in composeRoutePlan);
//  - the keystone excursion (§1.5): ONE far member per
//    episode may seat above the ordinary cost range,
//    announced as an excursion, capped (seatWovenMembers).
// The constants below are the tuning surface; plan capture
// records every seated member's price (PlanItem.anchorCost)
// so the curves tune from field episodes, not from argument
// (design §3/§4).

/** The local band: a combined anchoring factor at or above this is low-cost ground (the carry test's unit). */
export const ANCHOR_LOCAL_FACTOR = 0.5;

/**
 * The ordinary-seating floor: a member whose combined factor
 * falls below this does not seat in the ordinary pass — it
 * can only enter as the episode's one keystone excursion.
 * This boundary is the "normal cost range" §1.5 names: at
 * the design's anchor points it admits a story ~15 km off
 * the road inside the span, and refuses one ~5 km behind the
 * origin however close to the road's line it sits.
 */
export const MEMBER_COST_FLOOR = 0.2;

/**
 * The keystone excursion caps (§1.5, Erik's ruling: one
 * announced far member per episode, capped ~25–30 km — the
 * band's top, 30 km, taken): lateral distance to the route,
 * and along-track displacement outside the span, each. An
 * excursion ranges off THIS drive; a member displaced
 * farther than the cap in either axis is another drive's
 * story entirely. The presence wall is never waived for a
 * keystone (corridor members are not member candidacy in
 * any case — candidacy is landmark-class).
 */
export const KEYSTONE_LATERAL_CAP_M = 30000;
export const KEYSTONE_DISPLACEMENT_CAP_M = 30000;

/** The thread-carry bar (§1.3): a cast carries when at least this share of its minutes sit in the local band. */
export const THREAD_CARRY_LOCAL_SHARE = 0.5;

/**
 * Lateral credit (design §1.2): full credit inside the
 * landmark radius (3 km — LANDMARK_PATH_RADIUS_M, the
 * composer's standing local radius), about half at 8 km,
 * about a tenth at 25 km. Log-log interpolation between the
 * anchor points (a power law through all three); past
 * 25 km the last slope extends to a floor, so credit keeps
 * shrinking without ever quite reaching zero — distance
 * argues, it doesn't veto.
 */
function lateralCredit(lateralM: number): number {
  const pts: ReadonlyArray<readonly [number, number]> = [
    [3000, 1],
    [8000, 0.5],
    [25000, 0.1],
  ];
  if (!(lateralM > pts[0][0])) return 1;
  for (let i = 1; i < pts.length; i++) {
    if (lateralM <= pts[i][0]) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const t = (Math.log(lateralM) - Math.log(x0)) / (Math.log(x1) - Math.log(x0));
      return Math.exp(Math.log(y0) + t * (Math.log(y1) - Math.log(y0)));
    }
  }
  const [x0, y0] = pts[pts.length - 2];
  const [x1, y1] = pts[pts.length - 1];
  const slope = (Math.log(y1) - Math.log(y0)) / (Math.log(x1) - Math.log(x0));
  return Math.max(0.02, y1 * Math.exp(slope * (Math.log(lateralM) - Math.log(x1))));
}

/**
 * Along-track credit: free inside the driven span, then a
 * steep quadratic falloff in kilometres of displacement —
 * 2 km behind the start keeps ~⅗ of a member's pull, 5 km
 * keeps ~⅕, 12 km ~1/24. A member 15 km behind the start is
 * not a bit worse than one 2 km behind; it is unreachable,
 * and the curve says so (design §1.2).
 */
function alongCredit(displacementM: number): number {
  if (!(displacementM > 0)) return 1;
  const km = displacementM / 1000;
  return 1 / (1 + (km / 2.5) ** 2);
}

/** A story's anchoring price against a route (design §1.2). */
export interface AnchorCost {
  /** Lateral distance to the route polyline, metres. */
  lateralM: number;
  /** Along-track metres behind the origin (0 inside the span). */
  behindM: number;
  /** Along-track metres past the destination (0 inside the span). */
  beyondM: number;
  /** The combined multiplier on the ranking score, 0..1. */
  factor: number;
  /** In the local band — low combined cost (factor ≥ ANCHOR_LOCAL_FACTOR). */
  local: boolean;
}

export function anchorCostFor(pin: GeoPoint, path: GeoPoint[]): AnchorCost {
  const proj = projectionAlongPath(pin, path);
  const factor = lateralCredit(proj.lateralM) * alongCredit(Math.max(proj.behindM, proj.beyondM));
  return {
    lateralM: proj.lateralM,
    behindM: proj.behindM,
    beyondM: proj.beyondM,
    factor,
    local: factor >= ANCHOR_LOCAL_FACTOR,
  };
}

/**
 * The presence wall's interim test (design §1.4 + §3): TRUE
 * when a corridor segment's extent overlaps the driven
 * extent, judged on the shelf row's single pin (≈ the
 * segment midpoint): the pin must sit on the driven road
 * (within the landmark radius laterally) with its projection
 * inside the driven span (the standing 250 m corridor
 * buffer forgiving pin placement at the span's ends). The
 * full extent build — start/end coordinates per segment,
 * from the finite corridor census — replaces this test with
 * true extent overlap; until then the interim's error
 * direction is the design's stated safe one: a long segment
 * whose midpoint sits outside the span may still overlap it,
 * so borderline segments over-drop. Over-dropping is the
 * safe direction (the field failure was presence copy
 * served for ground the driver never covered).
 */
export function corridorPinInDrivenSpan(u: { lat: number; lng: number }, path: GeoPoint[]): boolean {
  const proj = projectionAlongPath({ lat: u.lat, lng: u.lng }, path);
  return (
    proj.lateralM <= LANDMARK_PATH_RADIUS_M && proj.behindM <= 250 && proj.beyondM <= 250
  );
}

/**
 * The thread-carry verdict (design §1.3), computed by the
 * first seating pass and carried on the plan: the cast's
 * aggregate anchoredness — the share of cast minutes (the
 * thread's topic carriers already in the plan, plus the
 * members the pass proposes) sitting in the local band.
 * carries=false demotes the thread to flavor: it still ranks
 * geo stories and colors bridges, but it seats no members
 * and anchors no thread-carried rebuild.
 */
export interface ThreadCarryVerdict {
  /** The thread seats members (false = demoted to flavor). */
  carries: boolean;
  /** Local-band share of the cast's minutes, 0..1. */
  localShare: number;
  /** The cast's total minutes, in seconds of telling. */
  castSec: number;
  /** The cast's local-band minutes, in seconds of telling. */
  localSec: number;
}

/**
 * Member candidacy (Nov 4, 2026): the units that could seat
 * as woven members of a thread right now — landmark-class,
 * woven-eligible, carrying the thread's topic, unheard at
 * story level, not the plan's climax, not already in the
 * plan (by id or by place: one telling per place per plan),
 * and OFF the route's corridor (the destination circle,
 * else the landmark path radius — a member is an off-route
 * story by construction). Strongest first — the composer's
 * standing weight (the telling's length), id as the
 * deterministic tiebreak. The seating pass seats from this
 * list; the composer's member-seeking signal counts it —
 * one candidacy rule for both, so the fetch is asked for
 * exactly what seating could spend.
 */
export function wovenMemberCandidates(
  units: LibraryUnit[],
  args: {
    topic: string;
    heardKeys: ReadonlySet<string>;
    climaxUnitId: string | null;
    usedIds: ReadonlySet<string>;
    usedPlaces: ReadonlySet<string>;
    path: GeoPoint[];
    destination: GeoPoint;
    /**
     * The build's audience coloring (Nov 5, 2026): under
     * 'family', hard-class units are out of candidacy (member
     * units arrive here WITHOUT passing the composer's
     * partition — a member-fetched spooky-primary unit must
     * not seat) and gray candidates rank below clean ones.
     * Absent/'standard' = the standing candidacy exactly.
     */
    audience?: RouteAudience;
    kidsInCar?: boolean;
  },
): LibraryUnit[] {
  const inCorridor = (u: LibraryUnit): boolean =>
    haversineM({ lat: u.lat, lng: u.lng }, args.destination) <= DESTINATION_RADIUS_M ||
    distanceToPathM({ lat: u.lat, lng: u.lng }, args.path) <= LANDMARK_PATH_RADIUS_M;
  const famRank = (u: LibraryUnit): number => (u.generatedKid ? (args.kidsInCar ? -1 : 2) : args.audience === 'family' ? familyRankOf(u) : 0);
  return units
    .filter(
      u =>
        u.angle.startsWith('landmark') &&
        // Kid rows are never members (Dec 14, 2026): a member
        // seats off its ground, and kid tellings seat only at
        // theirs, under the Kids preset's own tiling.
        !isKidAngle(u.angle) &&
        // Short cuts are never members (defense in depth:
        // candidacy already requires wovenEligible, which a
        // twin never carries — the explicit predicate keeps
        // the rule true even if a presence regen ever
        // derives twin entries).
        !isShortCutAngle(u.angle) &&
        u.wovenEligible === true &&
        u.topics.includes(args.topic) &&
        !args.heardKeys.has(u.id) &&
        u.id !== args.climaxUnitId &&
        !args.usedIds.has(u.id) &&
        !args.usedPlaces.has(u.placeKey) &&
        !inCorridor(u) &&
        (args.audience !== 'family' || !familyHardExcluded(u)),
    )
    .sort(
      (a, b) =>
        famRank(a) - famRank(b) ||
        // House demotion (F1): member candidacy is where the
        // Nov 12 chain formed — houses sort last here too, so
        // a thread only a house can carry still finds its
        // strongest house, but any non-house member outranks
        // every house regardless of length.
        houseRank(a) - houseRank(b) ||
        b.durationSec - a.durationSec ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

/**
 * Woven seated members (Nov 4, 2026, Erik's ruling on the
 * seated-members simulation): the production form of the
 * sim's winning configuration (≤4 members/episode at
 * presence-audit eligibility — 26 substantive thread-bearing
 * episodes of 40 in the sim, vs 9 climax-only).
 *
 * A plan with a through-line thread gains up to
 * WOVEN_MEMBER_CAP additional stories: OFF-ROUTE units from
 * the build's fetched set that are woven-eligible (presence
 * audit: weave-safe + mixed, Protected excluded — the flag
 * the caller baked in from src/data/routePresence), carry
 * the thread's topic, and are landmark-class (the sim's pool
 * was landmark-class by construction, and the portal climax's
 * standing rule). They seat as members of the episode —
 * IN ADDITION TO their climax candidacy in compose, never
 * instead of it: the climax is already settled when this
 * pass runs, and the climax unit itself is excluded here,
 * so a story is never both.
 *
 * ORDER IN THE BUILD (the Coverage Guarantee's precedence):
 * this pass runs AFTER fillRouteGaps in the App's staging —
 * the guarantee's library-first fills and generated stories
 * claim their ground first, and members seat only into the
 * silence that remains. A member therefore never displaces
 * sounding material of any kind: it is placed at the start
 * of the largest silent gap it fits ENTIRELY inside, as a
 * windowless insert (it releases by plan order, like a
 * portal), with honest bridges on both sides where the
 * plan's bridge pattern calls for them — the bridge in
 * frames the range along the thread (narration seam:
 * BridgeContext.wovenSubject), never proximity. Heard
 * exclusion is story-level, exactly as everywhere (a member
 * that plays burns from the ledger like any story — the
 * caller's next build hears it gone), one telling per place
 * per plan holds, and the corridor lifetime cap is untouched
 * (members are off-route by construction).
 *
 * THREAD-CARRIED MODE (opts.threadCarried — Erik, Nov 4,
 * 2026): the staging calls this pass a second time, with
 * the raised cap, when assessThreadCarried engaged the
 * mode on the guaranteed plan. Three rules change, and
 * only three:
 *  1. ANCHORING: the departure edge opens — a member may
 *     be the episode's first story (the preview frames
 *     it), so a plan with little or no geo spine composes
 *     from the thread pool along the budget timeline
 *     instead of producing no episode at all. Placement
 *     is the same largest-gap discipline; the members
 *     spread across the timeline and the act shape falls
 *     out of the spread.
 *  2. THE CLIMAX POSITION: when the plan has NO climax
 *     winner of its own (plan.climaxUnitId null — the
 *     road offered nothing to crown), the strongest
 *     unheard on-thread member is RESERVED before general
 *     seating and placed inside the final third, marked
 *     as the plan's climax (mode 'thread'). This is the
 *     no-geo-spine case only: an existing geo/portal
 *     climax is never displaced, never followed (the
 *     climax gap closure still binds), and never joined
 *     by a member in its slot. When the strongest member
 *     cannot fit the final third, no designation happens
 *     — it seats as an ordinary member and the episode
 *     closes naturally.
 *  3. FRAMING: with at least one member seated in total,
 *     the preview is re-authored from the plan's stashed
 *     composed context plus the settled shape — the
 *     narration seam's thread-carried framing ("the
 *     road's quiet today, so this drive follows a
 *     thread"), which never places a member on the route.
 * The cap in this mode counts the plan's TOTAL members
 * (the normal pass's seats included): the second call
 * tops the episode up, it does not seat a second cast.
 *
 * ROAD ANCHORING (Nov 20, 2026 — the graded negotiation,
 * road-anchoring-design): candidates are priced against
 * the route on two axes (lateral + along-track) and the
 * price multiplies their ranking score within the standing
 * class rungs; below MEMBER_COST_FLOOR a member seats only
 * as the episode's one keystone excursion (inside the
 * §1.5 caps, marked on its item, its price filed for
 * capture); and before any of that, the thread-carry test
 * judges the cast's aggregate anchoredness — a mostly-far
 * cast demotes the thread to flavor and this pass seats
 * nothing (the plan returns with only the verdict added).
 *
 * Pure and deterministic — no network, no clock — so the
 * harness and the grader run the very code the App runs.
 * Returns the plan unchanged (same object) when nothing
 * seats: no thread, no eligible candidate, or no gap a
 * candidate fits.
 */
export function seatWovenMembers(
  plan: RoutePlan,
  units: LibraryUnit[],
  opts: { heardKeys: Set<string>; maxMembers?: number; threadCarried?: boolean; kidsInCar?: boolean },
): RoutePlan {
  const thread = plan.thread;
  if (!thread) return plan;
  // Thread re-anchor (Nov 5, 2026): members are imported ON
  // the thread's extension topic — an anchored thread whose
  // cast carries no topic has nothing to import on, so no
  // member can ever seat (its own cast already tiles in the
  // episode). Return before candidacy reads the null topic.
  if (thread.topic === null) return plan;
  const driveSec = plan.driveSec ?? plan.budgetSec;
  if (!(driveSec > 0)) return plan;
  const carried = opts.threadCarried === true;
  const cap = opts.maxMembers ?? (carried ? WOVEN_MEMBER_CAP_CARRIED : WOVEN_MEMBER_CAP);
  if (cap <= 0) return plan;

  const usedIds = new Set<string>();
  const usedPlaces = new Set<string>();
  for (const it of plan.items) {
    if (it.kind === 'story' && it.unit) {
      usedIds.add(it.unit.id);
      usedPlaces.add(it.unit.placeKey);
    }
  }
  // Spliced-audio cap (Dec 30, 2026): candidacy itself is
  // filtered, so every seating path below (carried climax,
  // ordinary pass, keystone) inherits the cap — the plan's
  // seated surprise counts first, and at most one spliced
  // candidate (the strongest in candidacy order) survives
  // to contest a member seat.
  let splicedKept = plan.items.reduce(
    (n, i) => n + (i.unit && isSplicedAudioAngle(i.unit.angle) ? 1 : 0),
    0,
  );
  const candidates = wovenMemberCandidates(units, {
    topic: thread.topic,
    heardKeys: opts.heardKeys,
    climaxUnitId: plan.climaxUnitId,
    usedIds,
    usedPlaces,
    path: plan.path,
    destination: plan.destination,
    audience: plan.audience,
    kidsInCar: opts.kidsInCar === true,
  }).filter(u => {
    if (!isSplicedAudioAngle(u.angle)) return true;
    splicedKept += 1;
    return splicedKept <= 1;
  });
  // Leading-question ration (Dec 31, 2026): candidacy is
  // capped the same way — the plan's seated quiz opens
  // count first, and at most enough leading candidates
  // to fill the ration survive to contest a member seat.
  // Adjacency is positional and judged at the gap below.
  let leadingKept = countLeadingQuestionAngles(
    plan.items.map(i => i.unit?.angle),
  );
  const rationedCandidates = candidates.filter(u => {
    if (!isLeadingQuestionAngle(u.angle)) return true;
    leadingKept += 1;
    return leadingKept <= LEADING_QUESTION_CAP_PER_TOUR;
  });
  // Members the plan already carries (the normal pass's
  // seats, when this is the thread-carried top-up call):
  // the cap binds the plan's total, and the returned
  // record counts them all.
  const alreadySeated = plan.items
    .filter(i => i.woven && i.unit)
    .map(i => i.unit as LibraryUnit);
  if (candidates.length === 0 && !(carried && alreadySeated.length > 0)) return plan;

  // ---------------------------------------------------------- road anchoring (Nov 20, 2026)
  // Price every candidate against the route (anchorCostFor:
  // lateral + along-track), then three judgments, in order:
  // the carry test on the cast, the cost-adjusted seating
  // order with its ordinary floor, and the one keystone
  // excursion. The portal discount (§1.5, narrow form) is
  // folded into the effective factor here: a HOUSE member
  // whose follow-on — the stronger story it portals into —
  // is already in the plan AND anchored has its own distance
  // discounted to the local band (the listener is being
  // handed off, not relocated); the discount dies when the
  // follow-on is itself far. The OTHER portal sense — the
  // range-off-road hop (PlanItem.portal, a topic-chained
  // seat) — is a member for cost purposes and gets NO
  // discount: if it did, the exception would re-admit the
  // exact seats this item exists to stop (§1.5's warning;
  // hops are priced by the wall in compose, not here).
  const costOf = new Map<string, AnchorCost>();
  const costFor = (u: LibraryUnit): AnchorCost => {
    let c = costOf.get(u.id);
    if (!c) {
      c = anchorCostFor({ lat: u.lat, lng: u.lng }, plan.path);
      costOf.set(u.id, c);
    }
    return c;
  };
  const planStoryUnits = plan.items
    .filter(i => i.kind === 'story' && i.unit)
    .map(i => i.unit as LibraryUnit);
  const factorOf = new Map<string, number>();
  for (const u of candidates) {
    let f = costFor(u).factor;
    if (isHouseStory(u)) {
      const followAnchored = planStoryUnits.some(
        t => t.id !== u.id && isPortalTarget(u, t) && costFor(t).factor >= ANCHOR_LOCAL_FACTOR,
      );
      if (followAnchored) f = Math.max(f, ANCHOR_LOCAL_FACTOR);
    }
    factorOf.set(u.id, f);
  }
  // The cost-adjusted seating order: the multiplier rides
  // the ranking score (the telling's length — candidacy's
  // strength proxy) WITHIN the standing class rungs (Family
  // rank, house rank stay above it, as everywhere).
  const famRankOf = (u: LibraryUnit): number => (plan.audience === 'family' ? familyRankOf(u) : 0);
  const adjusted = [...rationedCandidates].sort(
    (a, b) =>
      famRankOf(a) - famRankOf(b) ||
      houseRank(a) - houseRank(b) ||
      b.durationSec * (factorOf.get(b.id) ?? 1) - a.durationSec * (factorOf.get(a.id) ?? 1) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  // The thread-carry test (§1.3), judged on the cast: the
  // thread's topic carriers already in the plan (geo seats,
  // hops, the anchor — destination-role stories price by
  // their own geometry, which puts them in the span) plus
  // the members this pass proposes (adjusted order, up to
  // the cap's room), weighted by MINUTES, not member count —
  // a long far telling weighs what it costs the listener.
  // Computed once and carried on the plan (plan.threadCarry)
  // so the top-up call and assessThreadCarried read the same
  // judgment; a demoted thread returns here with its flavor
  // intact and seats nothing.
  let carryVerdict = plan.threadCarry ?? null;
  if (!carryVerdict) {
    let castSec = 0;
    let localSec = 0;
    const tally = (sec: number, factor: number): void => {
      castSec += sec;
      if (factor >= ANCHOR_LOCAL_FACTOR) localSec += sec;
    };
    for (const it of plan.items) {
      if (it.kind === 'story' && it.unit && it.unit.topics.includes(thread.topic)) {
        tally(it.durationSec, costFor(it.unit).factor);
      }
    }
    const room = Math.max(0, cap - alreadySeated.length);
    for (const u of adjusted.slice(0, room)) tally(u.durationSec, factorOf.get(u.id) ?? 1);
    carryVerdict = {
      carries: castSec === 0 || localSec / castSec >= THREAD_CARRY_LOCAL_SHARE,
      localShare: castSec === 0 ? 1 : localSec / castSec,
      castSec,
      localSec,
    };
  }
  if (!carryVerdict.carries) return { ...plan, threadCarry: carryVerdict };
  // The episode's keystone budget: spent when a prior pass
  // already seated the excursion (its item carries the mark).
  let keystoneUsed = plan.items.some(i => i.woven === true && i.keystone === true);

  let items: PlanItem[] = [...plan.items];
  // The episode's bridge ledger, continued (field fix lane
  // 1b): this pass authors INTO a composed episode, so its
  // bridges inherit what the composed bridges already used —
  // seeded from their texts, then extended by every bridge
  // authored here, in order.
  const bridgeLedger = bridgeEpisodeStateFromTexts(
    plan.items.filter(i => i.kind === 'bridge' && typeof i.text === 'string').map(i => i.text as string),
  );
  const seated: LibraryUnit[] = [...alreadySeated];
  // Short cuts (Nov 12, 2026): the member-form density
  // inputs — the pass's twin pool (unheard only, mirroring
  // the composer's construction) and the plan's sounding
  // supply per progress decile (its story spans; the road's
  // own material is the supply a member joins).
  const memberTwins = shortCutTwinsByBase(units.filter(u => !opts.heardKeys.has(u.id)));
  const spanSupply: number[] = new Array(FAIRNESS_BUCKETS).fill(0);
  for (const span of soundingSpans(plan.items, driveSec)) {
    if (span.item.kind === 'story') {
      spanSupply[progressBucket(Math.min(0.999, span.start / driveSec))] += 1;
    }
  }
  // The thread-carried climax designation (this pass only):
  // the strongest member reserved for the final third when
  // the road crowned nothing. Null in normal mode, and
  // whenever an existing climax stands or the strongest
  // member cannot fit the zone.
  let carriedClimax: LibraryUnit | null = null;
  // The units sounding before a boundary item, for bridge
  // callbacks (the composer's own convention: every entry
  // before the next story, its prev included) — recomputed
  // per seat from the working items.
  const earlierUnits = (boundary: PlanItem | null): LibraryUnit[] => {
    const out: LibraryUnit[] = [];
    for (const it of items) {
      if (boundary !== null && it === boundary) break;
      if ((it.kind === 'story' || it.kind === 'filler') && it.unit) out.push(it.unit);
    }
    return out;
  };

  // Seat one candidate into one gap, with the bridge
  // surgery the adjacency calls for. Shared by the general
  // loop and (thread-carried mode) the climax designation:
  // asClimax marks the item as the plan's climax and gives
  // its bridge in the payoff treatment — the preview the
  // framing pass below authors WILL have promised it, and
  // the hop off the road is framed as one (offRoute), never
  // as ground ahead.
  const insertIntoGap = (
    cand: LibraryUnit,
    gap: MemberGap,
    asClimax: boolean,
    asKeystone = false,
  ): void => {
    // Version assignment (short cuts, Nov 12, 2026): a
    // member seats into a SILENT gap — sparse context by
    // construction, so the verdict resolves FULL in
    // essentially every real case, which is the doctrine
    // (a sparse stretch → a long carries). The rule still
    // runs, in its member form: forward supply = the plan's
    // sounding stories in the gap's decile; forward gap =
    // the silent span itself. The thread-carried member
    // climax is a climax seat — always full (asClimax skips
    // the swap entirely). A keystone excursion (road
    // anchoring §1.5) is likewise a peak seat: it plays FULL
    // (the short-cut doctrine's own keystone rule — keystone
    // seats always play full).
    let served = cand;
    let short = false;
    if (!asClimax && !asKeystone) {
      const twin = memberTwins.get(cand.id);
      if (twin && twin.id !== cand.id && !usedIds.has(twin.id)) {
        const supply = spanSupply[progressBucket(Math.min(0.999, gap.start / driveSec))] ?? 0;
        if (
          shortCutVerdict({ keystone: false, forwardSupply: supply, forwardGapSec: gap.end - gap.start })
        ) {
          served = servedShortCutUnit(cand, twin);
          short = true;
        }
      }
    }
    const memberCost = costFor(cand);
    const memberItem: PlanItem = {
      kind: 'story',
      id: served.id,
      label: served.placeName,
      durationSec: served.durationSec,
      unit: served,
      ready: true,
      anchorProgress: gap.start / driveSec,
      woven: true,
      // Road anchoring (Nov 20, 2026): the price this seat
      // paid, filed on the item for the episode capture —
      // the candidate's own pin prices the seat (a short-cut
      // swap serves the same place at another length, so the
      // price is the base candidate's).
      anchorCost: {
        lateralM: Math.round(memberCost.lateralM),
        behindM: Math.round(memberCost.behindM),
        beyondM: Math.round(memberCost.beyondM),
        factor: Math.round(memberCost.factor * 1000) / 1000,
      },
      ...(asKeystone ? { keystone: true } : {}),
      ...(asClimax ? { climax: true } : {}),
      ...(short ? { shortCut: true, versionOf: cand.id } : {}),
    };
    const bridgeTarget = (fromAnchorSec: number, fromDur: number, toAnchorSec: number): number =>
      Math.max(
        BRIDGE_MIN_SEC,
        Math.min(
          BRIDGE_MAX_SEC,
          Math.round(Math.max(0, toAnchorSec - fromAnchorSec - fromDur) - WINDOW_LEAD_SEC),
        ),
      );
    const memberAnchorSec = gap.start;
    const insert: PlanItem[] = [];
    // The bridge IN — only where the plan's own pattern has
    // one: a story (not a filler) sounding before the member.
    if (gap.prev && gap.prev.kind === 'story' && gap.prev.unit) {
      const prev = gap.prev.unit;
      const context = asClimax
        ? buildBridgeContext({
            earlier: earlierUnits(gap.next),
            prev,
            next: served,
            thread,
            isClimaxBridge: true,
            climaxLast: true,
            promiseMade: true,
            offRoute: true,
            audience: plan.audience,
            kidsInCar: opts.kidsInCar === true,
            // Authored arc (stage C): the carried climax is
            // the arc's payoff — its bridge calls back the
            // premise the composer designated.
            arcBeat: plan.arcBeats ? ('payoff' as const) : undefined,
            premiseSubject: plan.arcBeats?.premiseSubject ?? null,
          })
        : buildBridgeContext({
            earlier: earlierUnits(gap.next),
            prev,
            next: served,
            thread,
            isClimaxBridge: false,
            promiseMade: false,
            nextWoven: true,
            audience: plan.audience,
            kidsInCar: opts.kidsInCar === true,
          });
      const target = bridgeTarget(
        (gap.prev.anchorProgress ?? 0) * driveSec,
        prev.durationSec,
        memberAnchorSec,
      );
      const text = bridgeTextFor(prev, served, { targetSec: target, context, episode: bridgeLedger });
      insert.push({
        kind: 'bridge',
        id: `bridge:${prev.id}>${served.id}`,
        label: `Bridge — ${prev.placeName} to ${served.placeName}`,
        durationSec: spokenSec(text),
        prevUnitId: prev.id,
        nextUnitId: served.id,
        text,
        ready: true,
        targetDurationSec: target,
      });
    }
    insert.push(memberItem);
    // The bridge OUT — back to the road's next story, when
    // there is one and it is a story (not filler spackle).
    // When that story is the plan's climax, this bridge is
    // the payoff bridge and is composed as one (an off-route
    // portal climax keeps its honest hop framing).
    if (gap.next && gap.next.kind === 'story' && gap.next.unit) {
      const next = gap.next.unit;
      // The designated member climax (thread-carried mode)
      // earns the payoff treatment exactly as a composed
      // climax does — it is sequenced as the closing peak
      // and the reframed preview promises it — with the
      // honest hop framing (offRoute): it is not on the road.
      const nextIsCarriedClimax = carriedClimax !== null && next.id === carriedClimax.id;
      const isClimaxNext =
        nextIsCarriedClimax || (plan.climaxUnitId !== null && next.id === plan.climaxUnitId);
      // Promise discipline (F2c): the bridge OUT of a member
      // names the road's next story only when that story is
      // window-protected in the PROSPECTIVE plan (this member
      // spliced in) — the member's own bulk can be what dooms
      // it, and the verdict must price that in.
      const prospective = [...items];
      prospective.splice(gap.next ? prospective.indexOf(gap.next) : prospective.length, 0, memberItem);
      const nextDoomed =
        gap.next.releaseProgress !== undefined &&
        planDoomedStoryIds(prospective, driveSec).includes(next.id);
      const context = buildBridgeContext({
        earlier: [...earlierUnits(gap.next), served],
        prev: served,
        next,
        thread,
        isClimaxBridge: isClimaxNext,
        climaxLast: nextIsCarriedClimax ? true : plan.climaxMode !== 'natural',
        promiseMade: nextIsCarriedClimax
          ? true
          : plan.previewFacts !== null && plan.climaxUnitId !== null,
        offRoute: gap.next.portalClimax === true || nextIsCarriedClimax,
        // The bridge OUT of a member returns to the road: an
        // anchor's job (Nov 11, 2026).
        prevWoven: true,
        nextUncommitted: nextDoomed,
        audience: plan.audience,
        kidsInCar: opts.kidsInCar === true,
        // Authored arc (stage C): a member spliced in
        // immediately before the turn/payoff replaces its
        // incoming bridge — the replacement carries the
        // same premise-callback obligation (base-id keying).
        arcBeat:
          plan.arcBeats && (gap.next.versionOf ?? gap.next.id) === plan.arcBeats.turnUnitId
            ? ('turn' as const)
            : plan.arcBeats && (gap.next.versionOf ?? gap.next.id) === plan.arcBeats.payoffUnitId
              ? ('payoff' as const)
              : undefined,
        premiseSubject: plan.arcBeats?.premiseSubject ?? null,
      });
      const target = bridgeTarget(
        memberAnchorSec,
        served.durationSec,
        (gap.next.anchorProgress ?? 0) * driveSec,
      );
      const text = bridgeTextFor(served, next, { targetSec: target, context, episode: bridgeLedger });
      insert.push({
        kind: 'bridge',
        id: `bridge:${served.id}>${next.id}`,
        label: `Bridge — ${served.placeName} to ${next.placeName}`,
        durationSec: spokenSec(text),
        prevUnitId: served.id,
        nextUnitId: next.id,
        text,
        ready: true,
        targetDurationSec: target,
      });
    }
    // Splice: before the next sounding item — or at its
    // incoming bridge, which the two new bridges replace (it
    // named a pair that no longer stands adjacent).
    let at = gap.next ? items.indexOf(gap.next) : items.length;
    if (gap.prev && gap.next && at > 0) {
      const before = items[at - 1];
      if (
        before.kind === 'bridge' &&
        before.prevUnitId === gap.prev.unit?.id &&
        before.nextUnitId === gap.next.unit?.id
      ) {
        items.splice(at - 1, 1);
        at -= 1;
      }
    }
    items.splice(at, 0, ...insert);
    seated.push(served);
    usedIds.add(cand.id);
    // A swapped member spends BOTH ids: the twin can never
    // seat again as a second telling of the same story.
    if (short) usedIds.add(served.id);
    usedPlaces.add(cand.placeKey);
  };

  // Portal-or-nothing (Nov 14, 2026): the silent span
  // between a house story and the payload it portals into
  // is RESERVED — no member (and no carried climax) may
  // seat there, or the payload would no longer be the
  // next story after the house. Bridges and composed
  // tissue still cross the span; only a story
  // interposition breaks the rule. Evaluated on the live
  // gap objects, so it holds as seating splits gaps.
  // Leading-question ration: a leading member seats only
  // into a gap whose story neighbours are not themselves
  // quiz opens (the cap already bound candidacy; a member
  // seated earlier in this pass counts live).
  const leadingGapOk = (cand: LibraryUnit, g: MemberGap): boolean => {
    if (!isLeadingQuestionAngle(cand.angle)) return true;
    if (
      leadingQuestionCapReached(items.map(i => i.unit?.angle))
    )
      return false;
    if (g.prev?.unit && isLeadingQuestionAngle(g.prev.unit.angle)) return false;
    if (g.next?.unit && isLeadingQuestionAngle(g.next.unit.angle)) return false;
    return true;
  };
  const portalSpan = (g: MemberGap): boolean => {
    const prev = g.prev?.unit;
    const next = g.next?.unit;
    return (
      prev !== undefined &&
      next !== undefined &&
      isHouseStory(prev) &&
      isPortalTarget(prev, next)
    );
  };

  // Keystone eligibility (road anchoring §1.5): inside the
  // excursion caps on BOTH axes. Shared by the designation
  // below and the general loop's keystone pass.
  const keystoneEligible = (u: LibraryUnit): boolean => {
    const c = costFor(u);
    return (
      c.lateralM <= KEYSTONE_LATERAL_CAP_M &&
      Math.max(c.behindM, c.beyondM) <= KEYSTONE_DISPLACEMENT_CAP_M
    );
  };

  // The climax designation (thread-carried mode only, and
  // only when the road crowned nothing): reserve the
  // strongest member BEFORE general seating and place it
  // inside the final third — preferring the tail gap, so
  // the member closes the episode; any gap whose
  // final-third room fits it is the fallback. Its span
  // then closes later gaps to members exactly as a
  // composed climax's does (memberGaps reads the item).
  // Road anchoring (Nov 20, 2026): "strongest" reads the
  // cost-adjusted order (adjusted[0]), and the designee
  // must be able to hold the seat — ordinarily priced
  // (factor at the floor), or the episode's keystone
  // excursion when far (§1.5 is framed on exactly this
  // seat: the thread climax is the episode's peak, the one
  // deliberate excursion). A top candidate beyond the
  // excursion caps designates nothing; the general loop
  // still seats what it can.
  const designateAsKeystone =
    adjusted.length > 0 &&
    (factorOf.get(adjusted[0].id) ?? 1) < MEMBER_COST_FLOOR &&
    !keystoneUsed &&
    keystoneEligible(adjusted[0]);
  if (
    carried &&
    plan.climaxUnitId === null &&
    adjusted.length > 0 &&
    seated.length < cap &&
    // House guard (portal-or-nothing, Nov 14, 2026 — this
    // subsumes F1's narrower guard): a house is never
    // designated the carried climax. The climax closes the
    // episode; nothing follows it, so a house there could
    // never carry its payload. The member rules below govern
    // a house's seating instead.
    !isHouseStory(adjusted[0]) &&
    // Anchoring eligibility: ordinarily priced, or the keystone.
    ((factorOf.get(adjusted[0].id) ?? 1) >= MEMBER_COST_FLOOR || designateAsKeystone)
  ) {
    const cand = adjusted[0];
    const zoneStartSec = CLIMAX_ZONE_START * driveSec;
    const fits = memberGaps(items, driveSec, true)
      .filter(g => !portalSpan(g) && leadingGapOk(adjusted[0], g))
      .map(g => {
        // In the tail gap the member takes the closing
        // position proper — it ENDS where the drive ends,
        // like a sequenced climax — when that position is
        // inside the zone; elsewhere the earliest in-zone
        // position in the gap.
        const atSec =
          g.next === null
            ? Math.max(g.start, zoneStartSec, g.end - cand.durationSec)
            : Math.max(g.start, zoneStartSec);
        return atSec + cand.durationSec <= g.end ? { gap: g, atSec } : null;
      })
      .filter((x): x is { gap: MemberGap; atSec: number } => x !== null)
      .sort(
        (a, b) =>
          Number(b.gap.next === null) - Number(a.gap.next === null) ||
          b.gap.end - b.atSec - (a.gap.end - a.atSec) ||
          a.atSec - b.atSec,
      )[0];
    if (fits) {
      carriedClimax = cand;
      if (designateAsKeystone) keystoneUsed = true;
      insertIntoGap(
        cand,
        { start: fits.atSec, end: fits.gap.end, prev: fits.gap.prev, next: fits.gap.next },
        true,
        designateAsKeystone,
      );
    }
  }

  // House member rules (field fix F1, Nov 12, 2026, as
  // superseded by portal-or-nothing, Nov 14, 2026): at most
  // ONE house/architecture member per episode (the F1
  // backstop stands), and — the Nov 14 rule — a house member
  // seats ONLY into a gap whose next story is the stronger
  // story it portals into (housePortal's linkage: a subject
  // link, or the house's own ground inside the neighborhood
  // radius): the member sounds inside the gap and its
  // payload is the very next story the episode tells. A gap
  // at the plan's tail, or before any other story, seats no
  // house — a house-only thread therefore seats NO member
  // (its houses have nothing to open onto inside the plan),
  // where F1 once seated its strongest. The rest of the
  // episode fills from the geo pool and non-house members
  // as usual.
  const houseMembersSeated = (): number => seated.filter(u => isHouseStory(u)).length;
  // One seating attempt (the placement + house rules above,
  // unchanged): the largest silent gap the candidate fits
  // entirely inside, recomputed per seat because each member
  // splits the gap it took. Thread-carried mode reads the
  // same gaps with the departure edge open: a member may
  // anchor the episode's start. Returns whether it seated.
  const attemptSeat = (cand: LibraryUnit, asKeystone: boolean): boolean => {
    if (seated.length >= cap) return false;
    if (usedIds.has(cand.id) || usedPlaces.has(cand.placeKey)) return false;
    const gaps = memberGaps(items, driveSec, carried)
      .filter(
        g =>
          g.end - g.start >= cand.durationSec &&
          !portalSpan(g) &&
          leadingGapOk(cand, g),
      )
      .sort((a, b) => b.end - b.start - (a.end - a.start) || a.start - b.start);
    let gap: MemberGap | null = gaps[0] ?? null;
    if (isHouseStory(cand)) {
      if (houseMembersSeated() >= 1) return false;
      gap =
        gaps.find(g => {
          if (g.prev?.unit && isHouseStory(g.prev.unit)) return false;
          const nextUnit = g.next?.unit;
          return nextUnit !== undefined && isPortalTarget(cand, nextUnit);
        }) ?? null;
      if (!gap) return false;
    }
    if (!gap) return false;
    insertIntoGap(cand, gap, false, asKeystone);
    return true;
  };
  // The ordinary pass (road anchoring, Nov 20, 2026):
  // candidates at or above the cost floor, in cost-adjusted
  // order — so when the seats run out, the far members are
  // the ones that fall off (the negotiation resolving at the
  // margin, §1.2). Below-floor candidates wait for the
  // keystone pass.
  for (const cand of adjusted) {
    if (seated.length >= cap) break;
    if ((factorOf.get(cand.id) ?? 1) < MEMBER_COST_FLOOR) continue;
    attemptSeat(cand, false);
  }
  // The keystone pass (§1.5): ONE far member per episode may
  // still seat — the strongest below-floor candidate inside
  // the excursion caps, in candidacy's base order (strength
  // before price: the excursion is the story that EARNED its
  // range). It seats under the same placement and house
  // rules as any member, marked as the excursion. Beyond
  // the caps, or with the budget already spent (a prior pass
  // or the carried-climax designation), nothing far seats.
  if (!keystoneUsed && seated.length < cap) {
    for (const cand of candidates) {
      if ((factorOf.get(cand.id) ?? 1) >= MEMBER_COST_FLOOR) continue;
      if (usedIds.has(cand.id) || usedPlaces.has(cand.placeKey)) continue;
      if (!keystoneEligible(cand)) continue;
      if (attemptSeat(cand, true)) {
        keystoneUsed = true;
        break;
      }
    }
  }
  if (seated.length === 0) return plan;
  if (!carried && seated.length === alreadySeated.length) return plan;

  // The acts summary recounts from the final items, exactly
  // as the composer counted the composed plan (story items by
  // anchor act; the floor flags are the sweep's and carry).
  const actsSummary: ActsSummary = {
    opening: { ...plan.actsSummary.opening, stories: 0, landmark: 0, corridor: 0 },
    middle: { ...plan.actsSummary.middle, stories: 0, landmark: 0, corridor: 0 },
    climax: { ...plan.actsSummary.climax, stories: 0, landmark: 0, corridor: 0 },
  };
  const actLines = [actsSummary.opening, actsSummary.middle, actsSummary.climax];
  for (const it of items) {
    if (it.kind !== 'story' || !it.unit) continue;
    const line = actLines[actIndexForProgress(it.anchorProgress ?? 0)];
    line.stories += 1;
    if (it.unit.angle.startsWith('landmark')) line.landmark += 1;
    else if (isCorridorClassAngle(it.unit.angle)) line.corridor += 1;
  }
  const unitIds = items.filter(i => i.woven && i.unit).map(i => (i.unit as LibraryUnit).id);

  // Thread-carried framing: with members seated, the
  // preview is re-authored from the settled plan — the
  // composed preview's own stashed context (its continuity
  // nod survives verbatim) updated for the final shape:
  // the real story count, the closing story (the
  // designated member climax when there is one), a mid
  // hook off the final items, and the narration seam's
  // threadCarried flag, whose text says the road is quiet
  // and the drive follows the thread. A story-less
  // composed plan composed NO preview; the rebuild authors
  // the episode's first one. Normal mode never rebuilds:
  // the composed preview stands exactly as composed.
  let previewFacts = plan.previewFacts;
  let previewContext = plan.previewContext ?? null;
  if (carried && seated.length > 0) {
    const storyItems = items.filter(i => i.kind === 'story' && i.unit);
    const closingItem =
      (carriedClimax ? storyItems.find(i => i.id === carriedClimax.id) : undefined) ??
      storyItems[storyItems.length - 1];
    if (closingItem?.unit) {
      const midItem =
        storyItems.length > 2
          ? storyItems
              .slice(1)
              .filter(i => i !== closingItem)
              .sort(
                (a, b) =>
                  Math.abs((a.anchorProgress ?? 0) - 0.5) - Math.abs((b.anchorProgress ?? 0) - 0.5) ||
                  (a.anchorProgress ?? 0) - (b.anchorProgress ?? 0),
              )[0]
          : undefined;
      // Thread sell (F4) over the FINAL items: protected
      // members only — windowless members are protected by
      // construction; windowed members must clear the
      // items-level doom check on the settled plan.
      const rebuildDoom = new Set(planDoomedStoryIds(items, driveSec));
      const rebuildMembers = items.filter(
        i =>
          i.kind === 'story' &&
          i.unit &&
          thread.memberIds.includes(i.unit.id) &&
          (i.releaseProgress === undefined || !rebuildDoom.has(i.id)),
      );
      const rebuildSell =
        rebuildMembers.length > 0
          ? {
              count: rebuildMembers.length,
              firstSubject: (rebuildMembers[0].unit as LibraryUnit).placeName,
              lastSubject: (rebuildMembers[rebuildMembers.length - 1].unit as LibraryUnit).placeName,
            }
          : null;
      const ctx = buildPreviewContext({
        thread,
        destinationName: plan.destinationName,
        storyCount: storyItems.length,
        closing: closingItem.unit,
        climax: carriedClimax
          ? { subject: carriedClimax.placeName, mode: 'thread', sequenced: true }
          : plan.climaxUnitId
            ? {
                subject: plan.climaxSubject ?? '',
                mode: plan.climaxMode,
                sequenced: plan.climaxMode !== 'natural',
              }
            : null,
        mid: midItem?.unit ?? null,
        closingNamed: !(
          closingItem.releaseProgress !== undefined && rebuildDoom.has(closingItem.id)
        ),
        previouslyHeardSubject: previewContext?.previouslyHeardSubject ?? null,
        priorDrive: previewContext?.priorDrive ?? null,
        owedUnnamed: previewContext?.owedUnnamed ?? false,
        threadSell: rebuildSell,
        threadCarried: true,
        audience: plan.audience,
        riderAck: previewContext?.riderAck ?? null,
        kidsInCar: opts.kidsInCar === true,
        // Situating open + arc premise (stages A/C) survive
        // the rebuild from the composed preview's context;
        // a carried plan whose composer designated no arc
        // takes its premise from the final protected
        // members (first member, distinct from the close).
        originName: previewContext?.originName ?? null,
        corridorName: previewContext?.corridorName ?? null,
        driveMinutes: previewContext?.driveMinutes ?? null,
        familiarity: previewContext?.familiarity ?? null,
        repeatRider: previewContext?.repeatRider ?? false,
        premiseSubject:
          previewContext?.premiseSubject ??
          (rebuildMembers.length >= 2 &&
          rebuildMembers[0].unit?.placeName !== closingItem.unit.placeName
            ? (rebuildMembers[0].unit as LibraryUnit).placeName
            : null),
      });
      const text = ctx ? previewTextFor(ctx) : null;
      if (ctx && text !== null) {
        previewContext = { ...ctx, kidsInCar: undefined, familiarity: undefined };
        previewFacts = {
          threadPromised: true,
          previouslyDrive: ctx.priorDrive != null,
          previouslySubject: ctx.previouslyHeardSubject != null,
        };
        const previewItem: PlanItem = {
          kind: 'preview',
          id: 'preview',
          label: 'Episode preview',
          durationSec: spokenSec(text),
          text,
          ready: true,
        };
        const at = items.findIndex(i => i.kind === 'preview');
        if (at >= 0) items.splice(at, 1, previewItem);
        else items.unshift(previewItem);
      }
    }
  }

  return {
    ...plan,
    items,
    totalSec: items.reduce((s, it) => s + it.durationSec, 0),
    actsSummary,
    // The carry verdict this pass acted on (road anchoring
    // §1.3) rides the plan out — the top-up call and the
    // assessment read it instead of re-judging the cast.
    threadCarry: carryVerdict,
    wovenMembers: { count: seated.length, topics: [thread.topic], unitIds },
    ...(carriedClimax
      ? {
          climaxUnitId: carriedClimax.id,
          climaxSubject: carriedClimax.placeName,
          climaxMode: 'thread' as RoutePlan['climaxMode'],
        }
      : {}),
    // Authored arc (stage C): a designated carried climax
    // becomes the arc's payoff; premise/turn stand as the
    // composer designated them.
    ...(carriedClimax && plan.arcBeats
      ? { arcBeats: { ...plan.arcBeats, payoffUnitId: carriedClimax.id } }
      : {}),
    previewFacts,
    previewContext,
  };
}

/** Unfloored spoken-length estimate for short composed lines (bridges). */
function spokenSec(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(3, Math.round((words / 150) * 60));
}

/** One-line gist of a story: its first sentence, capped. Null when the unit carries no text. */
export function storyGist(unit: LibraryUnit): string | null {
  const text = unit.storyText?.trim();
  if (!text) return null;
  const m = text.match(/^[^.!?]+[.!?]/);
  const gist = (m ? m[0] : text).trim();
  if (!gist) return null;
  return gist.length > 160 ? `${gist.slice(0, 157).trimEnd()}…` : gist;
}

/**
 * Assemble a bridge's context from the plan's real facts —
 * the facts live here (composition); the TEXT they become is
 * authored in the narration layer (narration.bridgeTextFor)
 * from the BridgeContext this returns. A bridge is connective
 * tissue between its pair only: the episode framing lives in
 * the preview item (buildPreviewContext below), and the first
 * bridge of a plan is an ordinary mid bridge like any other.
 */
export function buildBridgeContext(args: {
  /** Every plan entry before the next story, in plan order (prev is the last of these). */
  earlier: LibraryUnit[];
  prev: LibraryUnit;
  next: LibraryUnit;
  thread: RouteThread | null;
  isClimaxBridge: boolean;
  /** True when the climax was sequenced last, so its incoming bridge is the payoff. */
  climaxLast?: boolean;
  /** True when the plan's preview item actually promised this climax. */
  promiseMade: boolean;
  /** True when the next story is the off-route portal climax (consolidation §4). */
  offRoute?: boolean;
  /**
   * True when the next story is a woven member (Nov 4, 2026):
   * an off-route through-line member seated in a silent gap.
   * The bridge into it must frame the hop honestly — the host
   * ranging along the thread — never as ground ahead.
   */
  nextWoven?: boolean;
  /**
   * True when the PREVIOUS story is a woven member (Nov 11,
   * 2026): the member-surgery bridge OUT, returning to the
   * road. The narration layer keeps that bridge an anchor —
   * proximity framing is honest again on the return.
   */
  prevWoven?: boolean;
  /**
   * Promise discipline (field fix F2c, Nov 12, 2026): true
   * when the next story is seated WITHOUT window protection
   * (serial doom at settle, or — for suppression commissions
   * authored live by the runner — a window too tight to
   * confirm at authoring time). The narration layer then
   * authors the lead-in WITHOUT naming or announcing the
   * next story: a Kate Sessions bridge must never speak the
   * name of a story that then drops.
   */
  nextUncommitted?: boolean;
  /**
   * The build's audience coloring (Nov 5, 2026): under
   * 'family', a GRAY-class previous story contributes no
   * quoted gist — the bridge names the subject only (the
   * gist rule: bridges may quote a story's own first line,
   * and a gray story's first line is exactly what Family
   * tissue must not speak verbatim). Absent/'standard' =
   * the standing context exactly.
   */
  audience?: RouteAudience;
  kidsInCar?: boolean;
  /**
   * Authored arc (stage C): this bridge leads into the
   * arc's turn or payoff and is obligated to call back
   * the premise subject (narration.bridgeTextFor owns
   * the guardrails). Callers designate from plan.arcBeats;
   * the runner passes it only when the premise actually
   * sounded earlier in the episode.
   */
  arcBeat?: 'turn' | 'payoff';
  premiseSubject?: string | null;
}): BridgeContext {
  const { earlier, prev, next, thread, isClimaxBridge, climaxLast, promiseMade, offRoute, nextWoven } = args;
  // The bridge into a SEQUENCED climax is the payoff, thread
  // or not: it owes the preview its closing beat. Every other
  // bridge is a mid bridge.
  const role: BridgeContext['role'] = isClimaxBridge && climaxLast ? 'payoff' : 'mid';
  const ctx: BridgeContext = {
    threadTopic: thread?.topic ?? null,
    // Thread re-anchor (Nov 5, 2026): the thread's speakable
    // name + anchor class ride every bridge so the tissue
    // can name an anchored thread by its place ("the road
    // to Naval Base San Diego"), not by a bare tag.
    threadLabel: thread ? (thread.label ?? thread.topic) : null,
    threadAnchorKind: thread?.anchorKind ?? null,
    prevSubject: prev.placeName,
    prevGist:
      args.audience === 'family' && familyClassOf(prev) === 'gray' ? null : storyGist(prev),
    nextSubject: next.placeName,
    role,
    // Bridge moves (Nov 11, 2026): the facts the move rotation
    // reads — the next story's gist (the tease's promise; the
    // same Family gray guard as prevGist) and angle (the
    // question's key), the pair's memorial/somber classes (the
    // audited sets), and the segment's own geometry (the
    // distance marker speaks nothing else).
    nextGist:
      args.audience === 'family' && familyClassOf(next) === 'gray' ? null : storyGist(next),
    nextAngle: next.angle ?? null,
    memorialPair: memorialClassFor(prev) || memorialClassFor(next),
    somberPair: colorSuppressedFor(prev) || colorSuppressedFor(next),
    segDistanceM: haversineM({ lat: prev.lat, lng: prev.lng }, { lat: next.lat, lng: next.lng }),
    ...(args.prevWoven ? { prevWoven: true } : {}),
    ...(args.nextUncommitted ? { nextUncommitted: true } : {}),
    ...(args.kidsInCar ? { kidsInCar: true } : {}),
    ...(args.arcBeat && args.premiseSubject
      ? { arcBeat: args.arcBeat, premiseSubject: args.premiseSubject }
      : {}),
  };
  if (role === 'payoff') {
    ctx.promiseMade = promiseMade;
    if (offRoute) ctx.offRouteSubject = next.placeName;
  }
  // An ordinary woven member is never the climax, so its
  // incoming bridge is always a mid bridge; the flag rides
  // the context so the narration layer frames the range
  // honestly. (The thread-carried designated climax is
  // seated WITHOUT this flag — its bridge in is the payoff,
  // with offRoute carrying the honest hop instead.)
  if (nextWoven && role === 'mid') ctx.wovenSubject = next.placeName;
  if (!thread) return ctx;
  if (role === 'mid') {
    // Callbacks reference ONLY items actually earlier in this
    // plan (the most recent first), and the connection must be
    // real: the thread topic, the thread's own cast (an
    // anchored thread's members connect by membership, not
    // only by tag), or a topic shared with what's next.
    const nextTopics = new Set(next.topics);
    const shares = (u: LibraryUnit) =>
      (thread.topic !== null && u.topics.includes(thread.topic)) ||
      thread.memberIds.includes(u.id) ||
      u.topics.some(t => nextTopics.has(t));
    const cb = [...earlier].reverse().find(u => u.id !== next.id && shares(u));
    if (cb) ctx.callbackSubject = cb.placeName;
  }
  return ctx;
}

/**
 * Assemble the spoken preview's context from the plan's real
 * facts (consolidation §2) — the preview may name subjects
 * from anywhere in THIS plan (naming what the drive holds is
 * its job), plus continuity data drawn only from the caller's
 * heard input and the matched prior-drive record. Returns
 * null when the plan has no closing story to frame (no
 * stories → no preview item).
 */
export function buildPreviewContext(args: {
  thread: RouteThread | null;
  destinationName: string;
  /** How many stories the plan carries. */
  storyCount: number;
  /** The plan's closing story unit (the sequenced climax when there is one). */
  closing: LibraryUnit | null;
  /** The plan's climax as the preview teases it (addendum 4 + consolidation §4), or null. */
  climax?: { subject: string; mode: 'destination' | 'late' | 'natural' | 'portal' | 'thread'; sequenced: boolean } | null;
  /** The plan's mid-drive hook subject (a real story entry between departure and closing). */
  mid: LibraryUnit | null;
  /**
   * Promise discipline (field fix F2a, Nov 12, 2026): false
   * when the closing unit passed here is NOT window-protected
   * (it is the plan's actual closer, seated in serial doom,
   * and no protected story could stand in its place) — the
   * narration layer then names the destination and the count
   * but never the closer. Absent/true = the closing subject
   * is protected and may be promised.
   */
  closingNamed?: boolean;
  /**
   * Promise discipline (F2a): true when the prior drive left
   * owed stories but NONE of them is seated with window
   * protection in this plan — the owed tease stays generic
   * (a debt acknowledged, no titles named).
   */
  owedUnnamed?: boolean;
  /**
   * Thread sell (field fix F4, Nov 12, 2026): the thread's
   * window-protected members in this plan — count and the
   * first/last subjects — from which the preview's cold-open
   * sell is drawn. Null when no member is protected (the
   * thread is still named; nothing is sold).
   */
  threadSell?: { count: number; firstSubject: string; lastSubject: string } | null;
  /** A previously-heard subject on this route's ground, drawn from the caller's heard input only. */
  previouslyHeardSubject?: string | null;
  /** The matched prior drive (addendum 2), or null when no record matched. */
  priorDrive?: { threadTopic: string | null; stillOwedSubjects: string[] } | null;
  /**
   * Thread-carried framing (Nov 4, 2026): the rebuild in
   * seatWovenMembers re-authors the preview of a plan the
   * staging assessed thread-carried — the context carries
   * the flag into the narration layer, whose preview text
   * frames the quiet road and the thread honestly.
   */
  threadCarried?: boolean;
  /**
   * The build's audience coloring (Nov 5, 2026): under
   * 'family', a GRAY-class mid story is named but never
   * quoted — the preview's mid hook is the one place a
   * shelf story's literal first sentence is spoken by
   * tissue, and the gist rule closes it for gray stories.
   */
  audience?: RouteAudience;
  /** Spoken rider acknowledgment (◆7): one line, preview only. */
  riderAck?: string | null;
  kidsInCar?: boolean;
  /**
   * Situating open (stage A): origin/corridor/duration
   * facts and the welcome register's inputs, assembled by
   * the composer from build facts. Absent = the welcome
   * line alone (new-rider register) ahead of the standing
   * beats.
   */
  originName?: string | null;
  corridorName?: string | null;
  driveMinutes?: number | null;
  familiarity?: 'visitor' | 'mixed' | 'local' | null;
  repeatRider?: boolean;
  /** Authored arc (stage C): the protected premise subject, when an arc stands. */
  premiseSubject?: string | null;
}): PreviewContext | null {
  const { thread, destinationName, storyCount, closing, climax, mid, previouslyHeardSubject, priorDrive } = args;
  if (!closing) return null;
  const ctx: PreviewContext = {
    threadTopic: thread?.topic ?? null,
    // Thread re-anchor (Nov 5, 2026): the thread's speakable
    // name + anchor class, so the preview can frame an
    // anchored thread by where the thread lives on this
    // drive, not by a bare tag.
    threadLabel: thread ? (thread.label ?? thread.topic) : null,
    threadAnchorKind: thread?.anchorKind ?? null,
    destinationName,
    storyCount,
    closingSubject: closing.placeName,
    climaxSubject: climax?.subject ?? null,
    climaxMode: climax?.mode ?? 'natural',
  };
  if (args.threadCarried) ctx.threadCarried = true;
  if (args.closingNamed === false) ctx.closingNamed = false;
  if (args.owedUnnamed) ctx.owedUnnamed = true;
  if (thread && args.threadSell) ctx.threadSell = args.threadSell;
  if (thread && mid && mid.placeName !== ctx.closingSubject) {
    ctx.midSubject = mid.placeName;
    const gist =
      args.kidsInCar || (args.audience === 'family' && familyClassOf(mid) === 'gray') ? null : storyGist(mid);
    if (gist && gist.length <= 110) ctx.midGist = gist;
  }
  if (previouslyHeardSubject) ctx.previouslyHeardSubject = previouslyHeardSubject;
  if (args.riderAck) ctx.riderAck = args.riderAck;
  if (args.kidsInCar) ctx.kidsInCar = true;
  if (args.originName) ctx.originName = args.originName;
  if (args.corridorName) ctx.corridorName = args.corridorName;
  if (args.driveMinutes != null) ctx.driveMinutes = args.driveMinutes;
  if (args.familiarity) ctx.familiarity = args.familiarity;
  if (args.repeatRider) ctx.repeatRider = true;
  if (args.premiseSubject) ctx.premiseSubject = args.premiseSubject;
  if (priorDrive && (priorDrive.threadTopic !== null || priorDrive.stillOwedSubjects.length > 0)) {
    ctx.priorDrive = priorDrive;
  }
  return ctx;
}


/**
 * Bridge render-failure fallback (field fix F5, Nov 12,
 * 2026 — superseding the Nov 3 skip-fallback): a bridge whose
 * plan-time render failed (ready === false) is NOT dropped —
 * it is replaced, in place, by the neutral seam (a short
 * template line naming neither neighbor), so playback crosses
 * a composed breath instead of a raw gap. The substitution
 * is marked seamFallback so the episode record can tell a
 * fallback seam from an authored bridge. The runner applies
 * the same discipline to mid-tour render failures, with a
 * planned-silence beat behind the seam if even it fails.
 */
export function applyBridgeFallback(plan: RoutePlan): RoutePlan {
  let changed = false;
  const items = plan.items.map(it => {
    if (it.kind === 'bridge' && !it.ready) {
      changed = true;
      const text = neutralSeamTextFor(it.id);
      return { ...it, text, durationSec: spokenSec(text), ready: true, seamFallback: 'seam' as const };
    }
    return it;
  });
  if (!changed) return plan;
  return { ...plan, items, totalSec: items.reduce((s, it) => s + it.durationSec, 0) };
}

/**
 * The composition budget (Erik, Nov 3, 2026: ride duration
 * replaces Arrive-by). The Routes API's estimated drive time is
 * the SOLE budget source — the intake no longer solicits an
 * arrival time, and a typed "by <time>" clause, though the parser
 * still reads it, never reaches the budget. Falls back to a
 * 30-minute tile when no estimate exists.
 */
export function budgetSecFor(driveSec: number | null): number {
  return driveSec !== null ? Math.max(60, driveSec) : 1800;
}

// ------------------------------------------------------------ GPS guards + closeout

/** Corridor tolerance for the dumb guards: 200 m off the path. */
export const CORRIDOR_TOLERANCE_M = 200;
/** Arrival radius around the destination pin. */
export const ARRIVAL_RADIUS_M = 250;

export function isOffCorridor(pos: GeoPoint, path: GeoPoint[]): boolean {
  return distanceToPathM(pos, path) > CORRIDOR_TOLERANCE_M;
}

export function hasArrived(pos: GeoPoint, destination: GeoPoint, path: GeoPoint[]): boolean {
  if (haversineM(pos, destination) <= ARRIVAL_RADIUS_M) return true;
  return progressAlongPath(pos, path) >= 0.99;
}

export type CloseoutKind = 'arrival-owed' | 'arrival-signoff' | 'overrun' | null;

export interface Closeout {
  kind: Exclude<CloseoutKind, null>;
  /** Spoken line for the closeout (sign-off or handoff). */
  line: string;
  /** The specific next-ride tease, when one exists (shelf-aware: a unit, not a summary). */
  teaseUnitId: string | null;
  teaseLabel: string | null;
  /** Overrun only: the freeform engine resumes the tail. */
  freeformTail: boolean;
}

/**
 * Arrival closeout (v16.1): the owed item triggers on ARRIVAL,
 * not on plan end.
 *  - arrived + plan items remain → 'arrival-owed': sign-off now,
 *    the first unplayed plan item becomes the owed tease;
 *  - arrived + plan exhausted → 'arrival-signoff': sign-off plus
 *    a specific unheard, unplanned shelf unit as the tease;
 *  - plan exhausted + not arrived → 'overrun': handoff line and
 *    the freeform tail resumes — never dead air, never silence;
 *  - otherwise → null (the plan keeps playing).
 * The tease is carried as a line/state ('Miles owes you'), NOT a
 * summary screen — App renders it as one landing line post-tour.
 */
export function decideCloseout(args: {
  arrived: boolean;
  planExhausted: boolean;
  unplayedPlanUnits: LibraryUnit[];
  unheardShelfUnits: LibraryUnit[];
}): Closeout | null {
  const { arrived, planExhausted, unplayedPlanUnits, unheardShelfUnits } = args;
  if (arrived && !planExhausted) {
    const tease = unplayedPlanUnits[0] ?? null;
    return {
      kind: 'arrival-owed',
      line: "And here we are — that's our stop. I'll hold the rest for next time.",
      teaseUnitId: tease ? tease.id : null,
      teaseLabel: tease ? tease.placeName : null,
      freeformTail: false,
    };
  }
  if (arrived && planExhausted) {
    const tease = unheardShelfUnits[0] ?? null;
    return {
      kind: 'arrival-signoff',
      line: "And here we are — that's our stop. Thanks for riding with me.",
      teaseUnitId: tease ? tease.id : null,
      teaseLabel: tease ? tease.placeName : null,
      freeformTail: false,
    };
  }
  if (!arrived && planExhausted) {
    return {
      kind: 'overrun',
      line: "We're past what I planned for this drive, so I'll keep the stories coming freeform until we get there.",
      teaseUnitId: null,
      teaseLabel: null,
      freeformTail: true,
    };
  }
  return null;
}

/**
 * The wrap-up's facts (addendum 3), assembled from the plan
 * alone: destination + thread + the climax the plan was
 * composed around (addendum 4 + consolidation §4).
 * Deliberately nothing else — no played set exists at
 * preparation time, and none may leak in later: the wrap-up
 * speaks the episode's arc, never a recap. The text itself
 * is authored in the narration layer (narration.wrapUpTextFor)
 * from this context.
 */
export function buildWrapUpContext(plan: RoutePlan, opts?: { kidsInCar?: boolean }): WrapUpContext {
  return {
    destinationName: plan.destinationName,
    threadTopic: plan.thread?.topic ?? null,
    // Thread re-anchor (Nov 5, 2026): the wrap-up names where
    // an anchored thread tied off — its place, by its label.
    threadLabel: plan.thread ? (plan.thread.label ?? plan.thread.topic) : null,
    threadAnchorKind: plan.thread?.anchorKind ?? null,
    climaxMode: plan.climaxMode ?? 'natural',
    climaxSubject: plan.climaxSubject ?? null,
    // Authored arc (stage C): the premise subject closes
    // the arc the preview opened — a plan fact designated
    // protected at compose, never a played-set claim.
    premiseSubject: plan.arcBeats?.premiseSubject ?? null,
    ...(opts?.kidsInCar ? { kidsInCar: true } : {}),
  };
}

/** 'Miles owes you' post-tour line for a teased unit (a line/state, not a screen). */
export function owedLine(teaseLabel: string | null): string | null {
  if (!teaseLabel) return null;
  return `Miles owes you: ${teaseLabel} — next ride.`;
}

// ------------------------------------------------------------ live route APIs (one route build only)

export interface GeocodedDestination {
  name: string;
  address: string | null;
  location: GeoPoint;
}

/**
 * Why a live maps call produced nothing (Nov 3, 2026 — the
 * failure-class split Erik's first stationary test forced):
 * 'permission' = every configured key was blocked for this API
 * (403 / PERMISSION_DENIED — a key-restriction problem, NOT a bad
 * query); 'no_results' = a key answered fine and the API simply
 * has nothing for the query; 'http' / 'network' = transport-level
 * failure; 'no_keys' = no Google key is configured at all. The App
 * speaks these differently — a permission failure must never
 * masquerade as "couldn't find that place" again — and files the
 * class to telemetry so the next one is visible in analytics.
 */
export type MapsFailure = 'permission' | 'no_results' | 'http' | 'network' | 'no_keys';

export interface GeocodeOutcome {
  destination: GeocodedDestination | null;
  /** Null on success; otherwise the failure class above. */
  failure: MapsFailure | null;
}

export interface RouteOutcome {
  route: ComputedRoute | null;
  /** Null on success; otherwise the failure class above. */
  failure: MapsFailure | null;
  /**
   * Route choice (Nov 5, 2026): every route the Routes call
   * returned, parsed, in response order — options[0] is the
   * default route (`route` itself, meta attached) and the
   * rest are the alternatives the build could have composed
   * on. Empty whenever route is null. A single-route response
   * yields exactly one option: the fallback is today.
   */
  options: ComputedRouteOption[];
}

/**
 * The configured Google keys, deduped, blanks dropped. The bundle
 * carries several keys whose API-restriction lists DIFFER (Nov 3,
 * 2026, probe-verified): the key named Places is 403-blocked for
 * Places (New) searchText while the second key allows it, and
 * Routes sits on the first key's list. So no single key can be
 * "the" maps key — every live call tries each configured key in
 * order until one answers, and a 403 moves to the next key rather
 * than failing the call. Key selection is per call: Places and
 * Routes may legitimately succeed on different keys in one build.
 * Exported for the route gap-fill discovery (routeGapFill.ts),
 * which walks the same list for its Places calls — never a
 * single-key call anywhere in route mode.
 */
export function configuredKeys(apiKeys: string[]): string[] {
  return [...new Set(apiKeys.map(k => (typeof k === 'string' ? k.trim() : '')).filter(k => k.length > 0))];
}

/** Classify a non-ok response: 403 / PERMISSION_DENIED is a key-restriction block. */
function classifyHttpFailure(status: number | undefined, errorStatus: string | undefined): MapsFailure {
  if (status === 403 || errorStatus === 'PERMISSION_DENIED') return 'permission';
  return 'http';
}

/** Merge a new attempt's failure into the running one: 'permission' is sticky (it is the actionable class). */
function mergeFailure(current: MapsFailure, next: MapsFailure): MapsFailure {
  if (current === 'permission' || next === 'permission') return 'permission';
  return next;
}

/** Knobs for the maps calls' retry pass (tests inject a no-op sleep). */
export interface MapsCallOptions {
  /** Backoff between the two key-walk passes. */
  retryDelayMs?: number;
  /** Injectable sleep; defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
}

/** Backoff before a maps call's second key-walk pass. */
export const MAPS_RETRY_DELAY_MS = 1200;

const mapsSleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/**
 * ONE pass of the Places (New) text search across all
 * configured keys (see configuredKeys). Returns the top candidate
 * from the first key that answers; a key that answers with zero
 * places is definitive ('no_results') — later keys are not tried
 * for a query the service itself rejected as empty.
 * geocodeDestination decides whether a non-definitive outcome
 * earns a second pass.
 */
async function geocodePass(
  query: string,
  keys: string[],
  fetchFn: typeof fetch,
): Promise<GeocodeOutcome> {
  let failure: MapsFailure = 'network';
  for (const apiKey of keys) {
    let res: Response;
    try {
      res = await fetchFn('https://places.googleapis.com/v1/places:searchText', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'places.displayName,places.location,places.formattedAddress',
        },
        body: JSON.stringify({ textQuery: query, maxResultCount: 1 }),
      });
    } catch {
      failure = mergeFailure(failure, 'network');
      continue;
    }
    if (!res.ok) {
      let errorStatus: string | undefined;
      try {
        const body = (await res.json()) as { error?: { status?: string } };
        errorStatus = body?.error?.status;
      } catch {
        /* classification falls back to the HTTP status alone */
      }
      failure = mergeFailure(failure, classifyHttpFailure(res.status, errorStatus));
      continue;
    }
    let parsed: {
      places?: { displayName?: { text?: string }; location?: { latitude?: number; longitude?: number }; formattedAddress?: string }[];
    };
    try {
      parsed = (await res.json()) as typeof parsed;
    } catch {
      failure = mergeFailure(failure, 'http');
      continue;
    }
    const p = parsed.places?.[0];
    if (!p?.displayName?.text || p.location?.latitude === undefined || p.location?.longitude === undefined) {
      return { destination: null, failure: 'no_results' };
    }
    return {
      destination: {
        name: p.displayName.text,
        address: p.formattedAddress ?? null,
        location: { lat: p.location.latitude, lng: p.location.longitude },
      },
      failure: null,
    };
  }
  return { destination: null, failure };
}

/**
 * Places (New) text search for the destination, across ALL
 * configured keys — with ONE retry pass (Nov 4, 2026, Erik's
 * first stationary test of the published stack). Tap 1's build
 * died here ~5 s in, classed 'permission', and tap 2 — the
 * identical call, 9 s later — succeeded. The single-pass walk
 * could not tell the two apart: the Places-named key is
 * deterministically 403-blocked for SearchText (probe-verified),
 * so every build rides on a later key answering; the failure
 * merge makes 'permission' sticky, so ONE transient transport
 * failure on the working key (cold connections, seconds after
 * launch) merged with that standing 403 into a fatal
 * 'permission'. A non-definitive outcome — no key answered —
 * therefore earns exactly one more full walk after a short
 * backoff before the build is allowed to die. Definitive
 * outcomes (a key answered: success, or 'no_results') never
 * retry, and 'no_keys' never walks at all.
 */
export async function geocodeDestination(
  query: string,
  apiKeys: string[],
  fetchFn: typeof fetch = fetch,
  opts: MapsCallOptions = {},
): Promise<GeocodeOutcome> {
  const keys = configuredKeys(apiKeys);
  if (keys.length === 0) return { destination: null, failure: 'no_keys' };
  const first = await geocodePass(query, keys, fetchFn);
  if (first.destination || first.failure === 'no_results') return first;
  await (opts.sleep ?? mapsSleep)(opts.retryDelayMs ?? MAPS_RETRY_DELAY_MS);
  const second = await geocodePass(query, keys, fetchFn);
  if (second.destination || second.failure === 'no_results') return second;
  return { destination: null, failure: mergeFailure(first.failure ?? 'network', second.failure ?? 'network') };
}

export type DestinationSource = 'selection' | 'places';

export interface DestinationResolution {
  destination: GeocodedDestination | null;
  /** Null on success; otherwise the failure class above. */
  failure: MapsFailure | null;
  source: DestinationSource;
}

/**
 * The build's ONE destination resolution (Nov 4, 2026). A
 * destination that arrived WITH coordinates (a Places
 * selection) needs no geocode at all — it resolves locally,
 * zero network calls, immune to key restrictions by
 * construction. Free text goes through geocodeDestination
 * (rotation + retry pass). The shipped intake is text-only
 * today, so the App passes no selection; the selection branch
 * is the guarantee a future picker plugs into, harness-pinned
 * so it cannot rot.
 */
export async function resolveDestination(
  query: string,
  apiKeys: string[],
  selected: GeocodedDestination | null,
  fetchFn: typeof fetch = fetch,
  opts: MapsCallOptions = {},
): Promise<DestinationResolution> {
  if (selected) return { destination: selected, failure: null, source: 'selection' };
  const outcome = await geocodeDestination(query, apiKeys, fetchFn, opts);
  return { ...outcome, source: 'places' };
}

export interface ComputedRoute {
  path: GeoPoint[];
  distanceMeters: number;
  durationSec: number;
}

/**
 * One route the Routes call returned, meta attached (route
 * choice, Nov 5, 2026): the ComputedRoute plus the API's own
 * road summary and its DEFAULT_ROUTE / DEFAULT_ROUTE_ALTERNATE
 * labels, when it returned them. The description is a LABEL
 * source only — the picker never depends on it (ordinal
 * fallback labels exist), because its real-world tidiness for
 * ordinary routes is unproven until the first live builds.
 */
export interface ComputedRouteOption extends ComputedRoute {
  description: string | null;
  routeLabels: string[];
}

/** One road the Routes call returned, as the route-choice record files it. */
export interface RouteChoiceOffered {
  description: string | null;
  durationSec: number;
  distanceMeters: number;
  routeLabels: string[];
}

/**
 * The route-choice record (Nov 5, 2026): every road this build
 * could have composed on, whether the picker showed, and the
 * road it composed on (an index into offered; 0 = the default
 * route). Set by the App at the pick — like fetchStats, the
 * pure composer never sees the Routes response. The runner
 * files it in the route_plan_started decisions record and
 * episode capture copies it onto the plan payload.
 */
export interface RouteChoiceRecord {
  offered: RouteChoiceOffered[];
  pickerShown: boolean;
  pickedIndex: number;
}

/** One route entry of a computeRoutes response, as the API shapes it. */
interface RawRouteEntry {
  distanceMeters?: number;
  duration?: string;
  description?: string;
  routeLabels?: string[];
  polyline?: { encodedPolyline?: string };
}

/**
 * Parse one returned route into a ComputedRouteOption. The
 * DEFAULT route parses with the standing leniency (a missing
 * duration reads as 0, exactly as the single-route contract
 * always read it); an ALTERNATIVE must carry a polyline AND a
 * usable duration to exist at all — one that fails to parse
 * is dropped silently and can never fail the build (route
 * choice, Nov 5, 2026).
 */
function parseRouteOption(r: RawRouteEntry, requireDuration: boolean): ComputedRouteOption | null {
  const encoded = r.polyline?.encodedPolyline;
  if (!encoded) return null;
  const dur = r.duration ? parseInt(r.duration.replace('s', ''), 10) : NaN;
  if (requireDuration && !Number.isFinite(dur)) return null;
  const path = decodePolyline(encoded);
  if (path.length === 0) return null;
  return {
    path,
    distanceMeters: r.distanceMeters ?? 0,
    durationSec: Number.isFinite(dur) ? dur : 0,
    description:
      typeof r.description === 'string' && r.description.trim().length > 0 ? r.description.trim() : null,
    routeLabels: Array.isArray(r.routeLabels) ? r.routeLabels.filter(l => typeof l === 'string') : [],
  };
}

/**
 * ONE pass of Routes API computeRoutes with traffic
 * (TRAFFIC_AWARE), DRIVE mode, across ALL configured keys (see
 * configuredKeys — Routes was added to one key's restriction
 * list Nov 2, 2026, Places (New) evidently sits on another's; a
 * 403 tries the next key). A key that answers with no route is
 * definitive ('no_results'). computeRoute decides whether a
 * non-definitive outcome earns a second pass.
 *
 * Route choice (Nov 5, 2026): the pass asks for alternatives
 * in the SAME request (the app never sends intermediate
 * waypoints — the one case where alternatives are
 * unavailable) and parses every returned route. routes[0]
 * remains THE route — the single-route contract is untouched;
 * the rest ride along on the outcome as alternatives. A
 * one-route response is byte-for-byte the old behavior.
 */
async function computeRoutePass(
  origin: GeoPoint,
  destination: GeoPoint,
  keys: string[],
  fetchFn: typeof fetch,
): Promise<RouteOutcome> {
  let failure: MapsFailure = 'network';
  for (const apiKey of keys) {
    let res: Response;
    try {
      res = await fetchFn('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask':
            'routes.distanceMeters,routes.duration,routes.polyline.encodedPolyline,routes.description,routes.routeLabels',
        },
        body: JSON.stringify({
          origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
          destination: { location: { latLng: { latitude: destination.lat, longitude: destination.lng } } },
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_AWARE',
          computeAlternativeRoutes: true,
        }),
      });
    } catch {
      failure = mergeFailure(failure, 'network');
      continue;
    }
    if (!res.ok) {
      let errorStatus: string | undefined;
      try {
        const body = (await res.json()) as { error?: { status?: string } };
        errorStatus = body?.error?.status;
      } catch {
        /* classification falls back to the HTTP status alone */
      }
      failure = mergeFailure(failure, classifyHttpFailure(res.status, errorStatus));
      continue;
    }
    let parsed: { routes?: RawRouteEntry[] };
    try {
      parsed = (await res.json()) as typeof parsed;
    } catch {
      failure = mergeFailure(failure, 'http');
      continue;
    }
    const raw = parsed.routes ?? [];
    // The head of the response decides, as it always has: a
    // response whose first route carries no polyline is a
    // definitive no_results, whatever rides behind it.
    if (!raw[0]?.polyline?.encodedPolyline) return { route: null, failure: 'no_results', options: [] };
    const options: ComputedRouteOption[] = [];
    const head = parseRouteOption(raw[0], false);
    if (head) options.push(head);
    for (const r of raw.slice(1)) {
      const opt = parseRouteOption(r, true);
      if (opt) options.push(opt);
    }
    if (options.length === 0) return { route: null, failure: 'no_results', options: [] };
    return { route: options[0], failure: null, options };
  }
  return { route: null, failure, options: [] };
}

/**
 * Routes API computeRoutes, across ALL configured keys — with
 * the same one-retry-pass discipline as geocodeDestination
 * (Nov 4, 2026): a non-definitive failure (no key answered)
 * earns one more full walk after a short backoff, because the
 * merged failure class cannot distinguish a truly blocked key
 * set from a transient failure on the one key that carries
 * Routes. Definitive outcomes never retry.
 */
export async function computeRoute(
  origin: GeoPoint,
  destination: GeoPoint,
  apiKeys: string[],
  fetchFn: typeof fetch = fetch,
  opts: MapsCallOptions = {},
): Promise<RouteOutcome> {
  const keys = configuredKeys(apiKeys);
  if (keys.length === 0) return { route: null, failure: 'no_keys', options: [] };
  const first = await computeRoutePass(origin, destination, keys, fetchFn);
  if (first.route || first.failure === 'no_results') return first;
  await (opts.sleep ?? mapsSleep)(opts.retryDelayMs ?? MAPS_RETRY_DELAY_MS);
  const second = await computeRoutePass(origin, destination, keys, fetchFn);
  if (second.route || second.failure === 'no_results') return second;
  return {
    route: null,
    failure: mergeFailure(first.failure ?? 'network', second.failure ?? 'network'),
    options: [],
  };
}

// ------------------------------------------------------------ route choice (Nov 5, 2026)

/**
 * The fork gate (route choice, Nov 5, 2026): the picker
 * appears only when an alternative is BOTH a plausible choice
 * (competitiveness) AND a genuinely different road
 * (divergence). Both tests are pure local geometry on the
 * decoded polylines — no calls, no cost beyond arithmetic.
 */

/** Competitiveness floor: an alternative within +5 min of the fastest is a choice, however short the drive. */
export const ROUTE_FORK_MAX_EXTRA_SEC = 300;
/** Competitiveness ratio: …or within +20% of the fastest, whichever window is wider (the coast road on a long drive). */
export const ROUTE_FORK_MAX_EXTRA_RATIO = 0.2;
/** Divergence: two routes are different roads when their shared length is BELOW this fraction. */
export const ROUTE_FORK_MAX_SHARED = 0.75;
/** A resampled point counts as on the other road within this distance — half the playback off-corridor tolerance, so frontage-road parallels count as the same road. */
export const ROUTE_FORK_SHARED_TOLERANCE_M = 100;
/** Resampling step for the shared-length computation. */
export const ROUTE_FORK_SAMPLE_STEP_M = 100;
/** The picker shows at most this many roads — fastest + the two best qualifying alternatives (the v16.1 no-scroll rule is hard). */
export const ROUTE_CHOICE_MAX_OPTIONS = 3;

/** The point at arc length s along a path (linear interpolation within its segment; fine at 100 m scale). */
function pointAtArcM(path: GeoPoint[], segLens: number[], s: number): GeoPoint {
  let acc = 0;
  for (let i = 0; i < segLens.length; i++) {
    if (s <= acc + segLens[i] || i === segLens.length - 1) {
      const t = segLens[i] === 0 ? 0 : Math.min(1, Math.max(0, (s - acc) / segLens[i]));
      const a = path[i];
      const b = path[i + 1];
      return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
    }
    acc += segLens[i];
  }
  return path[path.length - 1];
}

/** Fraction of path A's length lying within tolM of path B (one direction). */
function sharedFractionOneWay(a: GeoPoint[], b: GeoPoint[], tolM: number, stepM: number): number {
  if (a.length < 2 || b.length < 2) return 0;
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < a.length - 1; i++) {
    const l = haversineM(a[i], a[i + 1]);
    segLens.push(l);
    total += l;
  }
  if (total === 0) return 0;
  let shared = 0;
  // One sample per step, taken at the step's midpoint and
  // weighted by the step's own length (the final step may be
  // short) — the sample stands for the ground around it.
  for (let s = 0; s < total; s += stepM) {
    const w = Math.min(stepM, total - s);
    if (distanceToPathM(pointAtArcM(a, segLens, s + w / 2), b) <= tolM) shared += w;
  }
  return shared / total;
}

/**
 * How much of two routes is the SAME road: the one-way shared
 * fractions in both directions, averaged — symmetric by
 * construction, so neither route is privileged as "the" road.
 * 1 = the same drive; 0 = no shared ground at all.
 */
export function sharedLengthFraction(a: GeoPoint[], b: GeoPoint[]): number {
  const ab = sharedFractionOneWay(a, b, ROUTE_FORK_SHARED_TOLERANCE_M, ROUTE_FORK_SAMPLE_STEP_M);
  const ba = sharedFractionOneWay(b, a, ROUTE_FORK_SHARED_TOLERANCE_M, ROUTE_FORK_SAMPLE_STEP_M);
  return (ab + ba) / 2;
}

/**
 * The alternatives that make a genuine fork with the default
 * route, best (fastest) first, capped so the whole choice
 * fits the picker (default + at most ROUTE_CHOICE_MAX_OPTIONS
 * − 1). An empty list = no fork = no picker = today's build.
 * The same-road case (identical descriptions, near-total
 * overlap) never survives the divergence test — a shared
 * fraction ≥ 0.95 is a fortiori ≥ 0.75 — so it needs no rule
 * of its own.
 */
export function qualifyingForkAlternatives(
  route: ComputedRoute,
  alternatives: readonly ComputedRouteOption[],
): ComputedRouteOption[] {
  if (alternatives.length === 0) return [];
  const fastest = Math.min(route.durationSec, ...alternatives.map(a => a.durationSec));
  const windowSec = Math.max(ROUTE_FORK_MAX_EXTRA_SEC, ROUTE_FORK_MAX_EXTRA_RATIO * fastest);
  const qualifying = alternatives.filter(
    a =>
      a.durationSec - fastest <= windowSec &&
      sharedLengthFraction(a.path, route.path) < ROUTE_FORK_MAX_SHARED,
  );
  qualifying.sort((x, y) => x.durationSec - y.durationSec);
  return qualifying.slice(0, ROUTE_CHOICE_MAX_OPTIONS - 1);
}

/** '24 min' / '1 hr' / '1 hr 5 min' — the picker's compact duration. */
function pickerDurationLabel(durationSec: number): string {
  const mins = Math.max(1, Math.round(durationSec / 60));
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m === 0 ? `${h} hr` : `${h} hr ${m} min`;
}

/**
 * One picker row's label: 'via I-5 · 24 min · 16 mi'. The road
 * name is the API's description when present and sane (short,
 * single-line); otherwise the ordinal fallback — 'Fastest
 * route' for the first row, 'Route N' after it. The label
 * never renders an empty or raw-API string.
 */
export function routeOptionLabel(option: ComputedRouteOption, displayIndex: number): string {
  const desc = option.description;
  const road =
    desc && desc.length <= 48 && !/[\r\n]/.test(desc)
      ? `via ${desc}`
      : displayIndex === 0
        ? 'Fastest route'
        : `Route ${displayIndex + 1}`;
  const miles = Math.max(1, Math.round(option.distanceMeters / 1609.344));
  return `${road} · ${pickerDurationLabel(option.durationSec)} · ${miles} mi`;
}

/**
 * The ride estimate in plain words (Erik, Nov 3, 2026 — the
 * Routes drive-time estimate replaces the Arrive-by input):
 * shown in the building state once the route has computed.
 */
export function rideEstimateLine(durationSec: number): string {
  const mins = Math.max(1, Math.round(durationSec / 60));
  if (mins < 60) return `About ${mins} minute${mins === 1 ? '' : 's'} of driving — Miles will fill the ride.`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const span = m === 0 ? `${h} hour${h === 1 ? '' : 's'}` : `${h} hour${h === 1 ? '' : 's'} ${m} minute${m === 1 ? '' : 's'}`;
  return `About ${span} of driving — Miles will fill the ride.`;
}

/**
 * Gemini parse of the intake text (one call per route build).
 * Prompt asks for strict JSON only; ANY failure (no key, bad
 * status, unparseable JSON) falls back to parseRouteInputLocal —
 * a parse failure must never block a route build, and the local
 * parse is the harness reference, so the two can never diverge
 * into different destinations.
 */
export async function parseRouteInput(
  raw: string,
  nowMs: number,
  geminiApiKey: string | undefined,
  fetchFn: typeof fetch = fetch,
): Promise<ParsedRouteInput> {
  const fallback = parseRouteInputLocal(raw, nowMs);
  if (!geminiApiKey) return fallback;
  try {
    const res = await fetchFn(
      // LEO_QA_MODEL_ID (gemini-3.6-flash): gemini-2.5-flash retired
      // for new users — 404 on the rotated key (Dec 26, 2026).
      `https://generativelanguage.googleapis.com/v1beta/models/${LEO_QA_MODEL_ID}:generateContent?key=${encodeURIComponent(geminiApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text: `Parse this route request into JSON only, no other text: {"destination": string, "arrivalTime": string|null, "tone": string|null, "topics": string[]}. "destination" is the place name with any "arrive by / by <time>", tone words, and topic words removed. "arrivalTime" is an ISO time today if a "by <time>" clause exists, else null. "tone" is one of warm, reflective, light, grand, somber, reverent, spooky, or null. "topics" uses these values when mentioned: Food & Drink, Navy Century, Coast, Surf, Music, Film, folklore, Faith, Mission Chain, Sport, Flight, Rail, Desert, Fire & Fault, Border / CaliBaja, Highway, Water, San Diego River, Boom & Bust, Deep Time, The Cure, Expositions & the Canal. Request: ${raw}`,
                },
              ],
            },
          ],
          generationConfig: { temperature: 0 },
        }),
      },
    );
    if (!res.ok) return fallback;
    const parsed = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = parsed.candidates?.[0]?.content?.parts?.map(p => p.text ?? '').join('') ?? '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return fallback;
    const obj = JSON.parse(jsonMatch[0]) as {
      destination?: unknown;
      arrivalTime?: unknown;
      tone?: unknown;
      topics?: unknown;
    };
    if (typeof obj.destination !== 'string' || obj.destination.trim().length === 0) return fallback;
    let arrivalTimeMs: number | null = fallback.arrivalTimeMs;
    if (typeof obj.arrivalTime === 'string') {
      const t = Date.parse(obj.arrivalTime);
      if (Number.isFinite(t) && t > nowMs) arrivalTimeMs = t;
    }
    const tone =
      typeof obj.tone === 'string' && (ROUTE_TONES as readonly string[]).includes(obj.tone) ? obj.tone : fallback.tone;
    const topics = Array.isArray(obj.topics)
      ? (obj.topics.filter(t => typeof t === 'string') as string[])
      : fallback.topics;
    return { destinationText: obj.destination.trim(), arrivalTimeMs, tone, topics, audience: fallback.audience };
  } catch {
    return fallback;
  }
}
