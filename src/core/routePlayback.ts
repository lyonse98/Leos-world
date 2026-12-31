// Route-plan playback (v16.1, static) — a thin runner over the
// EXISTING Player, not a second engine. The freeform Tour is never
// constructed for a route tour, so no freeform serve doctrine can
// leak into a plan, and no plan state can leak into freeform.
//
// Dumb guards only (no adaptive re-planning):
//   - GPS-cued: items play in plan order, nothing is reordered;
//   - off-corridor (>200 m from the path) pauses; back on corridor
//     resumes — unless the USER paused, which the guard never
//     overrides;
//   - arrival triggers the closeout (see routeMode.decideCloseout);
//   - plan exhaustion before arrival → handoff line + freeform
//     tail (the App starts a freeform Tour); never dead air.
// Bridges are rendered at plan time in start(): a bridge whose
// synthesis fails falls back to the neutral seam in its own slot
// (field fix F5, Nov 12, 2026) — a planned-silence beat behind
// it if even the seam fails — never a raw gap and never a drop,
// exactly as routeMode.applyBridgeFallback prescribes at plan
// time and applyBridgeSeamFallback applies mid-tour.
//
// Render-ahead pipeline (Nov 4, 2026 — Erik's latency ruling,
// amending the Nov 3 settled-before-start doctrine): only the
// OPENING settles before Start — the spoken preview, the first
// bridge, and the departure story. Everything else renders
// through a bounded-concurrency queue (RENDER_CONCURRENCY) in
// plan order, starting the moment the plan is fixed — it works
// while the manifest card sits untapped and keeps working
// during playback, ahead of the listener. Only SYNTHESIS is
// pipelined: every text (bridge, preview, wrap-up, gap story)
// already exists at plan-fix, authored at compose time; what
// moves is when each piece is voiced. Playback never stalls
// for a late piece: a bridge/reaction whose moment arrives
// before its render is skipped (route_render_late telemetry +
// capture accounting) and the story sounds without it — tissue
// is connective, never load-bearing. A mid-tour render failure
// degrades the same way, per piece; the build-failure state is
// pre-start only and this pipeline never produces it.
//
// Drop coherence (Nov 4, 2026 — adaptive slice, phase 1): a
// dropped story used to leave two tears in the episode — its
// incoming bridge could already be promised (even sounding)
// before the gate judged the story stale, a lead-in to a
// story that never comes; and the next story arrived
// bridgeless, its own bridge skipped for naming the dropped
// one. Phase 1 repairs both, conservatively:
//   - DOOMED LEAD-IN SUPPRESSION: before a bridge into a
//     windowed story is fed, the story's viability is judged
//     from the recent progress rate — if it cannot start
//     before its window closes (current item's remaining
//     time + the bridge's own duration + the breath), the
//     bridge is not fed and the story drops stale at that
//     moment, owed exactly as a gate drop. No usable rate
//     sample (stationary, unmeasured, paused) = no
//     suppression, ever: the gate remains the backstop.
//   - RE-BRIDGE COMMISSION: a stale drop (either path) with
//     a next viable story commissions ONE replacement
//     bridge, authored at drive time through the narration
//     seam from the last story that actually SOUNDED into
//     that next story — true facts only, the dropped story
//     never named. It rides the render queue as a dynamic
//     tissue entry at the next story's incoming-bridge
//     position: rendered in time, it sounds; still rendering
//     when its moment arrives, it is skipped late and
//     discarded — the story never waits, and sounds
//     bridgeless exactly as before this mechanism existed.
//     Bounded per tour (REBRIDGE_MAX_PER_TOUR). A dropped
//     climax earns no fabricated payoff: any re-bridge past
//     it is a plain mid bridge, and a climax dropped last
//     commissions nothing — the owed closeout is the honest
//     repair.
//
// Composer v2 (Nov 3, 2026): POSITION-ANCHORED RELEASE. The
// runner no longer pours the whole plan into the Player at
// start. It renders every item at plan time, then FEEDS the
// Player one item ahead at most: bridges, reactions and fillers
// (the wait-cover) release freely, but a geographic story is
// fed only once the driver's progress reaches its release
// window (the composer stamped release/expire progress on the
// item). A story whose window expires while it waits is dropped
// stale — silently, unplayed, and still counted among the
// unplayed for the arrival tease. Portal stories carry no
// window: plan order puts them directly after their parent, so
// they release as soon as the parent settles. Items still play
// strictly in plan order — anchored release is a feed gate, not
// re-planning.
//
// Phase 2 (Nov 3, 2026): Q&A for Passenger/Walking route tours.
// The runner accepts an answer generator ONLY when the App's
// declared-mode gate is open (driving tours never receive one, so
// the pipeline is unreachable there — not merely unrendered).
// A question never re-plans anything: the current plan item
// finishes, the answer plays next (head of the promised FIFO via
// Player.enqueueNext), and the plan resumes at the next unplayed
// item. One question at a time, mirroring freeform's lock.

import {
  GAP_MS,
  Player,
  type AudibleItem,
  type AudioPort,
  type LatchState,
  type SettleRecord,
  systemClock,
} from './player';
import { bucketUrl } from './backend';
import type { RouteDriveRecord } from './routeHistory';
import {
  assembleOutcomeCapture,
  assemblePlanCapture,
  assemblePlanItems,
  pathLengthM,
  type CapturedCommission,
  type CapturedRenderResult,
  type CapturedStallRescue,
  type EpisodeCaptureContext,
  type RouteEpisodeOutcomePayload,
  type RouteEpisodePlanPayload,
} from './episodeCapture';
import {
  bridgeEpisodeStateFromTexts,
  bridgeTextFor,
  buildBridgeContext,
  decideCloseout,
  distanceToPathM,
  estimateDurationSec,
  hasArrived,
  haversineM,
  isCorridorAngle,
  isDestinationArea,
  isOffCorridor,
  isShortCutAngle,
  neutralSeamTextFor,
  owedLine,
  progressAlongPath,
  SHORT_CUT_SUFFIX,
  inTourQaParked,
  suggestionsParked,
  type BridgeContext,
  type BridgeEpisodeState,
  type GeoPoint,
  type LibraryUnit,
  type MapsFailure,
  type PlanItem,
  type RoutePlan,
  type SeatContextCarry,
} from './routeMode';
import { taleIdForRow, taleLabel, toldTaleCarryFor } from './taleLockout';
import { observeStoryOutcome, ROUTE_OUTCOME_PROVENANCE, type ProfileStore } from './profile';
import { tagsFor } from '../data/routeTags';
import {
  AmbientBedController,
  isUrbanAreaName,
  type AmbientBedKind,
} from './ambience';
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
import { normalizePlaceName } from './routeHistory';
import { localSpendLedgerStore, spendCapReached } from './liveSpend';
import { earlCallbackBeat, earlDurationSec, earlSuggestionBeat } from './duo';
import { memorialFor } from '../data/routeMemorial';
import { tempoRateFor } from './tellingTags';
import { tellingPayload } from './tellingTelemetry';
import type { EventAnchor, EventCandidate } from './currentEvents';
import { getConstraints, matchInputs } from './profile';

export interface RouteRunnerView {
  /**
   * 'awaiting' = the tour is up but the audio unlock latch is
   * unearned/lost: nothing has sounded, and the view must say so
   * (tap-to-hear), never 'playing' (Nov 3, 2026 first-sound fix).
   * 'ready' = the manifest hold (differentiator 3): the plan is
   * rendered and staged behind its episode card, nothing has
   * sounded, and playback begins only on the card's Start
   * listening tap — a held plan is not 'playing' either.
   */
  phase: 'idle' | 'ready' | 'awaiting' | 'playing' | 'ended';
  /** A speaking claim, present only while sound is actually flowing. */
  nowPlaying: { label: string; kind: string } | null;
  /** True while phase is 'awaiting': surface the tap-to-hear affordance. */
  awaitingGesture: boolean;
  /** The route player's unlock latch (drives the App's gesture net). */
  latch: LatchState;
  userPaused: boolean;
  guardPaused: boolean;
  /** Ambient bed (Nov 5, 2026): the persisted kill-switch state for the transport pill. */
  bedOn: boolean;
  /** The bed context currently sounding (null when quiet / not wired). */
  bedKind: AmbientBedKind | null;
  /** Post-tour 'Miles owes you' line, once a closeout tease exists. */
  owed: string | null;
  /** How the route ended: arrival-owed | arrival-signoff | overrun | user-ended. */
  endedKind: string | null;
  /** Overrun only: the App should resume freeform for the tail. */
  freeformTail: boolean;
  /** True once the closeout line has sounded (or failed): the App may transition then. */
  closeoutDone: boolean;
  /** Phase-2 Q&A state: 'idle' accepts a question; anything else locks the form. */
  qaPhase: 'idle' | 'generating' | 'answering';
  /** Answers that actually sounded this route tour. */
  questionsAnswered: number;
  /**
   * Solicited suggestions (v16.2 Slice 4): `available` is the
   * gate's verdict (candidate supply wired = the App opened
   * the gate for this ride); `pending` is the pick awaiting
   * the listener's outcome. Mirrors freeform's view shape.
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
  /** Suggestion picks that actually sounded this route tour. */
  suggestionsAnswered: number;
  /** Unsolicited proposals that actually sounded this route tour (v16.2 Slice 5). */
  proposalsSpoken: number;
  /**
   * The OPENING has settled (render-ahead pipeline, Nov 4,
   * 2026): the spoken preview, the first bridge, and the
   * departure story have each rendered OR fallen back (the
   * skip-fallback design means a failure settles too;
   * readiness can never hang on one). Everything past the
   * opening keeps rendering ahead of the listener and is NOT
   * part of this gate. The manifest card's primary button
   * reads this flag: disabled with the recording stage label
   * until it turns true, then enabled 'Start tour'.
   */
  narrationReady: boolean;
}

/**
 * The manifest card's primary button, derived from the
 * runner view (composer v3, commit D — Erik's copy): honest
 * about the preparation phase, and live once the OPENING has
 * settled (render-ahead pipeline, Nov 4, 2026: the rest of
 * the episode records ahead of the listener — the label
 * names the recording stage, never a claim that the whole
 * episode is recorded). Nov 4, 2026 (Erik's first stationary
 * test): the not-ready phase IS the live-renders phase —
 * bridges and the spoken preview synthesizing — so the
 * disabled label now names that build stage (see
 * ROUTE_BUILD_STAGE_LABELS) instead of a generic 'Generating
 * tour…' that read as no progress at all.
 */
export function routeStartButtonState(view: { narrationReady: boolean }): {
  label: string;
  disabled: boolean;
} {
  return view.narrationReady
    ? { label: 'Start tour', disabled: false }
    : { label: ROUTE_BUILD_STAGE_LABELS.recording, disabled: true };
}

/**
 * The route transport's pause/resume buttons (Nov 30, 2026):
 * which actions the bar offers, as a pure function of the two
 * pause flags. The standing rule was one toggle — Resume
 * whenever userPaused OR guardPaused — which left a driver in
 * an off-corridor guard pause with no way to pause: the only
 * button resumed (and overrode the guard). Now a guard pause
 * that the listener did not choose offers BOTH: Pause stacks
 * a listener pause on top of the guard (the guard's own
 * auto-resume already defers to it), and Resume stays the
 * distinct, deliberate guard override it always was.
 */
export function routeTransportButtons(view: {
  userPaused: boolean;
  guardPaused: boolean;
}): Array<'pause' | 'resume'> {
  if (view.userPaused) return ['resume'];
  if (view.guardPaused) return ['pause', 'resume'];
  return ['pause'];
}

// ------------------------------------------------------------ build staging UI (Nov 4, 2026)

/**
 * The route BUILD's phases, in staging order — the milestones
 * the App's build actually passes through: the maps calls
 * (geocode + route), the library fetch / compose / guarantee /
 * seating, then the live pieces rendering. Under the
 * render-ahead pipeline (Nov 4, 2026) the recording stage
 * completes the OPENING (preview + first bridge + departure
 * readiness); the remaining pieces keep recording ahead of
 * the listener during playback. Stage labels are tied to
 * these milestones ONLY: the App sets a stage when the build
 * enters the phase, never on a timer — there is no fake
 * progress anywhere in the build UI.
 */
export type RouteBuildStage = 'route' | 'compose' | 'recording';

export const ROUTE_BUILD_STAGES: readonly RouteBuildStage[] = ['route', 'compose', 'recording'];

export const ROUTE_BUILD_STAGE_LABELS: Record<RouteBuildStage, string> = {
  route: 'Finding your route…',
  compose: 'Composing your episode…',
  recording: 'Miles is recording the introductions…',
};

/**
 * Stage movement is monotonic: a build that has entered a
 * later phase never relabels backwards (a late sub-step event
 * from an earlier phase can't rewind the label), and a fast
 * phase may be SKIPPED entirely — skipping is honest, faking
 * dwell time on a label would not be.
 */
export function advanceRouteBuildStage(current: RouteBuildStage, next: RouteBuildStage): RouteBuildStage {
  return ROUTE_BUILD_STAGES.indexOf(next) > ROUTE_BUILD_STAGES.indexOf(current) ? next : current;
}

/** The build stages at which a build can die unrecovered. */
export type RouteBuildFailureStage = 'geocode' | 'route' | 'build';

export interface RouteBuildFailure {
  stage: RouteBuildFailureStage;
  /** Plain language, class-aware (a permission block is never "couldn't find"). */
  message: string;
  /** The failed state always offers a clean rebuild — a fresh session, a fresh runner. */
  canRetry: true;
}

/**
 * The failed state's copy (Nov 4, 2026): the Nov 3 failure-class
 * split, promoted from a status-line whisper to the build's
 * actual failure surface. 'no_results' is a search that answered
 * empty (speak about the place); every other class is the maps
 * service being unreachable (speak about the service); a throw
 * from the compose/fetch/render staging is the build itself.
 */
export function routeBuildFailure(stage: RouteBuildFailureStage, failure: MapsFailure | null): RouteBuildFailure {
  let message: string;
  if (stage === 'geocode' && failure === 'no_results') {
    message = 'Couldn’t find that place — try a fuller name (e.g. “Balboa Park, San Diego”).';
  } else if (stage === 'route' && failure === 'no_results') {
    message = 'Couldn’t find a driving route there — try a different destination.';
  } else if (stage === 'build') {
    message = 'Something went wrong building the route.';
  } else {
    message = 'Miles can’t reach the maps service right now.';
  }
  return { stage, message, canRetry: true };
}

export type RouteBuildUiState =
  | { kind: 'idle' }
  | { kind: 'building'; stage: RouteBuildStage; label: string }
  | { kind: 'failed'; failure: RouteBuildFailure };

/**
 * The build UI's one derivation (the App's render and the
 * harness read the same rule): an in-flight build shows its
 * current stage; a filed failure outranks the idle form — the
 * screen never sits on a building label for a build that is
 * dead, and a retry in flight shows its stage, not the stale
 * failure it is replacing.
 */
export function routeBuildUiState(input: {
  building: boolean;
  stage: RouteBuildStage;
  failure: RouteBuildFailure | null;
}): RouteBuildUiState {
  if (input.building) {
    return { kind: 'building', stage: input.stage, label: ROUTE_BUILD_STAGE_LABELS[input.stage] };
  }
  if (input.failure) return { kind: 'failed', failure: input.failure };
  return { kind: 'idle' };
}

/**
 * The produced breath (composer v3.1, commit D): ONE
 * consistent pause between consecutive plan items that play
 * back-to-back — a produced episode breathes between its
 * pieces instead of butting them together as hard cuts. It
 * is a FLOOR on spacing for adjacent items only.
 */
export const ROUTE_BREATH_MS = 700;

/**
 * The breath decision, pure for the harness: the gap the
 * runner's Player should use after a settle — ROUTE_BREATH_MS
 * for a true back-to-back transition (the previous plan item
 * SOUNDED — not skipped, not failed — and another plan item
 * follows), the Player's standing GAP_MS in every other case.
 * It yields, by construction:
 *   - to a closing/closed tour (the closeout's timing
 *     semantics are untouched: no breath before it, ever);
 *   - across pauses and window waits — those never pass
 *     through a sounded settle with a plan item at the FIFO
 *     head, and a held story's feed starts it immediately;
 *   - to a window about to close: when the next item is a
 *     windowed story and the driver's recent progress rate
 *     would carry them past its expire progress during the
 *     breath, the breath is skipped and the standing gap
 *     applies — the breath never makes an item stale. (The
 *     departure story is exempt from stale rules everywhere,
 *     so it is exempt here too.)
 */
export function routeInterItemGapMs(args: {
  closing: boolean;
  lastSettled: { sounded: boolean; skipped: boolean; planItem: boolean; silence?: boolean } | null;
  next: { planItem: boolean; expireProgress: number | null; departure: boolean; silence?: boolean } | null;
  lastProgress: number;
  progressPerSec: number | null;
}): number {
  const { closing, lastSettled, next, lastProgress, progressPerSec } = args;
  if (closing) return GAP_MS;
  // A planned silence IS the beat (Nov 11, 2026): no produced
  // breath stacks on either side of it — the standing gap only.
  if (lastSettled?.silence || next?.silence) return GAP_MS;
  if (!lastSettled || !lastSettled.sounded || lastSettled.skipped || !lastSettled.planItem) return GAP_MS;
  if (!next || !next.planItem) return GAP_MS;
  if (next.expireProgress !== null && !next.departure && progressPerSec !== null && progressPerSec > 0) {
    const projected = lastProgress + progressPerSec * (ROUTE_BREATH_MS / 1000);
    if (projected >= next.expireProgress) return GAP_MS;
  }
  return ROUTE_BREATH_MS;
}

/**
 * Render-ahead queue width (Nov 4, 2026). Three in flight:
 * with plan-order starts, one slow synthesis can head-of-line
 * block at most the pieces behind it, and two more in flight
 * keep the queue advancing past it; the queue's consumer (the
 * feed gate) needs at most one piece per settle, so three is
 * comfortable headroom without bursting the synthesis API —
 * the Nov 4 stationary test showed cold-connection transients
 * are real, and a wider burst invites exactly those. Pieces
 * still START strictly in plan order; concurrency only
 * overlaps their waits.
 */
export const RENDER_CONCURRENCY = 3;

/**
 * Re-bridge commissions per tour, at most (drop coherence,
 * Nov 4, 2026). A commission is a live synthesis spent on a
 * repair; four covers a genuinely bad drive (a drop every
 * few stories) without letting a pathological plan turn the
 * tour into a synthesis storm. A drop past the cap leaves
 * the standing behavior — the next story sounds bridgeless —
 * and files a 'discarded-cap' commission record + telemetry
 * so the field can judge whether the cap is sized right.
 */
export const REBRIDGE_MAX_PER_TOUR = 4;

/**
 * A re-bridge commission's hard character cap (field fix
 * lane 1, Nov 5, 2026): a commission is a TRANSITION, not a
 * wait-cover — the field drive's ~1,150-char commission ran
 * ~75 s and the story it led into expired while it played.
 * ~350 chars ≈ 25 s spoken: head + one earned sentence, and
 * the narration seam drops the optional callback sentence
 * before it ever truncates a head or a payoff.
 */
export const REBRIDGE_MAX_CHARS = 350;

/**
 * How fresh the last progress interval must be for a
 * suppression judgment (drop coherence): the rate is sampled
 * from the last two GPS fixes, and a judgment made on a
 * sample older than this is a judgment about a drive that
 * may no longer exist. Fixes arrive every second or so at
 * driving speed; 30 s is generous headroom that still
 * refuses ancient samples (a long tunnel, a stalled feed).
 */
const SUPPRESSION_RATE_FRESH_MS = 30_000;

/**
 * The largest single-interval progress advance that still
 * reads as SPEED (drop coherence). A fix pair that jumps
 * more than this share of the route in one interval is a
 * discontinuity — a teleport, a GPS reacquisition after a
 * tunnel, a test jump — not a measurement of how fast the
 * driver is moving, and extrapolating it would condemn
 * stories the gate itself would serve. Real driving feeds
 * advance a tenth of a percent or so per interval; 5% of a
 * half-hour route is ninety seconds of driving compressed
 * into one step. On a discontinuous sample suppression
 * stands down and the gate's absolute window checks govern
 * — the dumb-guard philosophy, kept.
 */
const SUPPRESSION_MAX_INTERVAL_PROGRESS = 0.05;

/**
 * Promise discipline (field fix F2c, Nov 12, 2026): the
 * safety margin every lead-in commitment judgment prices in,
 * in wall seconds of predicted travel. Suppression judges a
 * story doomed when its predicted start lands within this
 * margin of its window's close, and a re-bridge commission
 * names its target only when the same test clears — a bridge
 * may announce only what is committed, and a story starting
 * inside its window's final seconds is not committed, it is
 * merely not yet late.
 */
export const SUPPRESSION_SAFETY_SEC = 15;

/** The commission bridge's own predicted cost in the commitment test (a ≤350-char commission speaks ~15–23 s). */
const REBRIDGE_PREDICTION_SEC = 20;

/**
 * Late-presence conversion points (field fix F3, Nov 12,
 * 2026): a windowed story reached when the driver has
 * consumed MORE than this fraction of the window's
 * post-anchor span is late — its presence register has gone
 * false — and it converts to its woven twin (the studio
 * register, true at any distance) or does not sound.
 *
 * Two points, because presence means two things. A CORRIDOR
 * story's presence claim spans its SEGMENT — miles of road
 * the narration treats as under the car — so the claim dies
 * early: halfway through the closing window, the segment is
 * behind (the SR-52 East shape: the item sounded framed as
 * if the driver were on a segment he had already left). A
 * POINT story's presence is the window doctrine itself: a
 * telling is composed to start before its pin and play
 * THROUGH it, and the window's close (one story-length past
 * the anchor) is the shelf's own line for "a whole story
 * behind" — so only the final sliver converts, where the
 * telling would run a full story-length past the close and
 * narrate ground a whole story behind for most of its run.
 */
export const LATE_PRESENCE_FRACTION_CORRIDOR = 0.5;
export const LATE_PRESENCE_FRACTION_POINT = 0.9;

/** The planned-silence length a doubly-failed bridge converts to (field fix F5): a breath, the planned-silence family's size. */
export const FALLBACK_SEAM_SILENCE_SEC = 3;

/**
 * Stall rescue (Nov 24, 2026 — the Safari Park field drive):
 * the feed gate holds a windowed story on its release
 * progress, and progress is a projection onto the COMPOSED
 * path — a driver who takes a different road (SR-52 → I-15
 * direct, against a plan composed via I-5 and the coast)
 * freezes the projection while he keeps driving, and the
 * gate's wait becomes unbounded dead air: no item releases,
 * and exhaustion never declares because the held entry never
 * resolves. The rescue watches for that shape — the stage
 * empty, the driver demonstrably moving, the silence well
 * past anything the episode composes — and repairs it (see
 * maybeStallRescue). The silence bound is set against the
 * episode's own materials: composed silence beats run a few
 * seconds (FALLBACK_SEAM_SILENCE_SEC is 3), tissue gaps are
 * the 700 ms breath — 45 s of empty stage at driving speed
 * is an order of magnitude past any honest wait, and the
 * field failure it answers ran ~4 minutes.
 */
export const STALL_SILENCE_MS = 45_000;
/**
 * The off-path bound + shorter silence: beyond this distance
 * from the composed path the path's progress readings are
 * meaningless (the corridor guard's own tolerance is 200 m;
 * the anchoring presence wall prices pins at 3 km lateral),
 * so a shorter silence convicts — the driver is not coming
 * back to the window the gate is holding.
 */
export const STALL_OFF_PATH_M = 1_500;
export const STALL_OFF_PATH_SILENCE_MS = 20_000;
/**
 * Re-anchor relevance: a ready story whose anchor sits
 * within this distance of the driver's ACTUAL position is
 * positionally relevant — the anchoring design's corridor
 * presence wall (3 km lateral) is the strictest reading; a
 * corridor story's anchor is its segment's midpoint, so the
 * radius must also cover "the driver is on, or entering,
 * the segment the story covers" for typical segment lengths.
 */
export const STALL_REANCHOR_RADIUS_M = 5_000;
/** Net displacement across the silence window that proves the driver is moving (a parked car's GPS wander is tens of metres; any real driving clears this in seconds). */
const STALL_MOVING_NET_M = 75;
/** Progress movement (fraction of path) at or below which the reading counts as frozen since the stage emptied. */
const STALL_PROGRESS_EPSILON = 0.001;

/**
 * A render error, scrubbed for the record (stall/render fix,
 * Nov 24, 2026): name + message only — never a stack, never
 * a URL or key the underlying client may have embedded —
 * whitespace-collapsed and length-capped. The duo_line event
 * and the outcome's render_results both carry this shape, so
 * the next failed Earl line names its own cause.
 */
function scrubRenderError(err: unknown): string {
  const raw = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  const clean = raw.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 160);
  return clean.length > 0 ? clean : 'unknown render error';
}

/** routeMode's spokenSec, mirrored (bridges estimate at 150 wpm, floored at 3 s) — the runner stays import-light. */
function spokenSecEstimate(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(3, Math.round((words / 150) * 60));
}

/** A confident doom judgment (drop coherence): the inputs and the projected start, kept for the commission's telemetry. */
interface SuppressionPrediction {
  ratePerSec: number;
  delaySec: number;
  predictedStartProgress: number;
  expireProgress: number;
}

/**
 * One re-bridge commission's ledger record (drop coherence).
 * The entry rides this.entries as a dynamic tissue entry;
 * this record is its capture/telemetry trace — the plan
 * never names it. State flow: 'pending' (authored; rendered
 * or not, its moment has not resolved it) → 'sounded' /
 * 'late' (skipped unsounded — late at the gate, its render
 * discarded, or itself suppressed when its own target was
 * judged doomed) / 'failed' (synthesis errored). A 'cap'
 * record is filed without an entry at all: the cap blocked
 * the commission before authoring.
 */
interface CommissionRecord {
  /** Pseudo-item id: 'rebridge:<dropped>><next>' ('rebridge-cap:<dropped>' when capped). */
  id: string;
  /** The dropped story item whose transition this repairs. */
  forStoryId: string;
  /** The story the text speaks FROM (unit id). Null only on a cap record. */
  prevStoryId: string | null;
  /** The story the commission leads INTO (item id). */
  nextStoryId: string;
  via: 'suppression' | 'gate';
  /** The authored text. Null only on a cap record. */
  text: string | null;
  state: 'pending' | 'sounded' | 'late' | 'failed' | 'cap';
}

export interface RouteRunnerDeps {
  audio: AudioPort;
  /** Synthesize text → playable blob URL (App wires gemini.synthesizeSpeech). */
  synthUrl: (text: string) => Promise<string>;
  /**
   * The wrap-up's synthesis seam: same synthesis, WITH the
   * standing audio finish applied (the App wires synthesize →
   * finishLiveRenderBlob). The wrap-up is the one piece whose
   * render carried the finish at preparation time before the
   * pipeline; as a queue item it keeps exactly that treatment.
   * Absent = the queue falls back to synthUrl for the wrap-up.
   */
  synthFinishedUrl?: (text: string) => Promise<string>;
  /**
   * Earl synth seam (v16.2 Slice 9): synthesize ONE Earl line
   * → playable blob URL (App wires gemini.synthesizeEarlSpeech,
   * which carries the Algenib voice, the director's-notes
   * format, and the measured-duration verification gate — a
   * rejected render throws, and the segment drops). Wired by
   * the App ONLY when the duo gate is open (flag on + audience
   * not Family; routeMode.duoGateOpen) — the dep is the gate,
   * exactly like generateAnswer: no dep, no Earl, and a duo
   * plan item that somehow reaches a runner without it drops
   * rather than ever sounding in Miles' voice.
   */
  synthEarlUrl?: (text: string) => Promise<string>;
  /**
   * Background render (Dec 10, 2026): when the episode is
   * rendering server-side and the driver starts before every
   * piece has landed, the queue asks this dep for a piece's
   * server URL before synthesizing on device. Resolves the
   * bucket URL when the piece lands, null on server failure
   * or timeout — null falls through to the standing synth
   * seams, so the impatient path is never worse than the
   * on-device build. Absent dep = no server episode; the
   * queue behaves exactly as before.
   */
  awaitPreRendered?: (itemId: string) => Promise<string | null>;
  /**
   * Phase-2 Q&A answer generation — the SAME generation path the
   * freeform engine uses (gemini.generateAnswerText), wired by the
   * App ONLY when the declared-mode gate is open. Absent = Q&A is
   * unreachable in this runner, whatever the UI does.
   */
  generateAnswer?: (prompt: string) => Promise<string>;
  /** Model label filed on question_asked, matching freeform's payload. */
  answerModelLabel?: string;
  /**
   * Solicited suggestions (v16.2 Slice 4): candidate supply
   * for the suggestion channel. The App wires this ONLY when
   * the suggestion gate is open for the ride (flag on +
   * declared Passenger/Walking) — the dep is the gate, exactly
   * like generateAnswer above: no dep, no ask surface, and
   * submitSuggestionAsk refuses. It receives the drive's
   * anchors (current position + destination) and returns the
   * freshness-verified pool (the Slice 2 layer's discovery);
   * composition and form live in suggestions.ts. Story Q&A is
   * a different channel and is not touched by this dep.
   */
  suggestionCandidates?: (anchors: EventAnchor[]) => Promise<readonly EventCandidate[]>;
  /**
   * The on-device drive records (v16.2 Slice 6): the
   * place-memory callback flavor's source — places a prior
   * drive's plan seated but left unheard. The App wires it
   * ONLY beside suggestionCandidates, under the same gate:
   * no supply dep (or a Driving bed) means no callbacks,
   * exactly as it means no proposals. Read at arm time,
   * never cached.
   */
  placeMemoryRecords?: () => RouteDriveRecord[];
  /**
   * Profile inference store (v16.2 Slice 7): route-episode
   * story outcomes feed the profile's inferred layer through
   * this store (see the inference block in onItemSettle).
   * Unlike the gated deps above, absence is NOT a gate: with
   * no dep the runner observes through the profile's shipped
   * localStorage store, exactly as freeform's settle wiring
   * does — inference is simply part of playback. The dep
   * exists so harnesses can observe the writes, and so a
   * future non-localStorage binding has exactly one seam.
   */
  profileStore?: ProfileStore;
  /**
   * Rider-preset inference scale (Dec 13, 2026, ◆5): a guest/
   * kids/family drive teaches the owner's profile at reduced
   * weight with provenance. Absent = full weight (parity).
   */
  inferenceScale?: { scale: number; provenanceSuffix: string };
  /** Kids+Family build: live re-bridges keep kid register (and Family gist fence). */
  kidsInCar?: boolean;
  /** Kids occupants regardless of audience override: stop suggestions kid-filtered. */
  kidsStopFilter?: boolean;
  /** Best-effort heard recording for a sounded story (App wires backend.recordHeard). */
  onStoryHeard?: (unit: LibraryUnit) => void;
  /**
   * The drive record (addendum 2): fired ONCE when the plan's
   * accounting finalizes — any closeout, or an early End Tour on
   * a tour that actually began. The App persists it client-side
   * (routeHistory). Absent dep = no record, by construction —
   * freeform never constructs this runner at all.
   */
  onDriveRecord?: (record: RouteDriveRecord) => void;
  /** Best-effort telemetry (App wires backend.emitEvent). */
  onEvent?: (type: string, payload: Record<string, unknown>) => void;
  /**
   * Ambient bed (Nov 5, 2026): loop URLs + the persisted
   * kill-switch state + the declared mode (the walking
   * derivation). The App wires this for route tours ONLY —
   * freeform never constructs this runner, and a runner built
   * without it (every harness) has no bed at all. The bed lives
   * outside the Player's queue and can never gate a story; see
   * ambience.ts.
   */
  bed?: {
    assets: Record<AmbientBedKind, string>;
    enabled: boolean;
    declaredMode?: 'passenger' | 'driving';
  };
  /**
   * Episode capture (Nov 4, 2026): fired ONCE at tour close
   * with the outcome row's payload (played / dropped / end
   * reason / movement). The App persists it to route_episodes
   * (backend.captureRouteEpisode). Absent dep = no outcome
   * row, by construction — the same posture as onDriveRecord.
   */
  onEpisodeOutcome?: (payload: RouteEpisodeOutcomePayload) => void;
  /**
   * Episode capture identity: the tour/session id and build
   * id the capture rows carry. The App mints the session id
   * before constructing the runner, so it can hand both over
   * here; the runner cannot know them itself (the drive
   * record's enrichment pattern, moved to construction).
   * Absent = capture is not wired for this runner.
   */
  episodeIds?: { tourId: string; buildId: string };
  /**
   * Stall-rescue tuning (Nov 24, 2026): a harness seam ONLY —
   * the App never passes it and production runs the exported
   * STALL_* constants. The route harness compresses the
   * silence bounds so a replayed stall resolves in seconds
   * of wall-clock instead of the field's 45.
   */
  stallTuning?: {
    silenceMs?: number;
    offPathSilenceMs?: number;
    offPathM?: number;
    reanchorRadiusM?: number;
    movingNetM?: number;
  };
}

let runnerSeq = 0;

/** One plan item's render-ahead ledger entry (see RoutePlanRunner.entries). */
export interface RenderEntry {
  planItem: PlanItem;
  audible: AudibleItem | null;
  state: 'pending' | 'ready' | 'failed' | 'late' | 'dropped';
  /**
   * Late-presence conversion material (field fix F3, Nov 12,
   * 2026): the pre-built audible of the story's woven twin
   * (planItem.lateTwin), rendered alongside the original so
   * the feed gate can swap synchronously when the story is
   * reached deep past its anchor. Null when the twin's own
   * render failed — the gate then drops rather than converts.
   */
  lateAudible?: AudibleItem | null;
}

export class RoutePlanRunner {
  private player: Player;
  private deps: RouteRunnerDeps;
  private plan: RoutePlan | null = null;
  private listeners = new Set<() => void>();
  private playedStoryIds = new Set<string>();
  // Episode capture accounting (Nov 4, 2026): per-item settle
  // outcomes for the outcome row — every plan item that SOUNDED,
  // in sounding order, and every item that settled without
  // sounding. Recorded in onItemSettle before any early return,
  // so close-time abandons are counted too. Observation only:
  // nothing in playback reads these.
  private playedOrderIds: string[] = [];
  private settledUnplayed = new Map<string, { skipped: boolean }>();
  /**
   * Duo split bookkeeping (Slice 9.5): a sounded part 1's
   * half-outcome, banked by member id until part 2 settles
   * and the story's joined outcome is filed. Entries are
   * consumed (deleted) at the tail's settle; a head whose
   * tail never settles leaves a stale entry that nothing
   * reads — the map dies with the runner.
   */
  private duoPartHeads = new Map<string, { completed: boolean; soundedMs: number }>();
  /**
   * Members whose turn died and whose halves rejoined (see
   * rejoinSplitMember), by member id. The mark routes the
   * story's settle accounting: a member rejoined BEFORE its
   * head settled has no tail settle coming (the tail was
   * dropped), so the head's settle completes the story; a
   * member rejoined AFTER (seamed form) completes at its
   * tail's settle as usual, with the served record carrying
   * the mark. Consumed at whichever settle completes it.
   */
  private rejoinedMembers = new Set<string>();
  /** Bridges the feed gate skipped because their parent story was dropped stale. */
  private gateSkippedItemIds = new Set<string>();
  /** Tissue the feed gate late-skipped: its moment arrived before its render (render-ahead pipeline). */
  private lateSkippedItemIds = new Set<string>();
  /** Item id → when its render completed with audio in hand (capture's render verdicts). */
  private renderDoneAtMs = new Map<string, number>();
  /**
   * Duo item id → the scrubbed error its render died with,
   * kept for the duo_line render-failed verdict (the stage
   * flag alone could not say why — Nov 19, 2026) AND for the
   * outcome's render_results (Nov 24, 2026: the verdict filed
   * the error into telemetry, but the episode record — the
   * durable one — carried none, so the Nov 24 failures are
   * still undiagnosed). Never deleted at the verdict: the
   * map lives for the runner's life, bounded by the plan.
   */
  private duoRenderErrorById = new Map<string, string>();
  /**
   * Stall rescue state (Nov 24, 2026): when the stage last
   * had something on it — a feed or a settle — and the path
   * progress reading at that moment. A silence is measured
   * from the later of the two stamps; progress is "frozen"
   * when it has not advanced past the stamped reading since.
   */
  private lastFeedAtMs = 0;
  private lastSettleAtMs = 0;
  private activityProgress = 0;
  /** Recent GPS fixes (position + wall-clock), pruned to the last minute — the rescue's movement evidence, read as NET displacement so GPS wander cannot fake a drive. */
  private recentFixes: { lat: number; lng: number; atMs: number }[] = [];
  /** The most recent fix's raw position (the re-anchor's relevance origin and the distance-to-path input). */
  private lastFixPos: GeoPoint | null = null;
  /** Stories a stall rescue re-anchored: the feed gate's window discipline (and suppression) stands down for them — their relevance was vouched by actual distance, and the progress instrument that would judge them is the one that froze. */
  private reanchoredIds = new Set<string>();
  /** Stall rescues fired this tour, in firing order (episode capture's stall_rescues). */
  private stallRescues: CapturedStallRescue[] = [];
  /** Episode capture: filed at most once per runner, like the drive record. */
  private episodeOutcomeWritten = false;
  /** Movement evidence (episode capture's driven/stationary discriminator). */
  private firstFix: GeoPoint | null = null;
  private maxDisplacementM = 0;
  private maxProgress = 0;
  /**
   * Every plan item, in plan order, with its render state —
   * the render-ahead queue's ledger. 'pending' = not yet
   * rendered (queued or in flight); 'ready' = audio in hand;
   * 'failed' = synthesis fell back (skip-fallback: the piece
   * is dropped, never wedged); 'late' = the feed gate reached
   * its moment first and skipped it; 'dropped' = the gate
   * skipped it because its parent story was dropped stale.
   */
  private entries: RenderEntry[] = [];
  /** Next entry the feed gate will consider. The begun entry sits behind it. */
  private feedCursor = 0;
  /** Entries resolved: settled after feeding, or render-failed, or dropped/late-skipped at the gate. The exhaustion numerator. */
  private resolvedCount = 0;
  /** Stories dropped at the feed gate for an expired window (their outgoing bridges are skipped too). */
  private droppedStoryIds = new Set<string>();
  /** Non-default drop reasons by story item id (F3's 'late-presence'), filed into the outcome capture. */
  private dropReasonById = new Map<string, string>();
  /**
   * Drop coherence (Nov 4, 2026): re-bridge commissions by
   * pseudo-item id, plus the same records in firing order
   * for the capture outcome. A commission's dynamic entry
   * rides this.entries at its target story's incoming-bridge
   * position; these records are how the runner tells an
   * entry is a commission (the gate's orphan check, the
   * settle verdicts, and the capture's plan-item accounting
   * all treat it as the pseudo-item it is).
   */
  private commissions = new Map<string, CommissionRecord>();
  private commissionList: CommissionRecord[] = [];
  /**
   * Late-adopted color pieces (Nov 6, 2026 — field fix,
   * lane B): Color Puck pieces the generated color stage
   * produced BEHIND the opening and the App handed to
   * adoptLateColorPieces. They ride this.entries as ordinary
   * tissue (the feed gate's color dependency governs them
   * exactly like plan-born pieces), but they are not plan
   * items: the capture's played list names plan items only
   * (the commission precedent), so their settles skip the
   * played list and their render verdicts skip the plan-row
   * accounting — their trace is the route_extras telemetry.
   */
  private lateAdoptedIds = new Set<string>();
  /** The most recent story item that SOUNDED (settled sounded) — a re-bridge's prev when nothing is sounding now. */
  private lastSoundedStoryId: string | null = null;
  /** The most recent sounded story's unit — the seat door's anchor source (Dec 3, 2026). */
  private lastSoundedUnit: LibraryUnit | null = null;
  /** Tales sounded this route tour, taleId → label — the seat door's told-tale carry (Dec 3, 2026). */
  private toldTales = new Map<string, string>();
  /** Render queue: entries started strictly in plan order, at most RENDER_CONCURRENCY in flight. */
  private renderNextIndex = 0;
  private renderInFlight = 0;
  /** When the plan was fixed (the queue's t=0 — render-late telemetry and capture timings read from it). */
  private planFixAtMs = 0;
  /** True once every queue task (all entries + the wrap-up) has settled. */
  private queueDrained = false;
  private queueDrainedAtMs: number | null = null;
  /** The opening settle: preview + first bridge + departure story resolved, one way or the other. */
  private openingSettledFlag = false;
  private openingSettledAtMs: number | null = null;
  private openingPromise: Promise<void> | null = null;
  private openingResolve: (() => void) | null = null;
  /** start()'s flow: begin the moment the opening prefix resolves (vs the manifest hold). */
  private wantsBegin = false;
  private begunAtMs: number | null = null;
  private planStartedFiled = false;
  /**
   * The wrap-up as a queue item (render-ahead pipeline): it
   * rides LAST in the queue, behind every plan item. 'adopted'
   * = the plan arrived with audio already rendered (the
   * standing fixture/pre-rendered shape) — no task, no
   * telemetry; 'pending' = text only, synthesis queued;
   * 'ready'/'failed' = the task's verdict (on failure the
   * standing closeout fallback speaks instead, as always).
   */
  private wrapUpState: 'none' | 'adopted' | 'pending' | 'ready' | 'failed' = 'none';
  private wrapUpAudioUrl: string | null = null;
  private wrapUpDoneAtMs: number | null = null;
  private wrapTaskStarted = false;
  private wrapUpPromise: Promise<boolean> | null = null;
  private wrapUpResolve: ((ok: boolean) => void) | null = null;
  /** Last known path progress (0 until the first GPS feed). */
  private lastProgress = 0;
  /** When lastProgress was sampled, and the recent progress rate (per second) — the breath's stale-risk input. */
  private lastProgressAt = 0;
  /**
   * The fix BEFORE lastProgress (drop coherence): suppression
   * judges from the most recent interval honestly — including
   * a zero interval (a stopped driver), which the breath's
   * stored rate never records. Two samples or no judgment.
   */
  private prevProgress = 0;
  private prevProgressAt = 0;
  /**
   * When the Player's current item started sounding, and
   * which item (drop coherence): the suppression judgment's
   * current-remaining input. Stamped from the Player's
   * onSoundStart hook — the runner has no other clock on the
   * element. A stamp that doesn't name the current item is
   * no stamp (never suppress on a guess).
   */
  private soundStartStamp: { audibleId: string; atMs: number } | null = null;
  /**
   * The episode's bridge ledger for commissions (field fix
   * lane 1b): seeded lazily from the plan's composed bridge
   * texts at the first commission, then extended by every
   * commission authored.
   */
  private bridgeLedger: BridgeEpisodeState | null = null;
  /**
   * The last suppression judgment per story (field fix lane
   * 3): the near-miss record — attached to story_dropped when
   * the gate, not suppression, makes the drop, so the field
   * can answer how close suppression came and why it didn't
   * fire. Keyed by story item id.
   */
  private suppressionNotes = new Map<
    string,
    {
      reason: 'judged_not_doomed' | 'no_rate' | 'no_remaining' | 'paused';
      predictedStartProgress: number | null;
      expireProgress: number;
      ratePerSec: number | null;
    }
  >();
  private progressPerSec: number | null = null;
  /** The most recent plan-item settle (the breath's back-to-back input). */
  private lastSettle: { sounded: boolean; skipped: boolean; planItem: boolean; silence?: boolean } | null = null;
  private begun = false;
  /** Manifest hold (differentiator 3): a staged plan renders but does not begin until beginStaged(). */
  private heldStart = false;
  /** Drive record (addendum 2): filed at most once per runner. */
  private driveRecordWritten = false;
  private closing = false;
  private closed = false;
  private arrivedFlag = false;
  private guardPausedFlag = false;
  private userPausedFlag = false;
  /** True after an explicit Resume overrode a guard pause: the guard must not re-pause until the driver returns to the corridor. */
  private guardOverridden = false;
  private owed: string | null = null;
  private endedKind: string | null = null;
  private freeformTailFlag = false;
  private closeoutDoneFlag = false;
  private qaPhase: RouteRunnerView['qaPhase'] = 'idle';
  private questionsAnsweredCount = 0;
  // Solicited suggestions (v16.2 Slice 4): the channel's own
  // state, beside Q&A's — one spoken interruption at a time is
  // enforced across both (an ask refuses while either runs).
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
  private suggestionsAnsweredCount = 0;
  // Unsolicited proposals (v16.2 Slice 5): the seam engine
  // beside the solicited channel, behind the SAME gate (the
  // suggestionCandidates dep + an affirmative Passenger bed). Selection is
  // async here (supply + pre-render), so a pick composed at
  // one story boundary is armed — audio already rendered,
  // the render-ahead discipline — and spoken at the next,
  // after the seam judge and the speak-time freshness
  // re-judgment both pass. proposalsUsed counts SPOKEN
  // proposals only; a dropped selection never spends the cap.
  private proposalsUsed = 0;
  private proposalPlaceIds = new Set<string>();
  private proposalSelecting = false;
  // Slice 6: the armed slot carries either flavor — a place
  // pick or a place-memory callback — each with its line
  // already rendered (the render-ahead discipline covers
  // both: a callback's line is composed at arm time and
  // rendered beside the pick's).
  private armedProposal:
    | { flavor: 'place'; pick: SuggestionPick; url: string; earlUrl?: string | null; earlText?: string | null }
    | { flavor: 'place-memory'; callback: CallbackCandidate; url: string; earlUrl?: string | null; earlText?: string | null }
    | null = null;
  /** Earl reaction-beat rotation (Slice 9): bank lines rotate per episode, never repeat-adjacent. */
  private duoBeatCount = 0;
  private proposalsSpokenCount = 0;
  /** Tap time (prime) or start() time, whichever came first: the tour's clock for latch telemetry. */
  private startStamp: number | null = null;
  /** Ambient bed controller (null when the bed dep is absent — every harness, by construction). */
  private bed: AmbientBedController | null = null;
  /** The current/last geo story's place name — the city-air context's episode-geography signal. */
  private bedGeoPlaceName: string | null = null;
  /** Latest fix + best speed estimate, for bed context evaluation. */
  private bedLastPos: GeoPoint | null = null;
  private bedLastSpeedMps = 0;
  private lastHeadingDeg: number | null = null;

  constructor(deps: RouteRunnerDeps) {
    this.deps = deps;
    // Ambient bed (Nov 5, 2026): constructed ONLY when the App
    // wires the dep (route tours). The controller is a parallel
    // layer beside the Player — it is not consulted by the queue,
    // the composer, or the opening choreography, and its faults
    // self-silence into a pipeline_diag.
    if (deps.bed) {
      this.bed = new AmbientBedController({
        assets: deps.bed.assets,
        enabled: deps.bed.enabled,
        onDiag: reason =>
          deps.onEvent?.('pipeline_diag', { stage: 'ambient_bed', reason }),
      });
    }
    this.player = new Player(deps.audio, systemClock, {
      resolveUrl: async item => (item.source.kind === 'url' ? item.source.url : ''),
      stallSource: () => null,
      emit: (type, payload) => deps.onEvent?.(type, payload),
      // The latch hooks are WIRED, mirroring the freeform Tour
      // (Nov 3, 2026): a route tour's first latch files the same
      // unlock_latched event freeform files (its absence from the
      // first route session's telemetry is what hid the blocked
      // first sound), a refused prime carrier falls back to the
      // sample prime — the tap's second carrier (O3/P7) — and a
      // restored latch re-drives the held item.
      onFirstLatch: source => {
        deps.onEvent?.('unlock_latched', {
          source,
          mode: 'route',
          ms_from_tour_start: this.startStamp !== null ? Date.now() - this.startStamp : null,
        });
        this.player.retryDrive();
        this.notify();
      },
      onPrimeCarrierFailed: () => {
        this.player.attemptSamplePrime('prime');
        this.notify();
      },
      onLatchLost: () => {
        deps.onEvent?.('unlock_lost', { source: 'blocked-burst', mode: 'route' });
        this.notify();
      },
      onLatchRestored: () => {
        this.player.retryDrive();
        this.notify();
      },
      onFailureStreak: () => undefined,
      attemptCap: () => 3,
      judgeStory: () => ({ ok: true }),
      mayDisplace: () => false,
      mayDefer: () => false,
      onDeferred: () => undefined,
      onSlotEmpty: () => undefined,
      onStoryCommitted: () => undefined,
      onSoundStart: item => {
        this.soundStartStamp = { audibleId: item.id, atMs: Date.now() };
        // Telling-moment telemetry (Dec 31, 2026): route stories
        // filed no per-story playback event at all; file start
        // here, end at settle. Listener coords ride the sealed
        // lat/lng columns App stamps on onEvent.
        {
          const entry = this.entries.find(e => e.audible?.id === item.id);
          const it = entry?.planItem;
          if (it && it.kind === 'story' && it.unit) {
            this.deps.onEvent?.('story_telling', tellingPayload({
              phase: 'start', mode: 'route',
              subject: it.unit.placeKey, topic: it.unit.placeName,
              angle: it.unit.angle, storyId: it.id,
              listener: this.bedLastPos
                ? { ...this.bedLastPos, headingDeg: this.lastHeadingDeg, speedMps: this.bedLastSpeedMps }
                : null,
              anchor: { lat: it.unit.lat, lng: it.unit.lng },
            }));
          }
        }
        // Ambient bed tap (Nov 5, 2026): a story is AUDIBLY
        // sounding — the bed's start gate (latch + first proven
        // sound) opens here, never earlier. A geo story (not a
        // portal hop, not a woven member) also refreshes the
        // city-air context's place signal.
        if (this.bed) {
          const entry = this.entries.find(e => e.audible?.id === item.id);
          const it = entry?.planItem;
          if (it && it.kind === 'story' && it.unit && !it.portal && !it.portalClimax && !it.woven) {
            this.bedGeoPlaceName = it.unit.placeName;
            this.feedBedContext();
          }
          this.bed.noteFirstSound();
        }
        this.notify();
      },
      onWaiting: () => undefined,
      onCommit: () => undefined,
      onState: () => this.notify(),
      // The produced breath (composer v3.1, commit D): the
      // Player consults this at each settle for the gap
      // before the promised head. The decision itself is
      // routeInterItemGapMs above; here it is fed the
      // runner's live state — the last settle, the FIFO
      // head's plan entry (window + departure status), and
      // the recent progress rate.
      interItemGapMs: next => {
        const entry = next ? this.entries.find(e => e.audible !== null && e.audible.id === next.id) : undefined;
        return routeInterItemGapMs({
          closing: this.closing || this.closed,
          lastSettled: this.lastSettle,
          next: next
            ? {
                planItem: entry !== undefined,
                expireProgress: entry?.planItem.expireProgress ?? null,
                departure: entry !== undefined && entry === this.firstReadyStoryEntry(),
                silence: entry?.planItem.kind === 'silence',
              }
            : null,
          lastProgress: this.lastProgress,
          progressPerSec: this.progressPerSec,
        });
      },
    });
  }

  subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notify(): void {
    this.syncBed();
    for (const cb of [...this.listeners]) cb();
  }

  /**
   * Ambient bed follow (Nov 5, 2026): mirror the view's honest
   * sounding signal + the pause flags into the bed controller.
   * Runs inside notify(), which every playback state change
   * already passes through. Ducking keys off sound actually
   * flowing (the view's own formula); pause keys off the flags.
   */
  private syncBed(): void {
    if (!this.bed) return;
    const snap = this.player.snapshot();
    const sounding = snap.latch === 'earned' && this.player.isPlaying() && !snap.userPaused;
    this.bed.noteSounding(sounding);
    this.bed.notePaused(this.userPausedFlag || this.guardPausedFlag);
  }

  /**
   * Ambient bed context (Nov 5, 2026): re-evaluate the bed's
   * target from the latest fix. City-air's urban signal in route
   * v1 is the episode's own geography — trackNeighborhood does
   * not run in route mode and the bed makes no API calls: the
   * destination inside its 1,500 m circle under a curated urban
   * name, or the current geo story's place in the same set.
   * Walking = passenger-declared at walking pace (freeform's own
   * modeName threshold), which is always silent.
   */
  private feedBedContext(): void {
    if (!this.bed || !this.bedLastPos) return;
    const pos = this.bedLastPos;
    const speedMps = this.bedLastSpeedMps;
    let urban = isUrbanAreaName(this.bedGeoPlaceName);
    if (!urban && this.plan && isUrbanAreaName(this.plan.destinationName)) {
      const d = haversineM(pos, this.plan.destination);
      if (d <= 1500) urban = true;
    }
    const walking = this.deps.bed?.declaredMode === 'passenger' && speedMps < 3.5;
    this.bed.updateContext({ lat: pos.lat, lng: pos.lng, speedMps, walking, urban });
  }

  view(): RouteRunnerView {
    const snap = this.player.snapshot();
    // Honest playback state (Nov 3, 2026): a speaking claim keys
    // off sound actually flowing — latch earned, an item sounding,
    // not user/guard-paused — never off plan position alone. The
    // pre-fix view derived 'playing' + now-playing from the plan
    // existing and the player's current label, so a refused first
    // play still presented as Miles speaking over silence.
    const latch = snap.latch;
    const sounding = latch === 'earned' && this.player.isPlaying() && !snap.userPaused;
    const awaiting = this.plan !== null && this.endedKind === null && latch !== 'earned' && !this.heldStart;
    return {
      phase:
        this.plan === null
          ? 'idle'
          : this.endedKind !== null
            ? 'ended'
            : this.heldStart
              ? 'ready'
              : awaiting
                ? 'awaiting'
                : 'playing',
      nowPlaying: sounding && snap.currentLabel ? { label: snap.currentLabel, kind: snap.currentKind ?? '' } : null,
      awaitingGesture: awaiting,
      latch,
      userPaused: this.userPausedFlag,
      guardPaused: this.guardPausedFlag,
      bedOn: this.bed ? this.bed.enabled : false,
      bedKind: this.bed ? this.bed.kind : null,
      owed: this.owed,
      endedKind: this.endedKind,
      freeformTail: this.freeformTailFlag,
      closeoutDone: this.closeoutDoneFlag,
      qaPhase: this.qaPhase,
      questionsAnswered: this.questionsAnsweredCount,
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
      suggestionsAnswered: this.suggestionsAnsweredCount,
      proposalsSpoken: this.proposalsSpokenCount,
      narrationReady: this.plan !== null && this.openingSettledFlag,
    };
  }

  /**
   * Tap-time prime (Nov 3, 2026 first-sound fix). The App calls
   * this SYNCHRONOUSLY inside the route intake's Build tap,
   * before the build's first await: the sample prime attempts on
   * THIS runner's element while the tap's transient activation
   * is still live, so the unlock latch is earned (or refused)
   * inside the gesture window — freeform's discipline, whose
   * greeting primes in its own START tap. Item 1 does not exist
   * at tap time, so the local sample is the carrier; the plan is
   * handed to this same runner when the build lands (start).
   * Before this, the route player was constructed and primed
   * only after the whole async build (parse → geocode → routes
   * → library fetches → plan-time synth), minutes past the tap:
   * WebKit refused the first play, the latch never earned, and
   * the tour opened silent. Calling prime() more than once is
   * harmless — the Player coalesces in-flight primes.
   */
  prime(): void {
    if (this.startStamp === null) this.startStamp = Date.now();
    this.player.attemptSamplePrime('prime');
  }

  /**
   * Discard a primed-but-never-started runner (the build failed
   * after the tap prime): release the element and settle its
   * items without filing an ending — no tour ever ran.
   */
  dispose(): void {
    this.closed = true;
    // Never leave a stage()/start() awaiter hanging on a
    // discarded runner: the opening gate resolves (the runner
    // is dead; nothing will ever be ready on it).
    this.settleOpening();
    this.player.teardown();
    this.bed?.dispose();
  }

  /**
   * Hand a plan over and begin as soon as the opening prefix
   * resolves (start()'s standing behavior): the first playable
   * item begins at once (it is the audio prime carrier, and it
   * must start as close to the user's tap as possible — the
   * departure story is exempt from window gating by
   * construction: the plan starts where the driver is). The
   * returned promise resolves at the OPENING settle — NOT when
   * every piece has rendered: the render-ahead queue keeps
   * working through the rest during playback. A bridge whose
   * render fails is dropped (skip-fallback) — it can never
   * wedge the gate, and playback goes straight into the next
   * Miles story when its window opens.
   */
  async start(plan: RoutePlan): Promise<void> {
    await this.fixPlan(plan, true);
  }

  /**
   * Manifest hold (differentiator 3): fix the plan exactly as
   * start() does, but BEGIN nothing — the tour screen is
   * showing the plan's episode card, and the runner must not
   * consume story windows while the listener reads it. The
   * render queue runs during the hold (that is the point of
   * the pipeline: the manifest minutes are render minutes).
   * The returned promise resolves at the OPENING settle, which
   * is what flips the card's button to 'Start tour';
   * beginStaged() — the tap — is what sets the plan in motion.
   */
  async stage(plan: RoutePlan): Promise<void> {
    this.heldStart = true;
    const opening = this.fixPlan(plan, false);
    // Surface the hold at once (composer v3, commit D): the
    // manifest card must be visible WHILE the opening renders
    // settle — fixPlan's synchronous prefix has already taken
    // the plan, so this notify publishes phase 'ready' with
    // narrationReady still false, and the card's button sits
    // disabled on the recording stage label until the settle
    // notify below.
    this.notify();
    await opening;
    this.notify();
  }

  /**
   * The manifest card's Start tour tap. The tap IS a user
   * gesture, so it re-primes first, through the same noteGesture
   * path the awaiting state uses — if the build tap's prime was
   * refused, this tap gives item 1 a fresh carrier inside a live
   * gesture window. Then the opening prefix begins and the feed
   * gate takes over; any window the driver already passed while
   * the card was up is handled by the dumb guards exactly as if
   * they had set off early (drop stale, owe it at the closeout).
   */
  beginStaged(): void {
    if (!this.heldStart || this.closed || this.endedKind !== null) return;
    this.heldStart = false;
    this.wantsBegin = true;
    this.player.noteGesture(this.heldFirstItem());
    // The opening settled before the button enabled, so the
    // prefix resolves here; if an early non-opening piece is
    // somehow still rendering ahead of the first ready entry,
    // tryBegin waits and the queue's next settle retries it.
    this.tryBegin();
    this.notify();
  }

  /**
   * Fix the plan and start the render-ahead queue. Synchronous
   * through plan assignment and the first task starts; the
   * returned promise resolves at the OPENING settle. The queue
   * starts tasks strictly in plan order (the wrap-up last),
   * at most RENDER_CONCURRENCY in flight, and keeps working
   * until every piece is rendered or fallen back — through
   * the manifest hold and through playback alike.
   */
  private fixPlan(plan: RoutePlan, beginFirst: boolean): Promise<void> {
    if (this.startStamp === null) this.startStamp = Date.now();
    this.plan = plan;
    this.planFixAtMs = Date.now();
    this.entries = plan.items.map(it => ({ planItem: it, audible: null, state: 'pending' as RenderEntry['state'] }));
    this.wantsBegin = beginFirst;
    if (plan.wrapUp) {
      if (plan.wrapUp.audioUrl) {
        // Audio arrived with the plan (the pre-rendered shape):
        // adopted as-is — no task, no route_wrap_up telemetry,
        // exactly as the standing closeout always treated it.
        this.wrapUpState = 'adopted';
        this.wrapUpAudioUrl = plan.wrapUp.audioUrl;
      } else if (plan.wrapUp.text) {
        this.wrapUpState = 'pending';
        this.wrapUpPromise = new Promise<boolean>(resolve => {
          this.wrapUpResolve = resolve;
        });
      }
    }
    this.openingPromise = new Promise<void>(resolve => {
      this.openingResolve = resolve;
    });
    this.pumpQueue();
    // An empty plan (or one whose opening is empty) settles
    // and drains without any task ever completing.
    this.afterTaskSettle();
    return this.openingPromise;
  }

  /** Start queued tasks while a concurrency slot is free — plan order, wrap-up last. */
  private pumpQueue(): void {
    if (this.closed || !this.plan) return;
    while (this.renderInFlight < RENDER_CONCURRENCY) {
      if (this.renderNextIndex < this.entries.length) {
        const entry = this.entries[this.renderNextIndex];
        this.renderNextIndex += 1;
        this.renderInFlight += 1;
        void this.runEntryTask(entry);
      } else if (this.wrapUpState === 'pending' && !this.wrapTaskStarted) {
        this.wrapTaskStarted = true;
        this.renderInFlight += 1;
        void this.runWrapTask(true);
      } else {
        return;
      }
    }
  }

  /** One entry's render: the standing toAudibleItem seam (shelf URL or synthesis). Never throws. */
  private async runEntryTask(entry: RenderEntry): Promise<void> {
    const it = entry.planItem;
    let audible = await this.toAudibleItem(it);
    if (!audible && it.duo) {
      // Duo render retry (Nov 24, 2026): a failed Earl line
      // used to drop on its first failure — and the Nov 24
      // field drive lost seven mid-episode duo/reaction
      // lines that way, across two builds, while every
      // pre-start render passed. A transient synthesis fault
      // (a network hiccup at driving speed) should not cost
      // the line: retry ONCE. The verification gate's
      // standards are unchanged — a render the gate rejects
      // twice still drops, and the second failure's error is
      // the one the verdict files.
      audible = await this.toAudibleItem(it);
    }
    // Late-presence material (F3): the woven twin's audible is
    // built NOW, beside the original's, so the feed gate's
    // conversion decision later is a synchronous swap, never
    // a render wait. Built before the entry is marked ready —
    // the gate must never see a ready story whose conversion
    // material is still in flight.
    let lateAudible: AudibleItem | null = null;
    if (audible && it.kind === 'story' && it.lateTwin) {
      lateAudible = await this.toAudibleItem({
        ...it,
        unit: it.lateTwin,
        label: it.lateTwin.placeName,
        durationSec: it.lateTwin.durationSec,
      });
    }
    this.renderInFlight -= 1;
    // Preview telemetry (consolidation §2): the preview item
    // rendered, or it didn't — a failed preview never wedges
    // the plan; the departure story simply becomes item 1.
    if (it.kind === 'preview') {
      this.deps.onEvent?.('route_preview', { preview: audible ? 'generated' : 'failed' });
    }
    if (entry.state === 'late' || entry.state === 'dropped') {
      // The feed gate already resolved this piece without its
      // audio (late skip / orphaned bridge): the finished
      // render is discarded, never fed late.
      if (audible && audible.source.kind === 'url' && audible.source.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(audible.source.url);
        } catch {
          /* best effort — a leaked object URL is not a tour failure */
        }
      }
    } else if (audible) {
      entry.audible = audible;
      entry.lateAudible = lateAudible;
      entry.state = 'ready';
      this.renderDoneAtMs.set(it.id, Date.now());
      // A duo line that landed on its retry carries no
      // failure: clear the first attempt's recorded error so
      // nothing downstream can mistake it for a verdict.
      if (it.duo) this.duoRenderErrorById.delete(it.id);
    } else if (it.kind === 'bridge' && !it.duo && (await this.applyBridgeSeamFallback(entry))) {
      // Bridge render-failure fallback (field fix F5, Nov 12,
      // 2026): the seam fallback already substituted the item
      // and marked the entry ready — the seam sounds in the
      // bridge's place, and the entry resolves at the gate
      // like any ready tissue. Never a raw gap.
    } else {
      // Render failure → dropped, never wedged (skip-fallback).
      // It counts as resolved NOW: the gate will step over it
      // and exhaustion can complete without it.
      entry.state = 'failed';
      this.resolvedCount += 1;
      // Duo telemetry (Slice 9): a failed Earl render — the
      // verification gate's rejection lands here too — files
      // its render-failed verdict; no settle ever fires for
      // an item that never became an audible.
      if (it.duo) {
        this.deps.onEvent?.('duo_line', {
          stage: 'render-failed',
          role: it.duo.role,
          member_id: it.duo.memberId ?? null,
          item_id: it.id,
          error: this.duoRenderErrorById.get(it.id) ?? null,
          mode: 'route',
        });
        // The error map entry is NOT deleted here: the
        // outcome's render_results reads it at close (Nov 24,
        // 2026) — the verdict above is telemetry's copy, the
        // record's copy is still owed.
      }
      // Duo rejoin (Slice 9.5): a turn beat that dies leaves
      // its split member in two halves for no reason — put
      // the story back together (see rejoinSplitMember).
      if (it.duo?.role === 'turn' && it.duo.memberId) this.rejoinSplitMember(it.duo.memberId);
      // Drop coherence: a failed commission is a verdict, not
      // a wedge — its story sounds bridgeless, as it always
      // did before the mechanism existed.
      const rec = this.commissions.get(it.id);
      if (rec && rec.state === 'pending') {
        rec.state = 'failed';
        this.deps.onEvent?.('route_rebridge_skipped', {
          reason: 'failed',
          commission_id: rec.id,
          dropped_id: rec.forStoryId,
          into_id: rec.nextStoryId,
          via: rec.via,
          mode: 'route',
        });
      }
    }
    this.afterTaskSettle();
  }

  /**
   * Duo rejoin (Slice 9.5, Nov 18, 2026): the turn beat of a
   * split member failed its render (the verification gate's
   * rejection lands here too) — the story must play WHOLE.
   * Two forms, by how far playback has got:
   *   - merged: part 1 has not finished sounding. Its range
   *     end is lifted (it plays to the file's natural end,
   *     at the full restored duration) and part 2's entry is
   *     dropped before the gate can feed it — the listener
   *     hears one unbroken story, with no hole where the
   *     beat was to sit.
   *   - seamed: part 1 already settled at the split. Nothing
   *     can be unplayed; part 2 simply sounds from the split
   *     when its turn comes, so the story still plays in
   *     full across the two items — contiguous ranges, a
   *     breath at the seam where the beat would have been.
   * A cluster member has no parts and nothing to rejoin.
   * The verdict is untouched either way: it hangs on the
   * member's id, which part 1 carries, and sounds (or not)
   * on its own render.
   */
  private rejoinSplitMember(memberId: string): void {
    const head = this.entries.find(e => e.planItem.duoPart?.part === 1 && e.planItem.duoPart.memberId === memberId);
    const tail = this.entries.find(e => e.planItem.duoPart?.part === 2 && e.planItem.duoPart.memberId === memberId);
    if (!head || !tail) return; // cluster member: nothing to rejoin
    if (head.state === 'failed') return; // the member died as a story failure; its own telemetry covers it
    this.rejoinedMembers.add(memberId);
    let merged = false;
    if (head.audible && !head.audible.settled) {
      // Restore the whole-story duration BEFORE lifting the
      // range end, so the player's re-armed watchdog (and any
      // later duration read) sees the full length.
      head.audible.durationSec = head.planItem.durationSec + tail.planItem.durationSec;
      if (!this.player.liftRangeEnd(head.audible) && head.audible.playRange) {
        // Not the player's current yet (promised or still
        // rendering): edit the range directly — the poller
        // arms at sound start and reads the range then.
        delete head.audible.playRange.endSec;
      }
      merged = true;
    }
    if (merged && (tail.state === 'pending' || tail.state === 'ready')) {
      // The tail must never sound — its audio is the second
      // half of a story now playing whole. A render still in
      // flight for it is discarded by runEntryTask's own
      // dropped-state check when it lands.
      tail.state = 'dropped';
      this.resolvedCount += 1;
      this.gateSkippedItemIds.add(tail.planItem.id); // episode capture: the outcome row names this drop
    }
    this.deps.onEvent?.('duo_member', {
      stage: 'rejoined',
      form: merged ? 'merged' : 'seamed',
      member_id: memberId,
      split_offset_sec: tail.planItem.duoPart?.splitSec ?? null,
      mode: 'route',
    });
  }

  /**
   * Bridge render-failure fallback (field fix F5, Nov 12,
   * 2026): a bridge whose synthesis failed is replaced, in
   * its own slot, by the neutral seam — a short composed line
   * naming neither neighbor — rendered on the spot. If even
   * the seam cannot render, the item converts to a
   * planned-silence beat of the same slot: the seam is a
   * breath either way, never a raw gap (the Nov 12 episode's
   * three failed bridges left exactly those). The fallback
   * is stamped on the item (seamFallback) and telemetered;
   * the episode capture files it at close. Returns false only
   * when both forms failed — the caller then takes the
   * standing failed path.
   */
  private async applyBridgeSeamFallback(entry: RenderEntry): Promise<boolean> {
    const it = entry.planItem;
    const seamText = neutralSeamTextFor(it.id);
    const seamItem: PlanItem = {
      ...it,
      // The seam renders fresh on device; the bridge's own
      // server verdict must not kill its replacement.
      preRenderedUrl: undefined,
      preRenderFailed: undefined,
      text: seamText,
      durationSec: spokenSecEstimate(seamText),
      seamFallback: 'seam',
    };
    const seamAudible = await this.toAudibleItem(seamItem);
    if (seamAudible) {
      entry.planItem = seamItem;
      entry.audible = seamAudible;
      entry.state = 'ready';
      this.renderDoneAtMs.set(it.id, Date.now());
      this.deps.onEvent?.('route_bridge_fallback', {
        form: 'seam',
        bridge_id: it.id,
        next_id: it.nextUnitId ?? null,
        mode: 'route',
      });
      return true;
    }
    const silenceItem: PlanItem = {
      ...it,
      preRenderedUrl: undefined,
      preRenderFailed: undefined,
      kind: 'silence',
      text: undefined,
      seam: 'render-fallback',
      durationSec: FALLBACK_SEAM_SILENCE_SEC,
      seamFallback: 'silence',
    };
    const silenceAudible = await this.toAudibleItem(silenceItem);
    if (silenceAudible) {
      entry.planItem = silenceItem;
      entry.audible = silenceAudible;
      entry.state = 'ready';
      this.renderDoneAtMs.set(it.id, Date.now());
      this.deps.onEvent?.('route_bridge_fallback', {
        form: 'silence',
        bridge_id: it.id,
        next_id: it.nextUnitId ?? null,
        mode: 'route',
      });
      return true;
    }
    return false;
  }

  /**
   * The wrap-up's render task. Synthesis goes through the
   * finished-audio seam when the App wired one (the wrap-up
   * keeps the audio finish it always had). Its verdict fires
   * route_wrap_up 'generated'/'failed' — the events the App
   * used to fire at preparation time, now fired when the
   * render actually completes. An adopted wrap-up never runs
   * this and fires neither.
   */
  private async runWrapTask(countedInFlight: boolean): Promise<void> {
    const text = this.plan?.wrapUp?.text ?? null;
    let ok = false;
    if (text) {
      try {
        const serverUrl = this.deps.awaitPreRendered
          ? await this.deps.awaitPreRendered('__wrapup').catch(() => null)
          : null;
        if (serverUrl) {
          this.wrapUpAudioUrl = serverUrl;
        } else {
          const synth = this.deps.synthFinishedUrl ?? this.deps.synthUrl;
          this.wrapUpAudioUrl = await synth(text);
        }
        ok = true;
      } catch {
        ok = false;
      }
    }
    if (countedInFlight) this.renderInFlight -= 1;
    if (ok) {
      this.wrapUpState = 'ready';
      this.wrapUpDoneAtMs = Date.now();
      this.deps.onEvent?.('route_wrap_up', { wrap_up: 'generated' });
    } else {
      this.wrapUpState = 'failed';
      this.deps.onEvent?.('route_wrap_up', { wrap_up: 'failed' });
    }
    this.wrapUpResolve?.(ok);
    this.afterTaskSettle();
  }

  /** The wrap-up's audio, waiting for its render if the closeout arrives first. */
  private async resolveWrapUpUrl(): Promise<string | null> {
    if (this.wrapUpState === 'adopted' || this.wrapUpState === 'ready') return this.wrapUpAudioUrl;
    if (this.wrapUpState === 'pending' && this.wrapUpPromise) {
      // The closeout needs it NOW: if its queue turn hasn't
      // come, start it out of band (the standing closeout
      // always synthesized its line inline at close; this is
      // the same one-off, never a second render — the started
      // flag keeps the queue from repeating it).
      if (!this.wrapTaskStarted) {
        this.wrapTaskStarted = true;
        void this.runWrapTask(false);
      }
      const ok = await this.wrapUpPromise;
      return ok ? this.wrapUpAudioUrl : null;
    }
    return null;
  }

  /** Every task settle funnels here: advance the queue, the gates, and the feed. */
  private afterTaskSettle(): void {
    if (!this.plan) return;
    this.pumpQueue();
    this.checkOpeningSettled();
    if (
      !this.queueDrained &&
      this.renderNextIndex >= this.entries.length &&
      this.renderInFlight === 0 &&
      this.wrapUpState !== 'pending'
    ) {
      this.queueDrained = true;
      this.queueDrainedAtMs = Date.now();
      this.settleOpening(); // an empty opening set drains into its settle
      this.maybeEmptyPlan();
    }
    if (this.wantsBegin && !this.heldStart && !this.begun) this.tryBegin();
    if (this.begun) {
      this.maybeFeed();
      this.maybeExhaust();
    }
    this.notify();
  }

  /** The opening's entry indexes: first preview, first bridge, first story/filler — whichever exist. */
  private openingIndexes(): number[] {
    const found: number[] = [];
    let preview = -1;
    let bridge = -1;
    let story = -1;
    this.entries.forEach((e, i) => {
      if (preview < 0 && e.planItem.kind === 'preview') preview = i;
      if (bridge < 0 && e.planItem.kind === 'bridge') bridge = i;
      if (story < 0 && (e.planItem.kind === 'story' || e.planItem.kind === 'filler')) story = i;
    });
    for (const i of [preview, bridge, story]) {
      if (i >= 0 && !found.includes(i)) found.push(i);
    }
    return found;
  }

  private checkOpeningSettled(): void {
    if (this.openingSettledFlag || !this.plan) return;
    const settled = (s: RenderEntry['state']) => s !== 'pending';
    if (this.openingIndexes().every(i => settled(this.entries[i].state))) this.settleOpening();
  }

  private settleOpening(): void {
    if (this.openingSettledFlag) return;
    this.openingSettledFlag = true;
    this.openingSettledAtMs = Date.now();
    this.openingResolve?.();
  }

  /**
   * Begin the tour at the first ready entry, in plan order:
   * failed/late/dropped prefix pieces are stepped over (a
   * failed preview means the departure story is item 1), and
   * a still-rendering prefix piece holds the begin — the
   * prefix IS the opening, and pieces sound in plan order or
   * not at all. Returns whether the tour began.
   */
  private tryBegin(): boolean {
    if (this.begun || this.closed || this.endedKind !== null || !this.plan) return false;
    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (entry.state === 'failed' || entry.state === 'late' || entry.state === 'dropped') continue;
      if (entry.state === 'pending') return false; // the opening prefix resolves in order, or not yet
      this.player.beginWithItem(entry.audible as AudibleItem);
      this.begun = true;
      this.begunAtMs = Date.now();
      this.lastFeedAtMs = this.begunAtMs;
      this.activityProgress = this.lastProgress;
      this.feedCursor = i + 1;
      this.filePlanStartedOnce();
      this.maybeFeed();
      this.maybeExhaust();
      this.notify();
      return true;
    }
    return false;
  }

  private filePlanStartedOnce(): void {
    if (this.planStartedFiled) return;
    this.planStartedFiled = true;
    this.filePlanStarted();
  }

  /**
   * The departure story's entry — the first story with audio
   * in hand, in plan order (consolidation §2). It keeps the
   * standing item-1 exemption at the feed gate: the preview
   * item holds slot 1 now, but the departure story behind it
   * still begins when the runner reaches it — never held by
   * its release window, never dropped stale at the gate —
   * exactly the treatment slot 1 had when the departure story
   * WAS the first item. Derived, not stored: the gate only
   * ever evaluates a story after every earlier story has
   * resolved (a pending earlier story holds the gate), so the
   * first ready story at evaluation time IS the departure.
   */
  private firstReadyStoryEntry(): RenderEntry | null {
    return this.entries.find(e => e.planItem.kind === 'story' && e.audible !== null) ?? null;
  }

  /**
   * A drained queue with NO audio in hand (all heard at plan
   * time / every render failed): the empty-plan ending, moved
   * verbatim from the standing render pass — the handoff line
   * is still owed, never dead air, never a silent screen. The
   * App treats this as an overrun tail, and the accounting
   * finalizes here (addendum 2): every plan story is unplayed,
   * hence owed.
   */
  private maybeEmptyPlan(): void {
    if (!this.plan || this.closed || this.begun || this.endedKind !== null) return;
    if (this.entries.some(e => e.audible !== null)) return;
    const plan = this.plan;
    this.writeDriveRecord(
      plan.items.filter(it => it.kind === 'story' && it.unit).map(it => it.unit as LibraryUnit),
    );
    // Episode capture (Nov 4, 2026): an empty plan ends here,
    // never reaching close() — its outcome row files from the
    // same branch.
    this.fileEpisodeOutcome('overrun');
    this.heldStart = false;
    this.freeformTailFlag = true;
    this.endedKind = 'overrun';
    this.closeoutDoneFlag = true;
    // Ambient bed: the route tour is over (freeform tail gets
    // NO bed in v1) — fade out and stop with the closeout.
    this.bed?.stop(1500);
    this.notify();
  }

  /**
   * The route_plan_started payload, factored out of
   * filePlanStarted (episode capture, Nov 4, 2026): the
   * capture's plan row embeds this EXACT object, so offline
   * analysis reads the same decisions record telemetry
   * filed — never a reconstruction of it.
   */
  private planStartedPayload(): Record<string, unknown> {
    const plan = this.plan as RoutePlan;
    return {
      destination: plan.destinationName,
      // The plan's item count (render-ahead pipeline, Nov 4,
      // 2026): a plan constant, so this payload is identical
      // whenever it is assembled — at first sound for the
      // telemetry, at opening settle for the capture row that
      // embeds it verbatim. How many pieces had audio in hand
      // at each moment rides the capture rows themselves
      // (items[].rendered at settle, render_results at close).
      items: plan.items.length,
      portals: plan.items.filter(i => i.portal).length,
      budget_sec: plan.budgetSec,
      // Fetch accounting (composer v3.1, commit B): reads
      // spent at departure, unheard candidates put in hand,
      // the thinnest decile, and whether a read ceiling
      // stopped the window while need remained — the field
      // evidence for whether the window fed or starved.
      fetch: plan.fetchStats
        ? {
            reads: plan.fetchStats.reads,
            geo_reads: plan.fetchStats.geoReads,
            portal_reads: plan.fetchStats.portalReads,
            unheard: plan.fetchStats.unheard,
            decile_unheard: plan.fetchStats.decileUnheard,
            decile_min: Math.min(...plan.fetchStats.decileUnheard),
            ceiling_hit: plan.fetchStats.ceilingHit,
            // The member fetch (Nov 4, 2026): the ONE bounded
            // fetch that answered the plan's member seeking —
            // its topic, the reads it spent, and the seatable
            // candidates it returned. Null when the lever
            // never fired on this build.
            member_fetch: plan.fetchStats.memberFetch
              ? {
                  topic: plan.fetchStats.memberFetch.topic,
                  reads: plan.fetchStats.memberFetch.reads,
                  candidates: plan.fetchStats.memberFetch.candidates,
                }
              : null,
          }
        : null,
      // Through-line (differentiator 2): the thread the plan was
      // composed around. Climax (addendum 4 + consolidation
      // §4): how it resolved and its subject — a portal climax
      // carries its distance from the route as well.
      thread: plan.thread
        ? {
            topic: plan.thread.topic,
            members: plan.thread.memberIds,
            // Thread re-anchor (Nov 5, 2026): the thread's
            // anchor class, identity and speakable name, so
            // the capture can read what the episode was
            // actually threaded on.
            label: plan.thread.label ?? plan.thread.topic,
            anchor_kind: plan.thread.anchorKind ?? 'topic',
            anchor_key: plan.thread.anchorKey ?? plan.thread.topic,
          }
        : null,
      climax: {
        mode: plan.climaxMode ?? 'natural',
        subject: plan.climaxSubject ?? null,
        ...(plan.climaxMode === 'portal' ? { distance_km: plan.climaxDistanceKm ?? null } : {}),
      },
      // The priority ladder's decisions record (consolidation
      // §1): which thread and where it came from, the climax
      // placement, and what the preview item carries — so any
      // plan can be audited against the ladder after the fact.
      decisions: {
        // Audience coloring (Nov 5, 2026): the rating the
        // episode composed under — 'standard' (today's
        // composition + Color Puck tissue) or 'family' (the
        // G-rated telling; color never ran). Plans assembled
        // outside a build carry the composer's own field.
        audience: plan.audience ?? 'standard',
        thread: plan.thread
          ? {
              topic: plan.thread.topic,
              source: plan.threadSource ?? 'detected',
              label: plan.thread.label ?? plan.thread.topic,
              anchor_kind: plan.thread.anchorKind ?? 'topic',
              anchor_key: plan.thread.anchorKey ?? plan.thread.topic,
            }
          : null,
        // Thread menu (Nov 5, 2026): what the drive offered,
        // whether the listener chose, and how the final
        // thread was arrived at — the menu record verbatim.
        // Null on plans composed by the legacy blind-pick
        // path (no menu record exists there).
        thread_menu: plan.threadMenu ?? null,
        climax: { mode: plan.climaxMode ?? 'natural', subject: plan.climaxSubject ?? null },
        preview: plan.previewFacts ?? { threadPromised: false, previouslyDrive: false, previouslySubject: false },
        // Composer v3 (commit B): the plan's act structure —
        // per act, story count, class tallies, and whether the
        // act's quality floor fired. (The openers tally retired
        // with the welcome demotion, Nov 4, 2026.)
        acts: plan.actsSummary,
        // Corridor lifetime cap (addendum B): stretches this
        // plan retired at 3 lifetime tellings. Null when the
        // build supplied no telling counts.
        corridor_retired_stretches: plan.corridorRetiredStretches ?? null,
        // Woven seated members (Nov 4, 2026): how many
        // off-route thread members the seating pass placed in
        // the plan's silent gaps, and the thread topic they
        // were seated under. Zero/empty when none seated.
        woven_members: {
          count: plan.wovenMembers?.count ?? 0,
          topics: plan.wovenMembers?.topics ?? [],
        },
        // On This Day (Dec 5, 2026): the composer's date
        // record — the date composed for, how many selectable
        // pool units carried it, the filler seat's unit when
        // shape (a) fired, and the serves named under the
        // loudness policy. Null on plans assembled outside a
        // build (grader worlds).
        on_this_day: plan.onThisDay
          ? {
              date_key: plan.onThisDay.dateKey,
              keyed_today: plan.onThisDay.keyedToday,
              filler_unit_id: plan.onThisDay.fillerUnitId,
              named_unit_ids: plan.onThisDay.namedUnitIds,
            }
          : null,
        // Thread-carried episodes (Nov 4, 2026): the
        // staging's assessment of the guaranteed plan —
        // whether the mode engaged, the geo-anchored
        // coverage fraction that decided it (members
        // excluded), and the member cap seating ran under.
        // Null when the plan never went through the route
        // staging's assessment.
        thread_carried: plan.threadCarried
          ? {
              active: plan.threadCarried.active,
              geo_coverage_fraction: Math.round(plan.threadCarried.geoCoverageFraction * 1000) / 1000,
              member_cap: plan.threadCarried.memberCap,
            }
          : null,
        // Route choice (Nov 5, 2026): the roads this build
        // could have composed on, whether the fork picker
        // showed, and the road it composed on (an index into
        // offered; 0 = the default). Null when the plan
        // carries no route-choice record (grader worlds).
        route_choice: plan.routeChoice
          ? {
              offered: plan.routeChoice.offered.map(o => ({
                description: o.description,
                duration_sec: o.durationSec,
                distance_m: o.distanceMeters,
                route_labels: [...o.routeLabels],
              })),
              picker_shown: plan.routeChoice.pickerShown,
              picked_index: plan.routeChoice.pickedIndex,
            }
          : null,
        // Duo (Slice 9, Nov 17, 2026): the episode's duo
        // state as composed — Earl's word share against the
        // eligible pool, the members he rode, the claims and
        // the (possibly inflated) correction tally. Null when
        // the duo pass never ran on this plan.
        duo: plan.duoState
          ? {
              earl_words: plan.duoState.earlWords,
              eligible_words: plan.duoState.eligibleWords,
              members: plan.duoState.members,
              earl_lines: plan.duoState.earlLines,
              claims: plan.duoState.claims.length,
              corrections: plan.duoState.corrections,
              corrections_as_written: plan.duoState.correctionsAsWritten,
              concessions_used: plan.duoState.concessionsUsed,
            }
          : null,
      },
    };
  }

  private filePlanStarted(): void {
    if (!this.plan) return;
    this.deps.onEvent?.('route_plan_started', this.planStartedPayload());
  }

  /**
   * Episode capture (Nov 4, 2026): the kind='plan' payload,
   * assembled from the runner's own state at OPENING settle —
   * the App calls this once stage()/start() resolves and
   * sends it through backend.captureRouteEpisode. The items
   * are the plan's, fully self-contained (full texts as
   * served — every text exists at plan-fix; only synthesis is
   * pipelined, so nothing textual is missing); an item's
   * `rendered` marks audio in hand at this moment, and the
   * outcome row carries each item's final render verdict.
   * The decisions are planStartedPayload() verbatim. Null
   * when capture is not wired for this runner (episodeIds
   * absent) or no plan was ever handed over.
   */
  episodePlanCapture(context: EpisodeCaptureContext): RouteEpisodePlanPayload | null {
    const plan = this.plan;
    const ids = this.deps.episodeIds;
    if (!plan || !ids) return null;
    const renderedIds = new Set(this.entries.filter(e => e.audible !== null).map(e => e.planItem.id));
    if (this.wrapUpState === 'adopted' || this.wrapUpState === 'ready') renderedIds.add('wrap-up');
    return assemblePlanCapture({
      tourId: ids.tourId,
      buildId: ids.buildId,
      context,
      plan,
      routePlanStarted: this.planStartedPayload(),
      items: assemblePlanItems(plan, renderedIds),
    });
  }

  /**
   * Episode capture (Nov 4, 2026): file the kind='outcome'
   * row, ONCE, from the runner's own accounting — the same
   * lists the drive record and the owed tease are drawn
   * from. Fired from close() (arrival / overrun), from the
   * empty-plan drain of the render queue (an overrun that never
   * reaches close()), and from endTour() (user end, begun or
   * backed out of the card). A failure inside the dep is
   * swallowed: capture never breaks a tour.
   *
   * extraPlayedIds: on an arrival close, the story sounding
   * on the element plays to completion behind the closeout
   * (consolidation §5) — its settle lands after this files,
   * so close() names it played explicitly. On overrun the
   * Player cuts it off mid-flight; it is NOT named.
   */
  private fileEpisodeOutcome(endReason: string, extraPlayedIds: string[] = []): void {
    if (this.episodeOutcomeWritten || !this.plan || !this.deps.onEpisodeOutcome || !this.deps.episodeIds) return;
    this.episodeOutcomeWritten = true;
    try {
      const plan = this.plan;
      const playedIds = [...this.playedOrderIds];
      for (const id of extraPlayedIds) {
        if (!playedIds.includes(id)) playedIds.push(id);
      }
      const playedIdSet = new Set(playedIds);
      const heardUnitIds = plan.items
        .filter(it => it.unit && playedIdSet.has(it.id))
        .map(it => (it.unit as LibraryUnit).id);
      this.deps.onEpisodeOutcome(
        assembleOutcomeCapture(this.deps.episodeIds.tourId, this.deps.episodeIds.buildId, {
          endReason,
          begun: this.begun,
          planItemIds: plan.items.map(it => it.id),
          playedItemIds: playedIds,
          settledUnplayed: this.settledUnplayed,
          droppedStaleItemIds: this.droppedStoryIds,
          dropReasons: this.dropReasonById,
          gateSkippedItemIds: this.gateSkippedItemIds,
          unrenderedItemIds: new Set(
            this.entries.filter(e => e.state === 'failed').map(e => e.planItem.id),
          ),
          lateSkippedItemIds: this.lateSkippedItemIds,
          renderResults: this.renderResults(),
          stallRescues: this.stallRescues,
          commissions: this.commissionsCapture(),
          seamFallbackItemIds: this.entries
            .filter(e => e.planItem.seamFallback && plan.items.some(p => p.id === e.planItem.id))
            .map(e => e.planItem.id),
          queueDrainedMs:
            this.queueDrainedAtMs !== null ? this.queueDrainedAtMs - this.planFixAtMs : null,
          heardUnitIds,
          maxDisplacementM: this.maxDisplacementM,
          maxProgressFraction: this.maxProgress,
          pathLengthM: pathLengthM(plan.path),
          endedAtMs: Date.now(),
        }),
      );
    } catch {
      /* capture is a nicety — never a tour failure */
    }
  }

  /**
   * Episode capture (schema 2): one render verdict per plan
   * item, in plan order, plus the wrap-up pseudo-item last.
   * The 'pre-start'/'ahead' split reads render completion
   * against the tour's begin (or, for a tour that never
   * began, the opening settle — the moment its Start gate
   * flipped). A piece still rendering at close is 'pending':
   * its text is complete in the plan row regardless.
   */
  private renderResults(): CapturedRenderResult[] {
    const mark = this.begunAtMs ?? this.openingSettledAtMs ?? Number.POSITIVE_INFINITY;
    // Indexes are PLAN indexes (drop coherence): a commission's
    // dynamic entry can sit inside this.entries and shift entry
    // positions, but a render verdict's index must always name
    // the item's place in the plan row. Commissions are not
    // plan items — they carry their own records, never a
    // render verdict.
    const planIndexById = new Map((this.plan?.items ?? []).map((it, i) => [it.id, i]));
    const out: CapturedRenderResult[] = [];
    for (const e of this.entries) {
      if (this.commissions.has(e.planItem.id)) continue;
      const index = planIndexById.get(e.planItem.id);
      if (index === undefined) continue;
      let result: CapturedRenderResult['result'];
      if (e.state === 'failed') result = 'failed';
      else if (e.state === 'late') result = 'skipped-late';
      else {
        const doneAt = this.renderDoneAtMs.get(e.planItem.id);
        if (doneAt === undefined) result = 'pending';
        else result = doneAt <= mark ? 'pre-start' : 'ahead';
      }
      out.push({
        index,
        id: e.planItem.id,
        result,
        // A failed duo render names its error in the record
        // (Nov 24, 2026) — the duo_line telemetry event has
        // carried it since Nov 19, but telemetry is a 72-hour
        // window and the episode row is forever.
        ...(result === 'failed'
          ? { error: this.duoRenderErrorById.get(e.planItem.id) ?? null }
          : {}),
      });
    }
    if (this.wrapUpState !== 'none' && this.plan) {
      let result: CapturedRenderResult['result'];
      if (this.wrapUpState === 'adopted') result = 'pre-start';
      else if (this.wrapUpState === 'failed') result = 'failed';
      else if (this.wrapUpState === 'ready') {
        result = (this.wrapUpDoneAtMs ?? Number.POSITIVE_INFINITY) <= mark ? 'pre-start' : 'ahead';
      } else result = 'pending';
      out.push({ index: this.plan.items.length, id: 'wrap-up', result });
    }
    return out;
  }

  /**
   * The anchored-release feed gate. The Player starts whatever
   * sits in its promised FIFO the moment the current item
   * settles, so anything enqueued is effectively RELEASED: the
   * gate therefore keeps the FIFO empty and considers the head
   * entry only —
   *   - an entry already resolved without feeding (render
   *     failed, late-skipped, gate-dropped) is stepped over;
   *   - a bridge whose parent story was dropped stale is
   *     skipped silently (it names ground never heard);
   *   - a bridge/reaction still RENDERING whose moment has
   *     arrived — the stage is empty (the Player holds no
   *     current item: the previous piece settled and this one
   *     is due NOW) — is LATE-SKIPPED (route_render_late +
   *     capture accounting) and the gate moves on: playback
   *     never stalls for tissue. While anything is still
   *     sounding, a rendering head simply waits — its moment
   *     has not come, and the render queue is working on it;
   *   - a geographic story still rendering HOLDS the gate
   *     (stories are load-bearing; only tissue late-skips);
   *   - a geographic story past its expire progress is dropped
   *     stale (story_dropped, reason 'stale-window'); a story
   *     before its release progress HOLDS the gate — the Player
   *     idles on bridges/fillers already played, never on the
   *     story sounded early (the departure story is exempt from
   *     both rules: it opens the drive, behind the preview item
   *     or in slot 1 itself — see firstReadyStoryEntry);
   *   - a READY bridge into a windowed story is judged first
   *     (drop coherence): if the story cannot start before
   *     its window closes at the recent progress rate, the
   *     bridge is NOT fed and the story drops stale at that
   *     moment instead — no dangling lead-in. Either drop
   *     path may commission a re-bridge into the next viable
   *     story (see maybeCommissionRebridge), which then sits
   *     in this same gate as a dynamic tissue entry;
   *   - everything else (bridges, reactions, fillers, portal
   *     stories, woven members — windowless by design, seated
   *     into silence by plan order) feeds.
   * Feeding one entry can empty the FIFO instantly (an idle
   * Player takes it as current), so the loop re-checks.
   */
  private maybeFeed(): void {
    if (!this.plan || this.closed || this.closing || !this.begun) return;
    while (this.feedCursor < this.entries.length) {
      if (this.player.promised.length > 0) return;
      const entry = this.entries[this.feedCursor];
      const it = entry.planItem;
      if (entry.state === 'failed' || entry.state === 'late' || entry.state === 'dropped') {
        this.feedCursor += 1; // resolved in the accounting when it happened
        continue;
      }
      if (it.kind === 'story' && this.droppedStoryIds.has(it.id)) {
        // Marked dropped AHEAD of its head turn (doomed
        // lead-in suppression judged it while its bridge was
        // the head): resolve it here, in the gate's own
        // accounting — the drop itself (telemetry, owed,
        // commission) already happened at the judgment.
        entry.state = 'dropped';
        this.feedCursor += 1;
        this.resolvedCount += 1;
        continue;
      }
      if (
        it.kind === 'bridge' &&
        it.prevUnitId &&
        this.droppedStoryIds.has(it.prevUnitId) &&
        !this.commissions.has(it.id)
      ) {
        entry.state = 'dropped';
        this.feedCursor += 1;
        this.resolvedCount += 1;
        this.gateSkippedItemIds.add(it.id); // episode capture: the outcome row names this drop
        continue;
      }
      if (it.colorForId) {
        // COLOR DEPENDENCY (audience coloring, Nov 5, 2026):
        // a Color Puck piece riffs on the story it follows —
        // if that story dropped stale (either drop path),
        // settled unplayed (a skip, a failed render), the
        // piece dies with it, silently, exactly as a doomed
        // story's lead-in bridge dies. It may sound only
        // once its story has sounded or is sounding now (the
        // one-ahead promise behind a live story is the
        // standing tissue pattern); any other state holds
        // the gate defensively — in serial plan order the
        // story's own entry always resolves first.
        const target = this.entries.find(e => e.planItem.id === it.colorForId);
        const targetDied =
          this.droppedStoryIds.has(it.colorForId) ||
          this.settledUnplayed.has(it.colorForId) ||
          (target !== undefined && target.state === 'failed');
        if (targetDied) {
          entry.state = 'dropped';
          this.feedCursor += 1;
          this.resolvedCount += 1;
          this.gateSkippedItemIds.add(it.id); // episode capture: the outcome row names this drop
          continue;
        }
        const targetSounded = this.playedOrderIds.includes(it.colorForId);
        const targetSounding =
          target?.audible != null && this.player.current?.id === target.audible.id;
        if (!targetSounded && !targetSounding) return; // not yet knowable: hold
      }
      if (it.duoForId) {
        // DUO DEPENDENCY (Slice 9, Nov 17, 2026): an Earl
        // beat hangs on the story it belongs to — if that
        // story dropped stale, settled unplayed, or failed to
        // render, the beat dies with it, silently, exactly as
        // a Color Puck piece dies with its story. It may sound
        // only once its story has sounded or is sounding now;
        // any other state holds the gate defensively — in
        // serial plan order the story's own entry always
        // resolves first. A bridge beat (duoForId naming the
        // bridge it hangs on) rides the same rule against its
        // bridge item.
        const target = this.entries.find(e => e.planItem.id === it.duoForId);
        const targetDied =
          this.droppedStoryIds.has(it.duoForId) ||
          this.settledUnplayed.has(it.duoForId) ||
          (target !== undefined && target.state === 'failed');
        if (targetDied) {
          entry.state = 'dropped';
          this.feedCursor += 1;
          this.resolvedCount += 1;
          this.gateSkippedItemIds.add(it.id); // episode capture: the outcome row names this drop
          continue;
        }
        const targetSounded = this.playedOrderIds.includes(it.duoForId);
        const targetSounding =
          target?.audible != null && this.player.current?.id === target.audible.id;
        if (!targetSounded && !targetSounding) return; // not yet knowable: hold
      }
      if (it.duoPart?.part === 2) {
        // DUO CONTINUATION (Slice 9.5, Nov 18, 2026): part 2
        // is the second half of ONE story, not a story of its
        // own — if its head (part 1, the member's own id)
        // dropped stale, settled unplayed, or failed to
        // render, the tail dies with it, silently, under the
        // same discipline as the duo dependency above. While
        // the head has sounded or is sounding now the tail
        // simply queues behind the turn, in plan order; any
        // other state holds the gate defensively.
        const headId = it.duoPart.memberId;
        const head = this.entries.find(e => e.planItem.id === headId);
        const headDied =
          this.droppedStoryIds.has(headId) ||
          this.settledUnplayed.has(headId) ||
          (head !== undefined && head.state === 'failed');
        if (headDied) {
          entry.state = 'dropped';
          this.feedCursor += 1;
          this.resolvedCount += 1;
          this.gateSkippedItemIds.add(it.id); // episode capture: the outcome row names this drop
          continue;
        }
        const headSounded = this.playedOrderIds.includes(headId);
        const headSounding =
          head?.audible != null && this.player.current?.id === head.audible.id;
        if (!headSounded && !headSounding) return; // not yet knowable: hold
      }
      if (entry.state === 'pending') {
        const isTissue = it.kind === 'bridge' || it.kind === 'reaction' || it.kind === 'preview';
        if (isTissue && this.player.current === null) {
          // Drop coherence grace: a commission can be BORN at
          // a settle boundary (its story dropped as the
          // previous item ended) — the stage is empty at its
          // birth through no fault of its render. While its
          // target story's window is still closed, the stage
          // is idle for the GROUND, not for the render: the
          // commission may render into that wait, like any
          // wait-cover. The moment the window opens — its
          // story's feed moment — the standing late-skip
          // discipline below applies to it unchanged.
          const graceRec = this.commissions.get(it.id);
          if (graceRec && graceRec.state === 'pending') {
            const targetEntry = this.entries[this.feedCursor + 1];
            if (
              targetEntry &&
              targetEntry.planItem.id === graceRec.nextStoryId &&
              targetEntry.planItem.releaseProgress !== undefined &&
              this.lastProgress < targetEntry.planItem.releaseProgress
            ) {
              return; // window-held: the commission may still render into the wait
            }
          }
          // Its moment arrived before its render: skip it and
          // let the story behind it sound. The telemetry
          // carries the queue's state at the skip so the field
          // can judge whether concurrency/lookahead needs
          // tuning (how long since plan-fix, how much work was
          // still ahead of the skipped piece).
          const index = this.feedCursor;
          entry.state = 'late';
          this.feedCursor += 1;
          this.resolvedCount += 1;
          this.lateSkippedItemIds.add(it.id);
          this.deps.onEvent?.('route_render_late', {
            item_id: it.id,
            kind: it.kind,
            index,
            in_flight: this.renderInFlight,
            queued: this.entries.length - this.renderNextIndex,
            ms_since_plan_fix: Date.now() - this.planFixAtMs,
            mode: 'route',
          });
          // Drop coherence: a late-skipped commission is a
          // verdict — its story sounds bridgeless, exactly
          // the floor the mechanism promised. (Its render,
          // when it lands, is discarded by runEntryTask.)
          const rec = this.commissions.get(it.id);
          if (rec && rec.state === 'pending') {
            rec.state = 'late';
            this.deps.onEvent?.('route_rebridge_skipped', {
              reason: 'late',
              commission_id: rec.id,
              dropped_id: rec.forStoryId,
              into_id: rec.nextStoryId,
              via: rec.via,
              mode: 'route',
            });
          }
          continue;
        }
        return; // still rendering and its moment has not come (or it is a story): wait
      }
      if (it.kind === 'silence') {
        // PLANNED SILENCE at the gate (Nov 11, 2026): two
        // disciplines ride on the beat.
        // (1) DEPENDENCY: the beat is its story's held breath —
        // if that story dropped, failed, or settled unplayed,
        // the beat dies silently with it, exactly as a doomed
        // story's lead-in bridge dies. A beat after a story
        // that never sounded is a hole, not a pause.
        const prevId = it.prevUnitId ?? null;
        const prevEntry = prevId
          ? this.entries.find(e => e.planItem.kind === 'story' && e.planItem.id === prevId)
          : undefined;
        if (
          prevId &&
          (this.droppedStoryIds.has(prevId) ||
            this.settledUnplayed.has(prevId) ||
            (prevEntry !== undefined && prevEntry.state === 'failed'))
        ) {
          entry.state = 'dropped';
          this.gateSkippedItemIds.add(it.id);
          this.feedCursor += 1;
          this.resolvedCount += 1;
          continue;
        }
        // (2) PEEK-THROUGH JUDGMENT: the beat sits between a
        // story and its lead-in bridge, which moves the bridge's
        // suppression judgment behind the beat — by the time the
        // beat has sounded, the story it follows is spent and
        // the prediction has lost the bulk it must price. So
        // the bridge directly behind a ready beat is judged
        // HERE, before the beat is promised, with the beat's
        // own seconds priced into the delay. A doomed verdict
        // drops the story and its bridge (the beat itself still
        // sounds — it is the previous story's breath, honestly
        // earned); an unjudged verdict holds the beat under the
        // same lane-3 discipline the bridge itself holds under.
        if (entry.state === 'ready') {
          const nextEntry = this.entries[this.feedCursor + 1];
          if (nextEntry && nextEntry.planItem.kind === 'bridge' && nextEntry.state === 'ready') {
            const target = this.suppressionTarget(nextEntry);
            if (target) {
              const judgment = this.suppressionJudgment(nextEntry.planItem, target, it.durationSec);
              if (judgment.kind === 'unjudged' && this.player.current !== null) {
                return; // held for a sharper judgment, as a bridge would be
              }
              if (judgment.kind === 'doomed') {
                nextEntry.state = 'dropped';
                this.gateSkippedItemIds.add(nextEntry.planItem.id);
                this.resolvedCount += 1;
                const rec = this.commissions.get(nextEntry.planItem.id);
                if (rec && rec.state === 'pending') {
                  rec.state = 'late';
                  this.deps.onEvent?.('route_rebridge_skipped', {
                    reason: 'suppressed',
                    commission_id: rec.id,
                    dropped_id: rec.forStoryId,
                    into_id: rec.nextStoryId,
                    via: rec.via,
                    mode: 'route',
                  });
                }
                this.dropStoryStale(target, 'suppression', judgment.prediction);
              }
            }
          }
        }
      }
      if (it.kind === 'bridge' && entry.state === 'ready') {
        // DOOMED LEAD-IN SUPPRESSION (drop coherence): judge
        // the story this bridge leads into BEFORE the bridge
        // is promised — once promised, it sounds, and a story
        // that cannot start before its window closes would
        // leave it dangling. A doomed story drops stale HERE
        // (the bridge is skipped as its dependent, exactly as
        // the orphan rule treats it), and the re-bridge
        // commission repairs the transition.
        //
        // HOLD WHEN UNJUDGED (field fix lane 3, Nov 5, 2026):
        // phase 1's field drive dropped three stories at the
        // gate and suppression never fired — because the
        // gate's first look at a bridge lands in the gap
        // before the current item's sound-start stamp exists
        // (the Player stamps onSoundStart only after play()
        // resolves) or before a rate sample exists, and the
        // old code read "cannot judge" as "safe": it promised
        // the bridge on the spot, and a promised bridge is
        // never judged again. Now an unjudged bridge HOLDS
        // while anything is sounding — the bridge could not
        // sound before the current item settles either way, so
        // holding costs no playback — and the gate re-judges
        // on every fix and settle with the stamp and rate the
        // moment actually offers. At an empty stage the hold
        // ends: remaining reads 0, the judgment proceeds, and
        // a still-absent rate leaves the standing feed (the
        // gate remains the backstop, as ever).
        const target = this.suppressionTarget(entry);
        if (target) {
          const judgment = this.suppressionJudgment(it, target);
          if (judgment.kind === 'unjudged' && this.player.current !== null) {
            return; // held for a sharper judgment; see above
          }
          const prediction = judgment.kind === 'doomed' ? judgment.prediction : null;
          if (prediction) {
            entry.state = 'dropped';
            this.gateSkippedItemIds.add(it.id);
            this.feedCursor += 1;
            this.resolvedCount += 1;
            // A commission is a bridge like any other at this
            // gate: if ITS story is judged doomed, the repair
            // is suppressed too (its record closes as a skip —
            // authored, never sounded, discarded) and the
            // drop cascades to the next viable story, bounded
            // by the commission cap.
            const rec = this.commissions.get(it.id);
            if (rec && rec.state === 'pending') {
              rec.state = 'late';
              this.deps.onEvent?.('route_rebridge_skipped', {
                reason: 'suppressed',
                commission_id: rec.id,
                dropped_id: rec.forStoryId,
                into_id: rec.nextStoryId,
                via: rec.via,
                mode: 'route',
              });
            }
            this.dropStoryStale(target, 'suppression', prediction);
            continue;
          }
        }
      }
      if (
        it.kind === 'story' &&
        !it.portal &&
        !it.woven &&
        it.duoPart?.part !== 2 &&
        !this.reanchoredIds.has(it.id) &&
        entry !== this.firstReadyStoryEntry()
      ) {
        // (The reanchored exclusion above is the stall
        // rescue's: a re-anchored story's relevance was
        // vouched by the driver's ACTUAL position, and the
        // window discipline — release hold, stale drop, and
        // the late-presence conversion that reads the same
        // progress — stands down for it. The instrument that
        // froze does not get a second vote.)
        // (The duoPart exclusion above is Slice 9.5's: part 2
        // is a SOUNDING story's second half, not a story
        // awaiting its window — its head faced this judgment
        // when it was gated, and a mid-story item is never
        // window-held, late-converted, or stale-dropped. Its
        // own dependency discipline rides the DUO CONTINUATION
        // block above.)
        const release = it.releaseProgress ?? 0;
        const expire = it.expireProgress ?? Number.POSITIVE_INFINITY;
        // Late-presence conversion (field fix F3, Nov 12,
        // 2026): a windowed story the feed reaches deep past
        // its anchor must not sound in the presence register —
        // the Nov 12 SR-52 East corridor item played framed as
        // if the driver were on a segment he had already left.
        // Inside its window but past the late point, the story
        // converts to its woven twin (pre-rendered beside it)
        // or drops silently as late-presence. Exempt: the
        // climax (the payoff is sequence-driven, its ground is
        // the episode's destination-ward arc) and destination-
        // area stories (presence at the destination is still
        // true on arrival). Past expire entirely, the standing
        // stale-window drop below governs, unchanged.
        let converted = false;
        if (
          it.anchorProgress !== undefined &&
          it.releaseProgress !== undefined &&
          it.expireProgress !== undefined &&
          !it.climax &&
          this.lastProgress <= expire &&
          !(this.plan && it.unit && isDestinationArea(it.unit, this.plan.destination))
        ) {
          const lateFraction =
            it.unit && isCorridorAngle(it.unit.angle)
              ? LATE_PRESENCE_FRACTION_CORRIDOR
              : LATE_PRESENCE_FRACTION_POINT;
          const lateThreshold =
            it.anchorProgress + lateFraction * (it.expireProgress - it.anchorProgress);
          if (this.lastProgress > lateThreshold) {
            if (this.tryLateConversion(entry)) {
              converted = true;
            } else {
              this.feedCursor += 1;
              this.resolvedCount += 1;
              this.deps.onEvent?.('route_late_conversion', {
                form: 'drop',
                from_id: it.id,
                subject: it.unit?.placeName ?? it.label,
                at_progress: Math.round(this.lastProgress * 1000) / 1000,
                mode: 'route',
              });
              this.dropStoryStale(entry, 'gate', undefined, 'late-presence');
              continue;
            }
          }
        }
        if (!converted) {
          if (this.lastProgress > expire) {
            this.feedCursor += 1;
            this.resolvedCount += 1;
            this.dropStoryStale(entry, 'gate');
            continue;
          }
          if (this.lastProgress < release) return; // window not open yet: wait for the ground
        }
      }
      this.player.enqueuePromised(entry.audible as AudibleItem);
      this.feedCursor += 1;
      // Stall rescue bookkeeping: a feed is stage activity —
      // the silence clock restarts from here.
      this.lastFeedAtMs = Date.now();
      this.activityProgress = this.lastProgress;
    }
    this.maybeExhaust();
  }

  /** Plan exhaustion, evaluated only once the render queue has drained (pieces still rendering are not yet countable). */
  private maybeExhaust(): void {
    if (!this.queueDrained || this.closed) return;
    if (this.resolvedCount < this.entries.length) return;
    if (this.arrivedFlag) {
      void this.close('arrival-signoff');
    } else {
      void this.close('overrun');
    }
  }

  /**
   * STALL RESCUE (Nov 24, 2026 — the Safari Park field
   * drive). The failure this answers: the episode played its
   * opening and the SR-52 corridor story, the I-5 corridor
   * item stale-windowed, and the next item — the I-15
   * Through Rancho Bernardo corridor story, rendered and
   * positionally ahead of the driver — never released,
   * because the runner's progress is a projection onto the
   * COMPOSED path and the driver had diverged from that path
   * (progress froze at 0.175 of 47,955 m while he drove on).
   * The gate waited honestly by its own lights; exhaustion
   * never declared because the held entry never resolved;
   * the driver got two planned silences and one rebridge in
   * four minutes and abandoned the session.
   *
   * The conviction shape, all of it required:
   *   - the tour has begun, is not closing/closed/arrived,
   *     and the USER pause flag does not stand (a user pause
   *     is a command — never overridden). A GUARD pause
   *     deliberately does NOT stand the watch down: the
   *     guard latches when the driver leaves the corridor
   *     and lifts only when he returns, so a permanent
   *     divergence presents exactly as a guard pause that
   *     never lifts — the field failure's other half. What
   *     separates a detour being waited out from a
   *     divergence is the movement test below: a driver
   *     waiting out a detour either returns (the guard
   *     lifts, the episode resumes, no conviction) or stops
   *     moving (no conviction); a driver who keeps driving
   *     away from the path convicts;
   *   - no Q&A or suggestion answer is in flight (their gaps
   *     are spoken seams, not stalls);
   *   - the stage is EMPTY — nothing promised, and nothing
   *     SOUNDING: no current item, or a current item the
   *     GUARD has frozen (a guard-paused current is not a
   *     sounding stage — the guard paused it mid-item and
   *     only the driver's return or this rescue will ever
   *     move it; the rescue lifts the guard first, so the
   *     frozen item finishes before the rescued feed sounds
   *     and nothing is ever cut). Anything genuinely
   *     sounding or queued is the episode working, however
   *     slowly;
   *   - the stage has been empty for the silence bound (see
   *     STALL_SILENCE_MS; the shorter off-path bound when the
   *     driver is beyond STALL_OFF_PATH_M of the path);
   *   - the driver is MOVING: net displacement across the
   *     silence window clears STALL_MOVING_NET_M on fresh
   *     fixes — a parked car waiting out a window is not a
   *     stall, and GPS wander cannot fake the net;
   *   - and, when the driver is still near the path, the
   *     progress reading has FROZEN since the stage emptied
   *     (on-path and advancing, the gate's wait is honest and
   *     the window will open; off-path, the reading is
   *     meaningless and the freeze test stands down).
   * Evaluated on every position fix and every settle — the
   * two moments new evidence exists.
   */
  private maybeStallRescue(): void {
    if (!this.plan || !this.begun || this.closed || this.closing || this.arrivedFlag) return;
    if (this.userPausedFlag) return;
    if (this.qaPhase !== 'idle' || this.suggestionPhase !== 'idle') return;
    if (this.player.promised.length > 0) return;
    if (this.player.current !== null && !this.guardPausedFlag) return;
    if (this.feedCursor >= this.entries.length) return;
    const nowMs = Date.now();
    const activityAt = Math.max(this.lastFeedAtMs, this.lastSettleAtMs, this.begunAtMs ?? 0);
    if (activityAt <= 0) return;
    const silenceMs = nowMs - activityAt;
    const tuning = this.deps.stallTuning ?? {};
    const distToPath =
      this.lastFixPos && this.plan ? distanceToPathM(this.lastFixPos, this.plan.path) : Number.POSITIVE_INFINITY;
    const offPath = distToPath > (tuning.offPathM ?? STALL_OFF_PATH_M);
    const threshold = offPath
      ? (tuning.offPathSilenceMs ?? STALL_OFF_PATH_SILENCE_MS)
      : (tuning.silenceMs ?? STALL_SILENCE_MS);
    if (silenceMs < threshold) return;
    if (!offPath && this.lastProgress - this.activityProgress > STALL_PROGRESS_EPSILON) return;
    if (!this.movingDuring(activityAt, nowMs, tuning.movingNetM ?? STALL_MOVING_NET_M)) return;
    this.rescueStall(nowMs, silenceMs, distToPath);
  }

  /**
   * Movement evidence for the stall conviction: net
   * displacement between the first fix at or after the
   * silence began and the latest fix, on fixes still fresh.
   * Net, not summed — a stationary phone's GPS random-walk
   * sums to hundreds of metres over a minute and nets to
   * almost nothing.
   */
  private movingDuring(sinceMs: number, nowMs: number, netM: number): boolean {
    const fixes = this.recentFixes.filter(f => f.atMs >= sinceMs);
    if (fixes.length < 2) return false;
    const last = fixes[fixes.length - 1];
    if (nowMs - last.atMs > 15_000) return false; // the evidence must still be warm
    return haversineM(fixes[0], last) >= netM;
  }

  /**
   * The rescue, in the ruled order:
   *   (a) RE-ANCHOR — the next READY story ahead of the feed
   *       cursor whose anchor is positionally relevant to
   *       the driver's ACTUAL position (within the re-anchor
   *       radius) is released: everything unresolved between
   *       the cursor and it is stepped over (stories dropped
   *       'stall-bypassed', their tissue with them — the
   *       story sounds bridgeless, the standing floor), the
   *       story is marked re-anchored so the gate's window
   *       discipline stands down for it, and the gate feeds
   *       it in plan order from there. A ready re-bridge
   *       commission INTO the rescued story is kept — it
   *       speaks true facts from the last sounded story, and
   *       losing it would tear the seam the commission exists
   *       to repair. A duo part-2 is never a target: it
   *       cannot sound without its head.
   *   (b) EXHAUSTION — nothing ahead is positionally
   *       relevant: every remaining entry resolves as dropped
   *       ('stall-exhausted' for stories) and the standing
   *       exhaustion path closes the tour as an overrun —
   *       the handoff line and the freeform tail, the
   *       doctrine's own answer to a plan that cannot play.
   * Either way the rescue files route_stall_rescue and rides
   * the outcome's stall_rescues. A rescue never touches the
   * Player's current or promised items (the conviction
   * requires an empty stage), never resurrects a resolved
   * entry, and re-arms the silence clock: if the rescued
   * story settles into another frozen hold, a later rescue
   * may fire again on a fresh silence.
   */
  private rescueStall(nowMs: number, silenceMs: number, distToPath: number): void {
    const plan = this.plan;
    if (!plan || !this.lastFixPos) return;
    // A standing guard pause is the wedge's other half: it
    // latched when the driver left the corridor and lifts
    // only on return. The rescue has judged the divergence
    // permanent, so it voids the guard's wait the way an
    // explicit Resume does — override set (the guard re-arms
    // on the next corridor return, per onPosition), flag
    // cleared, player resumed — and the re-anchored feed
    // sounds onto the ground the driver is actually on. On
    // the exhaustion path the same lift lets the closeout
    // proceed unheld. The record carries the fact: most real
    // stalls will present guard-paused.
    const guardWasPaused = this.guardPausedFlag;
    if (this.guardPausedFlag) {
      this.guardOverridden = true;
      this.guardPausedFlag = false;
      this.player.resumeByUser();
    }
    const radius = this.deps.stallTuning?.reanchorRadiusM ?? STALL_REANCHOR_RADIUS_M;
    let targetIdx = -1;
    for (let i = this.feedCursor; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.state !== 'ready' || !e.audible) continue;
      const it = e.planItem;
      if (it.kind !== 'story' || !it.unit) continue;
      if (it.duoPart?.part === 2) continue;
      if (this.droppedStoryIds.has(it.id)) continue;
      if (haversineM(this.lastFixPos, { lat: it.unit.lat, lng: it.unit.lng }) <= radius) {
        targetIdx = i;
        break;
      }
    }
    const base = {
      silence_ms: Math.round(silenceMs),
      distance_to_path_m: Math.round(distToPath),
      progress: Math.round(this.lastProgress * 1000) / 1000,
      guard_paused: guardWasPaused,
    };
    if (targetIdx >= 0) {
      const target = this.entries[targetIdx].planItem;
      // Keep a ready commission into the target: the feed
      // resumes at the commission, not the story.
      let feedIdx = targetIdx;
      if (targetIdx > this.feedCursor) {
        const prev = this.entries[targetIdx - 1];
        const rec = this.commissions.get(prev.planItem.id);
        if (rec && rec.state === 'pending' && rec.nextStoryId === target.id && prev.state === 'ready') {
          feedIdx = targetIdx - 1;
        }
      }
      const skipped: string[] = [];
      for (let i = this.feedCursor; i < feedIdx; i++) {
        this.bypassEntry(this.entries[i], 'stall-bypassed', skipped);
      }
      this.reanchoredIds.add(target.id);
      this.feedCursor = feedIdx;
      const record: CapturedStallRescue = {
        action: 'reanchor',
        item_id: target.id,
        skipped_item_ids: skipped,
        ...base,
      };
      this.stallRescues.push(record);
      this.deps.onEvent?.('route_stall_rescue', { ...record, mode: 'route' });
      // Re-arm the clock at the rescue itself: if the gate
      // somehow does not feed (a dependency hold upstream of
      // the target), the next conviction needs a fresh
      // silence, not an immediate re-fire.
      this.lastFeedAtMs = nowMs;
      this.activityProgress = this.lastProgress;
      this.maybeFeed();
      return;
    }
    const skipped: string[] = [];
    for (let i = this.feedCursor; i < this.entries.length; i++) {
      this.bypassEntry(this.entries[i], 'stall-exhausted', skipped);
    }
    this.feedCursor = this.entries.length;
    const record: CapturedStallRescue = {
      action: 'exhausted',
      item_id: null,
      skipped_item_ids: skipped,
      ...base,
    };
    this.stallRescues.push(record);
    this.deps.onEvent?.('route_stall_rescue', { ...record, mode: 'route' });
    this.maybeExhaust();
  }

  /**
   * Resolve one entry without sounding, under the stall
   * rescue's accounting: stories join the dropped set under
   * the rescue's reason (their dependents die by the
   * standing gate rules when the cursor reaches them — most
   * are in the bypass range themselves); tissue joins the
   * gate-skipped set, exactly as an orphaned bridge does;
   * a pending commission closes as late (its story sounds
   * bridgeless — or, on the exhaustion path, not at all).
   * Already-resolved entries are untouched: a rescue never
   * resurrects, and never double-counts.
   */
  private bypassEntry(entry: RenderEntry, storyReason: string, skipped: string[]): void {
    if (entry.state === 'failed' || entry.state === 'late' || entry.state === 'dropped') return;
    entry.state = 'dropped';
    this.resolvedCount += 1;
    skipped.push(entry.planItem.id);
    if (entry.planItem.kind === 'story') {
      this.droppedStoryIds.add(entry.planItem.id);
      this.dropReasonById.set(entry.planItem.id, storyReason);
    } else {
      this.gateSkippedItemIds.add(entry.planItem.id);
    }
    const rec = this.commissions.get(entry.planItem.id);
    if (rec && rec.state === 'pending') rec.state = 'late';
  }

  /**
   * The suppression judgment's rate: the most recent progress
   * interval (the last two GPS fixes), per second. Null = no
   * usable sample: fewer than two fixes, a non-positive
   * interval (a stationary driver's last interval is zero —
   * endangering nothing — and GPS jitter can read backwards),
   * a DISCONTINUOUS interval (one step larger than
   * SUPPRESSION_MAX_INTERVAL_PROGRESS — a jump, not a
   * speed), or a sample too old to describe the current
   * drive.
   */
  private suppressionRatePerSec(nowMs: number): number | null {
    if (this.prevProgressAt <= 0 || this.lastProgressAt <= this.prevProgressAt) return null;
    if (nowMs - this.lastProgressAt > SUPPRESSION_RATE_FRESH_MS) return null;
    const advanced = this.lastProgress - this.prevProgress;
    if (advanced > SUPPRESSION_MAX_INTERVAL_PROGRESS) return null;
    const dtSec = (this.lastProgressAt - this.prevProgressAt) / 1000;
    const rate = advanced / dtSec;
    return Number.isFinite(rate) && rate > 0 ? rate : null;
  }

  /**
   * Seconds until the Player's current item finishes: 0 when
   * the stage is empty; null when something is current but
   * its remaining time cannot be known confidently — not
   * actually sounding (paused: audio time is frozen and no
   * judgment is made on a frozen clock), or the sound-start
   * stamp names another item.
   */
  private currentRemainingSec(): number | null {
    const current = this.player.current;
    if (current === null) return 0;
    if (!this.player.isPlaying()) return null;
    const stamp = this.soundStartStamp;
    if (!stamp || stamp.audibleId !== current.id) return null;
    const elapsedSec = (Date.now() - stamp.atMs) / 1000;
    return Math.max(0, current.durationSec - elapsedSec);
  }

  /**
   * The doom judgment for a bridge's story (field fix lane
   * 3): three outcomes, kept distinct because the field
   * taught them apart —
   *   'doomed'   — a confident prediction (fresh rate, known
   *                remaining): the driver's progress at the
   *                story's earliest possible start — bounded
   *                below by physics: the current item's
   *                remaining time, then this bridge, then the
   *                breath — is past its expire progress. The
   *                story cannot start inside its window; its
   *                lead-in is a promise the episode cannot
   *                keep.
   *   'safe'     — the same confident judgment, answered no.
   *   'unjudged' — the judgment cannot be made: paused, no
   *                usable rate sample, or the current item's
   *                remaining time is unknowable yet (its
   *                sound-start stamp has not landed). The
   *                caller holds the bridge for a later,
   *                sharper judgment rather than promising it
   *                blind (see maybeFeed) — and every outcome
   *                is recorded in suppressionNotes, so a gate
   *                drop can carry how close suppression came
   *                and why it did not fire.
   */
  private suppressionJudgment(
    bridge: PlanItem,
    target: RenderEntry,
    extraDelaySec = 0,
  ):
    | { kind: 'doomed'; prediction: SuppressionPrediction }
    | { kind: 'safe' }
    | { kind: 'unjudged'; reason: 'no_rate' | 'no_remaining' | 'paused' } {
    const expire = target.planItem.expireProgress;
    if (expire === undefined || !Number.isFinite(expire)) return { kind: 'safe' };
    const note = (
      reason: 'judged_not_doomed' | 'no_rate' | 'no_remaining' | 'paused',
      predictedStartProgress: number | null,
      ratePerSec: number | null,
    ): void => {
      // A landed judgment is strictly better evidence than a
      // later shrug: once a story has been judged NOT doomed
      // (with its margin), an unjudged pass — the stamp gap
      // at a settle boundary, say — never overwrites it. The
      // near-miss record keeps the sharpest thing known.
      const prior = this.suppressionNotes.get(target.planItem.id);
      if (reason !== 'judged_not_doomed' && prior?.reason === 'judged_not_doomed') return;
      this.suppressionNotes.set(target.planItem.id, {
        reason,
        predictedStartProgress,
        expireProgress: expire,
        ratePerSec,
      });
    };
    if (this.userPausedFlag || this.guardPausedFlag) {
      note('paused', null, null);
      return { kind: 'unjudged', reason: 'paused' };
    }
    const rate = this.suppressionRatePerSec(Date.now());
    if (rate === null) {
      note('no_rate', null, null);
      return { kind: 'unjudged', reason: 'no_rate' };
    }
    const remaining = this.currentRemainingSec();
    if (remaining === null) {
      note('no_remaining', null, rate);
      return { kind: 'unjudged', reason: 'no_remaining' };
    }
    // extraDelaySec: composed items seated BETWEEN the current
    // item and this bridge (a planned-silence beat) honestly
    // delay the story's earliest start — the peek-through
    // judgment at a silence seat prices them in.
    const delaySec = remaining + extraDelaySec + bridge.durationSec + ROUTE_BREATH_MS / 1000;
    const predictedStartProgress = this.lastProgress + rate * delaySec;
    // Promise discipline (field fix F2c, Nov 12, 2026): the
    // judgment is made against expire MINUS a safety margin.
    // A bridge is a promise; a story predicted to start
    // inside its window's final seconds is a story whose
    // lead-in must not have spoken its name — the Nov 12
    // Kate Sessions drop came AFTER its bridge had played,
    // on a judgment (if any) priced to the window's edge.
    // Judged inside the margin = doomed for lead-in purposes:
    // the bridge is suppressed and the story marked for the
    // gate, exactly like an overrun prediction.
    const marginProgress = rate * SUPPRESSION_SAFETY_SEC;
    if (predictedStartProgress <= expire - marginProgress) {
      note('judged_not_doomed', predictedStartProgress, rate);
      return { kind: 'safe' };
    }
    return {
      kind: 'doomed',
      prediction: { ratePerSec: rate, delaySec, predictedStartProgress, expireProgress: expire },
    };
  }

  /**
   * The story a bridge leads into, when suppression may
   * judge it at all: a windowed geographic story (portal /
   * woven / portal-climax stories are windowless and never
   * drop stale), still ahead of the feed and unresolved,
   * and NOT the departure story — the departure is exempt
   * from stale rules everywhere (it opens the drive), under
   * both derivations of that exemption (plan order, and the
   * gate's first-ready rule).
   */
  private suppressionTarget(bridgeEntry: RenderEntry): RenderEntry | null {
    const nextUnitId = bridgeEntry.planItem.nextUnitId;
    if (!nextUnitId) return null;
    const idx = this.entries.findIndex(e => e.planItem.kind === 'story' && e.planItem.id === nextUnitId);
    if (idx < 0 || idx <= this.feedCursor) return null; // not ahead of the feed: already passed the gate
    const entry = this.entries[idx];
    const it = entry.planItem;
    if (it.portal || it.woven || it.portalClimax) return null;
    if (entry.state === 'failed' || entry.state === 'late' || entry.state === 'dropped') return null;
    if (this.droppedStoryIds.has(it.id)) return null;
    if (this.reanchoredIds.has(it.id)) return null; // stall rescue: suppression judges by the frozen instrument — it does not sit on a re-anchored story
    if (entry === this.entries.find(e => e.planItem.kind === 'story')) return null; // the departure, by plan order
    if (entry === this.firstReadyStoryEntry()) return null; // the departure, by the gate's derivation
    return entry;
  }

  /**
   * The one stale-drop path (drop coherence): the story is
   * marked and telemetered exactly as the gate has always
   * telemetered it, then handed to the re-bridge commission.
   * The caller owns the entry's cursor/resolved accounting:
   * the gate resolves a head entry in place, while
   * suppression marks a story ahead of its turn and the
   * gate's step-over resolves it when the cursor arrives.
   */
  /**
   * Late-presence conversion (field fix F3): swap a late
   * story's entry to its woven twin — synchronously, from
   * the audible rendered beside the original at fix time.
   * The twin must be unheard in this episode's accounting:
   * not already sounded, not dropped, and not seated as its
   * own plan item elsewhere (a member twin sounds on its own
   * terms). Returns false when no honest conversion exists —
   * the caller drops the story rather than play it late.
   */
  private tryLateConversion(entry: RenderEntry): boolean {
    const it = entry.planItem;
    const twin = it.lateTwin;
    if (!twin || !entry.lateAudible) return false;
    if (this.playedStoryIds.has(twin.id) || this.droppedStoryIds.has(twin.id)) return false;
    if (this.entries.some(e => e !== entry && e.planItem.id === twin.id)) return false;
    entry.planItem = {
      ...it,
      unit: twin,
      label: twin.placeName,
      durationSec: twin.durationSec,
      releaseProgress: undefined,
      expireProgress: undefined,
      lateConvertedFrom: it.id,
    };
    entry.audible = entry.lateAudible;
    this.deps.onEvent?.('route_late_conversion', {
      form: 'twin',
      from_id: it.id,
      to_id: twin.id,
      subject: twin.placeName,
      at_progress: Math.round(this.lastProgress * 1000) / 1000,
      mode: 'route',
    });
    return true;
  }

  private dropStoryStale(
    storyEntry: RenderEntry,
    via: 'suppression' | 'gate',
    prediction?: SuppressionPrediction,
    reason = 'stale-window',
  ): void {
    const it = storyEntry.planItem;
    this.droppedStoryIds.add(it.id);
    if (reason !== 'stale-window') this.dropReasonById.set(it.id, reason);
    // The suppression near-miss record (field fix lane 3):
    // every drop carries how suppression stood toward this
    // story — the fired prediction, the last judgment's
    // margin when it judged and stood down, or the reason no
    // judgment ever landed — so the next field drive can
    // answer what the first one could not.
    const r3 = (x: number) => Math.round(x * 1000) / 1000;
    const r4 = (x: number) => Math.round(x * 10000) / 10000;
    const note = this.suppressionNotes.get(it.id);
    const suppression =
      via === 'suppression' && prediction
        ? {
            fired: true,
            predicted_start_progress: r3(prediction.predictedStartProgress),
            expire_progress: r3(prediction.expireProgress),
            progress_rate_per_sec: r4(prediction.ratePerSec),
          }
        : note
          ? {
              fired: false,
              reason_not_fired: note.reason,
              predicted_start_progress: note.predictedStartProgress !== null ? r3(note.predictedStartProgress) : null,
              expire_progress: r3(note.expireProgress),
              progress_rate_per_sec: note.ratePerSec !== null ? r4(note.ratePerSec) : null,
              margin_progress:
                note.predictedStartProgress !== null ? r3(note.expireProgress - note.predictedStartProgress) : null,
            }
          : { fired: false, reason_not_fired: 'not_judged' };
    this.deps.onEvent?.('story_dropped', {
      subject: it.unit?.placeName ?? it.label,
      reason,
      suppression,
      mode: 'route',
    });
    this.maybeCommissionRebridge(it, via, prediction);
  }

  /**
   * The story a re-bridge speaks FROM: the story sounding on
   * the element right now (it is what the listener is
   * hearing); else the most recent story that sounded; else
   * the departure story — a drop before anything sounded
   * takes the departure/preview context as its origin. Null
   * only on a story-less plan, which cannot drop.
   */
  private prevStoryEntry(): RenderEntry | null {
    const current = this.player.current;
    if (current) {
      const sounding = this.entries.find(
        e => e.audible !== null && e.audible.id === current.id && e.planItem.kind === 'story',
      );
      if (sounding) return sounding;
    }
    if (this.lastSoundedStoryId) {
      const sounded = this.entries.find(e => e.planItem.id === this.lastSoundedStoryId);
      if (sounded) return sounded;
    }
    return this.entries.find(e => e.planItem.kind === 'story') ?? null;
  }

  /**
   * RE-BRIDGE COMMISSION (drop coherence): after a stale
   * drop, author ONE replacement bridge from the last story
   * that actually sounded into the next viable story,
   * through the narration seam, true facts only — the
   * context is assembled by routeMode.buildBridgeContext
   * from the plan's real facts exactly as the composer
   * assembles it (thread; callbacks among SOUNDED stories
   * only; the honest hop framings for portal/woven targets),
   * under the climax discipline: a dropped climax earns no
   * fabricated payoff (any re-bridge past it is a plain mid
   * bridge, promiseMade false), while a re-bridge INTO an
   * intact climax keeps the payoff treatment the composer
   * would have given that pair. The commission rides the
   * render queue as a dynamic tissue entry immediately
   * before its story; the feed gate then treats it like any
   * bridge — it sounds if ready when its moment comes,
   * late-skips if not, and its story never waits for it.
   */
  private maybeCommissionRebridge(
    dropped: PlanItem,
    via: 'suppression' | 'gate',
    prediction?: SuppressionPrediction,
  ): void {
    const plan = this.plan;
    if (!plan || this.closed || this.closing) return;
    const droppedIdx = this.entries.findIndex(e => e.planItem === dropped);
    if (droppedIdx < 0) return;
    // The next viable story: ahead, unresolved, undropped.
    let cEntry: RenderEntry | null = null;
    for (let i = droppedIdx + 1; i < this.entries.length; i++) {
      const e = this.entries[i];
      if (e.planItem.kind !== 'story' || !e.planItem.unit) continue;
      if (e.state === 'failed' || e.state === 'late' || e.state === 'dropped') continue;
      if (this.droppedStoryIds.has(e.planItem.id)) continue;
      cEntry = e;
      break;
    }
    if (!cEntry) return; // nothing ahead to repair toward — the owed closeout carries the drop
    const next = cEntry.planItem;
    const nextUnit = next.unit as LibraryUnit;
    // One live commission per target story.
    if (this.commissionList.some(r => r.nextStoryId === next.id && r.state === 'pending')) return;
    const firedCount = this.commissionList.filter(r => r.state !== 'cap').length;
    if (firedCount >= REBRIDGE_MAX_PER_TOUR) {
      const rec: CommissionRecord = {
        id: `rebridge-cap:${dropped.id}`,
        forStoryId: dropped.id,
        prevStoryId: null,
        nextStoryId: next.id,
        via,
        text: null,
        state: 'cap',
      };
      this.commissionList.push(rec);
      this.deps.onEvent?.('route_rebridge_skipped', {
        reason: 'cap',
        commission_id: rec.id,
        dropped_id: dropped.id,
        into_id: next.id,
        via,
        commissions_used: firedCount,
        mode: 'route',
      });
      return;
    }
    const prevEntry = this.prevStoryEntry();
    const prevUnit = prevEntry?.planItem.unit ?? null;
    if (!prevUnit) return; // a story-less plan cannot drop; defensive
    // Callbacks may name only stories the listener has
    // actually heard: sounded stories, plus the prev story
    // itself (it is sounding now, or is the departure
    // context). In plan order, prev last.
    const earlierUnits: LibraryUnit[] = [];
    for (const e of this.entries) {
      const u = e.planItem.unit;
      if (e.planItem.kind !== 'story' || !u) continue;
      if ((this.playedStoryIds.has(u.id) || e === prevEntry) && !earlierUnits.some(x => x.id === u.id)) {
        earlierUnits.push(u);
      }
    }
    if (!earlierUnits.some(u => u.id === prevUnit.id)) earlierUnits.push(prevUnit);
    const droppedIsClimax = dropped.climax === true || dropped.portalClimax === true;
    const nextIsClimax = plan.climaxUnitId !== null && nextUnit.id === plan.climaxUnitId;
    const isClimaxBridge = nextIsClimax && !droppedIsClimax;
    const lastStory = [...this.entries].reverse().find(e => e.planItem.kind === 'story');
    const context: BridgeContext = buildBridgeContext({
      earlier: earlierUnits,
      prev: prevUnit,
      next: nextUnit,
      thread: plan.thread,
      isClimaxBridge,
      climaxLast: isClimaxBridge && lastStory === cEntry,
      promiseMade: isClimaxBridge && plan.previewFacts !== null,
      offRoute: next.portalClimax === true,
      nextWoven: next.woven === true && !nextIsClimax,
      audience: plan.audience,
      kidsInCar: this.deps.kidsInCar === true,
      // Authored arc (stage C): a commission into the
      // arc's turn/payoff carries the premise-callback
      // obligation — but only when the premise actually
      // SOUNDED (callbacks name heard stories only; a
      // dropped premise is never called back).
      arcBeat:
        plan.arcBeats &&
        (this.playedStoryIds.has(plan.arcBeats.premiseUnitId) ||
          earlierUnits.some(u => u.id === plan.arcBeats!.premiseUnitId))
          ? (next.versionOf ?? next.id) === plan.arcBeats.turnUnitId
            ? ('turn' as const)
            : (next.versionOf ?? next.id) === plan.arcBeats.payoffUnitId
              ? ('payoff' as const)
              : undefined
          : undefined,
      premiseSubject: plan.arcBeats?.premiseSubject ?? null,
    });
    if (next.portal === true && context.role === 'mid') {
      // A portal hop's composed bridge names the connection
      // topic that earned the hop — data the runner does not
      // carry. The honest no-proximity framing the seam
      // already owns (the woven range) is the truthful
      // substitute: the story is not on this road, and the
      // bridge must not pretend the ground ahead holds it.
      context.wovenSubject = nextUnit.placeName;
    }
    // Promise discipline (field fix F2c, Nov 12, 2026): a
    // commission NAMES its target only when the target is
    // committed at authoring time — predicted to start inside
    // its window with the standing safety margin. The Nov 12
    // episode's commissions announced two houses by name
    // ("just ahead is Anna Vickers House…") whose stories
    // then dropped: a repair bridge is a promise like any
    // other. When the window is tight — or unjudgeable AND
    // nearly spent — the commission authors non-committal
    // (anchor on the current place, quiet handoff), so if
    // the story drops, nothing was ever promised.
    if (
      next.releaseProgress !== undefined &&
      next.expireProgress !== undefined &&
      !next.woven &&
      !next.portal &&
      !next.portalClimax
    ) {
      const rate = this.suppressionRatePerSec(Date.now());
      const remaining = this.currentRemainingSec();
      let uncommitted: boolean;
      if (rate !== null && remaining !== null) {
        const predictedStart =
          this.lastProgress + rate * (remaining + REBRIDGE_PREDICTION_SEC + ROUTE_BREATH_MS / 1000);
        uncommitted = predictedStart > next.expireProgress - rate * SUPPRESSION_SAFETY_SEC;
      } else {
        uncommitted =
          next.expireProgress - this.lastProgress < SUPPRESSION_MAX_INTERVAL_PROGRESS;
      }
      if (uncommitted) context.nextUncommitted = true;
    }
    // Honest length, capped (field fix lanes 1/1b): the
    // commission is authored through the seam with the
    // EPISODE's bridge ledger — seeded once from the plan's
    // composed bridge texts and extended by every commission
    // since — so it cannot repeat an opening, a bank line, or
    // the thread callout the episode already spent; and it is
    // hard-capped at REBRIDGE_MAX_CHARS, a transition's size,
    // whatever the wait ahead of it. (The elastic target it
    // used to compose toward is gone: a commission that fills
    // time eats its own story's window.)
    if (!this.bridgeLedger) {
      this.bridgeLedger = bridgeEpisodeStateFromTexts(
        plan.items.filter(i => i.kind === 'bridge' && typeof i.text === 'string').map(i => i.text as string),
      );
    }
    const text = bridgeTextFor(prevUnit, nextUnit, {
      context,
      episode: this.bridgeLedger,
      maxChars: REBRIDGE_MAX_CHARS,
      commission: true,
    });
    const id = `rebridge:${dropped.id}>${next.id}`;
    const item: PlanItem = {
      kind: 'bridge',
      id,
      label: `Bridge — ${prevUnit.placeName} to ${nextUnit.placeName}`,
      durationSec: spokenSecEstimate(text),
      prevUnitId: prevUnit.id,
      nextUnitId: nextUnit.id,
      text,
      ready: true,
      targetDurationSec: spokenSecEstimate(text),
    };
    const entry: RenderEntry = { planItem: item, audible: null, state: 'pending' };
    const rec: CommissionRecord = {
      id,
      forStoryId: dropped.id,
      prevStoryId: prevUnit.id,
      nextStoryId: next.id,
      via,
      text,
      state: 'pending',
    };
    this.commissions.set(id, rec);
    this.commissionList.push(rec);
    // Enter the render queue at the target story's
    // incoming-bridge position. If the queue's start
    // frontier has already passed that position (the common
    // case — renders run ahead of the feed), start the entry
    // out of band, counted in flight exactly like the
    // wrap-up's closeout start; otherwise the pump reaches
    // it in plan order.
    const at = this.entries.indexOf(cEntry);
    const behindFrontier = at < this.renderNextIndex;
    this.entries.splice(at, 0, entry);
    if (behindFrontier) this.renderNextIndex += 1;
    this.deps.onEvent?.('route_rebridge_fired', {
      commission_id: id,
      dropped_id: dropped.id,
      into_id: next.id,
      prev_id: prevUnit.id,
      via,
      commissions_used: firedCount + 1,
      ...(prediction
        ? {
            predicted_start_progress: Math.round(prediction.predictedStartProgress * 1000) / 1000,
            expire_progress: Math.round(prediction.expireProgress * 1000) / 1000,
            progress_rate_per_sec: Math.round(prediction.ratePerSec * 10000) / 10000,
          }
        : {}),
      mode: 'route',
    });
    if (behindFrontier) {
      this.renderInFlight += 1;
      void this.runEntryTask(entry);
    } else {
      this.pumpQueue();
    }
  }

  /**
   * Late color adoption (Nov 6, 2026 — field fix, lane B).
   * The generated Color Puck stage now runs BEHIND the
   * opening (its live generations were the Nov 6 build's
   * multi-minute settle-path sink); when it lands, the App
   * hands its pieces here. A piece is adopted only while its
   * moment can still come:
   *   - a REACTION conversion swaps into the bank reaction's
   *     own entry, and only while that entry has neither
   *     rendered nor fed (a rendered plain line is already
   *     the episode's truth — the color version dies unborn);
   *   - an ASIDE splices in directly after its story's entry
   *     on the commission rail (same frontier discipline as a
   *     re-bridge commission), only while the feed gate hasn't
   *     passed that ground and the story hasn't died;
   *   - the CLOSEOUT piece appends at the plan's tail, only
   *     while the gate hasn't exhausted the plan.
   * Adopted pieces are ordinary entries from there: the
   * render queue synthesizes them, the feed gate's color
   * dependency sounds them after their story or drops them
   * with it, and the late-skip discipline applies unchanged.
   * Anything else — a closed/ended runner, an unsettled
   * opening (adoptions never disturb the opening indexes), a
   * passed moment — drops the piece, silently: color is
   * garnish, and garnish degrades.
   */
  adoptLateColorPieces(pieces: PlanItem[]): { adopted: number; dropped: number } {
    if (this.closed || this.endedKind !== null || !this.plan || !this.openingSettledFlag) {
      return { adopted: 0, dropped: pieces.length };
    }
    let adopted = 0;
    let dropped = 0;
    for (const piece of pieces) {
      if (this.adoptOneLateColorPiece(piece)) adopted += 1;
      else dropped += 1;
    }
    if (adopted > 0) this.notify();
    return { adopted, dropped };
  }

  private adoptOneLateColorPiece(piece: PlanItem): boolean {
    const existingIdx = this.entries.findIndex(e => e.planItem.id === piece.id);
    if (existingIdx >= 0) {
      // Reaction conversion (or a duplicate of a piece the
      // plan already carries): swap only into a plain bank
      // reaction that has neither rendered nor fed.
      const entry = this.entries[existingIdx];
      if (
        entry.planItem.kind === 'reaction' &&
        entry.planItem.voice !== 'color-puck' &&
        entry.state === 'pending' &&
        existingIdx >= this.renderNextIndex &&
        existingIdx >= this.feedCursor
      ) {
        entry.planItem = piece;
        this.lateAdoptedIds.add(piece.id);
        return true;
      }
      return false;
    }
    const isAside = piece.id.startsWith('color:aside:');
    const isCloseout = piece.id === 'color:closeout';
    if (!isAside && !isCloseout) return false;
    let at: number;
    if (isCloseout) {
      // The gate already exhausted the plan: the closeout's
      // moment is the plan's end, and it has passed.
      if (this.feedCursor >= this.entries.length) return false;
      at = this.entries.length;
    } else {
      if (!piece.colorForId) return false;
      const storyIdx = this.entries.findIndex(e => e.planItem.id === piece.colorForId);
      if (storyIdx < 0) return false;
      const story = this.entries[storyIdx];
      // The piece dies with its story, unborn: a story the
      // gate dropped, settled unplayed, or failed to render
      // never gets its riff.
      if (
        story.state === 'failed' ||
        story.state === 'dropped' ||
        this.droppedStoryIds.has(piece.colorForId) ||
        this.settledUnplayed.has(piece.colorForId)
      ) {
        return false;
      }
      at = storyIdx + 1;
      // The gate has already passed this ground — the
      // standing late discipline: the piece's moment is over.
      if (at < this.feedCursor) return false;
    }
    const entry: RenderEntry = { planItem: piece, audible: null, state: 'pending' };
    const behindFrontier = at < this.renderNextIndex;
    this.entries.splice(at, 0, entry);
    this.lateAdoptedIds.add(piece.id);
    if (behindFrontier) {
      this.renderNextIndex += 1;
      this.renderInFlight += 1;
      void this.runEntryTask(entry);
    } else {
      this.pumpQueue();
    }
    return true;
  }

  /** Episode capture (schema 2): the commissions' outcome records, in firing order. */
  private commissionsCapture(): CapturedCommission[] {
    return this.commissionList.map(r => ({
      id: r.id,
      for_story_id: r.forStoryId,
      prev_story_id: r.prevStoryId,
      next_story_id: r.nextStoryId,
      via: r.via,
      text: r.text,
      result:
        r.state === 'sounded'
          ? 'sounded'
          : r.state === 'late'
            ? 'skipped-late'
            : r.state === 'failed'
              ? 'failed'
              : r.state === 'cap'
                ? 'discarded-cap'
                : 'pending',
    }));
  }

  private async toAudibleItem(it: PlanItem): Promise<AudibleItem | null> {
    const id = `route-${++runnerSeq}`;
    const onSettle = (rec: SettleRecord) => this.onItemSettle(it, rec);
    if (it.kind === 'silence') {
      // Planned silence (Nov 11, 2026): no audio to render — the
      // Player item carries the composed duration and occupies
      // the slot on a timer, riding the ambience bed.
      return {
        id,
        kind: 'silence',
        label: it.label,
        source: { kind: 'url', url: '' },
        durationSec: it.durationSec,
        attempts: 0,
        settled: false,
        onSettle,
        silenceSeam: it.seam,
      };
    }
    if (it.kind === 'story' || it.kind === 'filler') {
      const unit = it.unit;
      if (!unit) return null;
      const url = unit.audioPath ? bucketUrl(unit.audioPath) : null;
      if (url) {
        return {
          id,
          kind: it.kind === 'filler' ? 'filler' : 'story',
          label: it.label,
          source: { kind: 'url', url },
          durationSec: it.durationSec,
          attempts: 0,
          settled: false,
          onSettle,
          // Duo split (Slice 9.5): a part item sounds only its
          // range of the shelf file (offset playback — the
          // Player seeks and ends inside the same bytes).
          ...(it.audioRange ? { playRange: it.audioRange } : {}),
          // Tempo (Dec 7, 2026): a shelf telling sounds at
          // its assigned register's rate — the same stamp the
          // freeform engine puts on its shelf items (exactly
          // 1 while the tempo park stands). The plan's span
          // pricing stays on the un-tempo'd text estimates
          // by design: the composer's elastic bridges absorb
          // the ±8% band, inside the estimator's standing
          // 15–20% error; the Player's progress watchdog
          // prices this item's sounded span exactly, off
          // this field. The synthesis fallback below carries
          // no stamp: live synth is un-tempo'd by the
          // audit's own ruling.
          playbackRate: tempoRateFor(unit.placeKey, unit.angle),
          subject: unit.placeName,
          angleOf: unit.angle,
          anchor: { lat: unit.lat, lng: unit.lng },
          text: unit.storyText,
        };
      }
      // Duo split guard (Slice 9.5): part 2 exists only as a
      // range of the shelf file. With no bucket audio there is
      // no tail to sound — synthesizing here would speak the
      // WHOLE text a second time. Part 2 drops silently (its
      // head's own fate decides the member's); part 1 takes
      // the whole-text synthesis below, unranged, exactly as
      // an unsplit story does. (In practice a split is only
      // ever composed from a read of the shelf file, so this
      // is a defensive fence, not an expected path.)
      if (it.duoPart?.part === 2) return null;
      // Background render: a story with no shelf audio whose
      // text the server rendered ahead of departure.
      if (it.preRenderedUrl) {
        return {
          id,
          kind: 'story',
          label: it.label,
          source: { kind: 'url', url: it.preRenderedUrl },
          durationSec: it.durationSec,
          attempts: 0,
          settled: false,
          onSettle,
          subject: unit.placeName,
          angleOf: unit.angle,
          anchor: { lat: unit.lat, lng: unit.lng },
          text: unit.storyText,
        };
      }
      if (it.preRenderFailed) return null;
      // No bucket audio (should not happen for library rows):
      // fall back to synthesising the stored text, if any.
      if (!unit.storyText) return null;
      try {
        const serverUrl = this.deps.awaitPreRendered
          ? await this.deps.awaitPreRendered(it.id).catch(() => null)
          : null;
        const synth = serverUrl ?? (await this.deps.synthUrl(unit.storyText));
        return {
          id,
          kind: 'story',
          label: it.label,
          source: { kind: 'url', url: synth },
          durationSec: it.durationSec,
          attempts: 0,
          settled: false,
          onSettle,
          subject: unit.placeName,
          angleOf: unit.angle,
          anchor: { lat: unit.lat, lng: unit.lng },
          text: unit.storyText,
        };
      } catch {
        return null; // unplayable story: skipped, never wedged
      }
    }
    // Kid reaction clip (Dec 14, 2026): pre-rendered shelf
    // audio rides the reaction seat — play the bucket file,
    // never re-synthesize its text.
    if (it.kind === 'reaction' && it.unit?.audioPath) {
      return {
        id,
        kind: 'commentary',
        label: it.label,
        source: { kind: 'url', url: bucketUrl(it.unit.audioPath) },
        durationSec: it.durationSec,
        attempts: 0,
        settled: false,
        onSettle,
      };
    }
    // Bridge / reaction: Miles-solo voice lines, rendered at plan
    // time. A render failure drops the line (skip-fallback).
    // Duo items (Slice 9) take the Earl seam instead — and with
    // no Earl seam wired they drop: Earl never sounds in Miles'
    // voice, and Miles never reads Earl's lines (§Q.6 fence).
    // Background render (Dec 10, 2026): the piece arrived
    // rendered from the server — resolve it directly, no
    // synthesis, whatever chair speaks it. A server-failed
    // piece drops here (the bridge seam fallback in
    // runEntryTask still rescues bridges).
    if (it.preRenderedUrl) {
      return {
        id,
        kind: it.kind === 'bridge' ? 'bridge' : 'commentary',
        label: it.label,
        source: { kind: 'url', url: it.preRenderedUrl },
        durationSec: it.durationSec,
        attempts: 0,
        settled: false,
        onSettle,
      };
    }
    if (it.preRenderFailed) {
      if (it.duo) this.duoRenderErrorById.set(it.id, 'server render failed (attempt cap)');
      return null;
    }
    if (!it.text) {
      // A duo line with no text fails as surely as a rejected
      // render — record why (Nov 24, 2026: every failure path
      // owes the record its reason, or the verdict files
      // error: null and the failure is undiagnosable).
      if (it.duo) this.duoRenderErrorById.set(it.id, 'duo line has no text to render');
      return null;
    }
    try {
      // Impatient path: the server may still land this piece
      // before the queue would finish synthesizing it here.
      const serverUrl = this.deps.awaitPreRendered
        ? await this.deps.awaitPreRendered(it.id).catch(() => null)
        : null;
      if (serverUrl) {
        return {
          id,
          kind: it.kind === 'bridge' ? 'bridge' : 'commentary',
          label: it.label,
          source: { kind: 'url', url: serverUrl },
          durationSec: it.durationSec,
          attempts: 0,
          settled: false,
          onSettle,
        };
      }
      const synthFn = it.duo ? this.deps.synthEarlUrl : this.deps.synthUrl;
      if (!synthFn) {
        if (it.duo) {
          this.duoRenderErrorById.set(it.id, 'Earl seam not wired (the duo gate was closed at this runner)');
        }
        return null;
      }
      const synth = await synthFn(it.text);
      return {
        id,
        kind: it.kind === 'bridge' ? 'bridge' : 'commentary',
        label: it.label,
        source: { kind: 'url', url: synth },
        durationSec: it.durationSec,
        attempts: 0,
        settled: false,
        onSettle,
      };
    } catch (err) {
      // Duo telemetry: keep the underlying error for the
      // render-failed verdict filed in runEntryTask — the
      // stage flag alone could not say why the line died.
      // Scrubbed (Nov 24, 2026): name + message only, capped —
      // the record is durable and shared, the raw error is
      // neither.
      if (it.duo) {
        this.duoRenderErrorById.set(it.id, scrubRenderError(err));
      }
      return null;
    }
  }

  private onItemSettle(it: PlanItem, rec: SettleRecord): void {
    const sounded = rec.sounded;
    // Stall rescue bookkeeping: a settle is the stage's last
    // activity until the next feed — the silence clock reads
    // from here (see maybeStallRescue).
    this.lastSettleAtMs = Date.now();
    this.activityProgress = this.lastProgress;
    // Ambient bed tap (Nov 5, 2026): a settle is a story
    // boundary — a due bed adoption lands here when it can,
    // rather than mid-story.
    this.bed?.noteStoryBoundary();
    // Episode capture accounting (Nov 4, 2026): recorded
    // before anything else — including settles the closeout
    // itself causes (queued items abandoned at close count as
    // settled-without-sounding in the outcome row).
    const commission = this.commissions.get(it.id);
    if (sounded) {
      if (commission) {
        // A commission is a pseudo-item (drop coherence): its
        // sounding is its own record's verdict, never a plan
        // played entry — the wrap-up precedent (the outcome's
        // played list names plan items only; the commission's
        // trace rides commissions[]).
        if (commission.state === 'pending') {
          commission.state = 'sounded';
          this.deps.onEvent?.('route_rebridge_sounded', {
            commission_id: commission.id,
            dropped_id: commission.forStoryId,
            into_id: commission.nextStoryId,
            via: commission.via,
            mode: 'route',
          });
        }
      } else if (!this.lateAdoptedIds.has(it.id)) {
        this.playedOrderIds.push(it.id);
      }
    } else {
      this.settledUnplayed.set(it.id, { skipped: rec.skipped });
    }
    // The breath's input (commit D): every plan-item settle
    // is recorded before anything else reads it — the Player
    // consults the gap hook immediately after this returns.
    this.lastSettle = { sounded, skipped: rec.skipped, planItem: true, silence: it.kind === 'silence' };
    // Planned silence telemetry (Nov 11, 2026): a served beat
    // files its duration, its seam, and its neighbors — the
    // field record that proves the silence was composed, not
    // a stall.
    if (it.kind === 'silence' && sounded && this.plan) {
      const idx = this.plan.items.indexOf(it);
      const prevItem = idx > 0 ? this.plan.items[idx - 1] : null;
      const nextItem = idx >= 0 && idx < this.plan.items.length - 1 ? this.plan.items[idx + 1] : null;
      this.deps.onEvent?.('planned_silence', {
        duration_s: it.durationSec,
        seam: it.seam ?? '',
        prev_id: prevItem?.id ?? null,
        next_id: nextItem?.id ?? null,
        mode: 'route',
      });
    }
    // Kid pool heard (Dec 14, 2026): unlike hosted filler, a
    // sounded kid unit IS heard-recorded — per-kind replay /
    // dead-on-repeat rules read the ledger next build. No
    // profile inference: a game is not a taste signal.
    if (it.kind === 'filler' && it.kidPool && it.unit && sounded) {
      this.deps.onStoryHeard?.(it.unit);
    }
    // Duo split (Slice 9.5, Nov 18, 2026): a split member is
    // ONE story in two items, and its settle semantics are
    // joined. Part 1's settle is gate plumbing — it marks
    // the story played (the turn's dependency reads exactly
    // that) and banks its half of the outcome — while the
    // story's own semantics (the heard record and the
    // profile observation below) fire ONCE, at part 2's
    // settle, on the joined outcome. A part 2 settling
    // unplayed after a sounded head still files the outcome:
    // the listener heard the first half and cut the story
    // short — a cut-off, exactly as a mid-story skip reads
    // on an unsplit story. An unsplit story takes the third
    // branch and behaves exactly as it always has.
    let storyOutcome: { completed: boolean; soundedMs: number } | null = null;
    let duoTailJoinedSounded = false;
    if (it.kind === 'story' && it.unit && it.duoPart?.part === 1) {
      if (sounded) {
        this.playedStoryIds.add(it.unit.id);
        this.lastSoundedStoryId = it.id;
        this.duoPartHeads.set(it.id, { completed: rec.completed, soundedMs: rec.soundedMs });
        if (this.rejoinedMembers.has(it.id)) {
          // Rejoined before the seam (merged form): the
          // rejoin dropped the tail, so no tail settle is
          // coming — THIS settle is the whole story's, on the
          // head's own (whole-file) outcome, and the served
          // record carries the rejoin's mark so the field can
          // tell a rejoined serve from a clean split.
          this.rejoinedMembers.delete(it.id);
          this.duoPartHeads.delete(it.id);
          storyOutcome = { completed: rec.completed, soundedMs: rec.soundedMs };
          this.deps.onEvent?.('duo_member', {
            stage: 'served',
            member_id: it.id,
            serve: 'split',
            rejoined: true,
            split_offset_sec: it.duoPart.splitSec,
            sounded: true,
            mode: 'route',
          });
        }
      }
    } else if (it.kind === 'story' && it.unit && it.duoPart?.part === 2) {
      const head = this.duoPartHeads.get(it.duoPart.memberId);
      this.duoPartHeads.delete(it.duoPart.memberId);
      duoTailJoinedSounded = sounded || head !== undefined;
      if (duoTailJoinedSounded) {
        this.playedStoryIds.add(it.unit.id);
        this.lastSoundedStoryId = it.id;
        storyOutcome = {
          completed: (head?.completed ?? false) && sounded && rec.completed,
          soundedMs: (head?.soundedMs ?? 0) + rec.soundedMs,
        };
      }
      // Telemetry (Slice 9.5): the split member's served
      // outcome — the plan-time duo_member record said it
      // WOULD split at this offset; this says it did. A
      // seamed rejoin (the turn died after the head settled)
      // still completes here, marked as rejoined.
      const wasRejoined = this.rejoinedMembers.delete(it.duoPart.memberId);
      this.deps.onEvent?.('duo_member', {
        stage: 'served',
        member_id: it.duoPart.memberId,
        serve: 'split',
        ...(wasRejoined ? { rejoined: true } : {}),
        split_offset_sec: it.duoPart.splitSec,
        sounded: duoTailJoinedSounded,
        mode: 'route',
      });
    } else if (it.kind === 'story' && it.unit && sounded) {
      this.playedStoryIds.add(it.unit.id);
      this.lastSoundedStoryId = it.id;
      storyOutcome = { completed: rec.completed, soundedMs: rec.soundedMs };
    }
    if (sounded && it.kind === 'story' && it.unit) {
      this.deps.onEvent?.('story_telling', tellingPayload({
        phase: 'end', mode: 'route',
        subject: it.unit.placeKey, topic: it.unit.placeName,
        angle: it.unit.angle, storyId: it.id,
        listener: this.bedLastPos
          ? { ...this.bedLastPos, headingDeg: this.lastHeadingDeg, speedMps: this.bedLastSpeedMps }
          : null,
        anchor: { lat: it.unit.lat, lng: it.unit.lng },
        completed: rec.completed, soundedMs: rec.soundedMs,
      }));
    }
    if (storyOutcome && it.kind === 'story' && it.unit) {
      // The seat door's carry state (Dec 3, 2026): the last
      // sounded story's unit is the door's anchor, and its
      // registry tale joins the told-tale list the seat is
      // briefed with — the salvage from the retired in-tour
      // Q&A engine. Tracked here, the once-per-story seat:
      // duo parts join above, and their shared outcome lands
      // in this block exactly once.
      this.lastSoundedUnit = it.unit;
      const soundedTale = taleIdForRow(it.unit.placeKey, it.unit.angle);
      if (soundedTale) {
        this.toldTales.set(soundedTale, taleLabel(soundedTale) ?? it.unit.placeName);
      }
      this.deps.onStoryHeard?.(it.unit);
      // Profile inference (v16.2 Slice 7, Nov 16, 2026): a
      // sounded library story's outcome is the same taste
      // signal freeform's settles feed the profile — a
      // completion gains its tag topics a little confidence;
      // a real listen cut short (the listener's skip, or the
      // tour ending mid-story: the Player's sounded-but-not-
      // completed settle, which freeform reads identically)
      // loses a little — under ROUTE provenance, so the
      // profile's record keeps the two engines' evidence
      // distinguishable. Same weights, same ≥10 s floor,
      // same fences as tour.ts's wiring: best-effort and
      // fully try/caught (the observation can never disturb
      // playback), the short-cut suffix stripped before the
      // tag join just as freeform strips it, untagged stories
      // teach nothing, and the profile module itself no-ops
      // while paused. The item set is deliberately the heard
      // block's own — kind 'story' with a unit, sounded:
      // hosted fillers and tissue are not place stories and
      // teach nothing, exactly as they are not heard-recorded,
      // and a story the feed gate dropped stale never sounds,
      // so it never settles here at all (the road took it —
      // not a rejection). Stories an episode never reaches
      // file nothing: there is no outcome to observe.
      try {
        const baseAngle = isShortCutAngle(it.unit.angle)
          ? it.unit.angle.slice(0, -SHORT_CUT_SUFFIX.length)
          : it.unit.angle;
        const topics = tagsFor(it.unit.placeKey, baseAngle).topics;
        if (topics.length > 0) {
          observeStoryOutcome(
            {
              topics,
              completed: storyOutcome.completed,
              soundedMs: storyOutcome.soundedMs,
              provenance: ROUTE_OUTCOME_PROVENANCE,
              weightScale: this.deps.inferenceScale?.scale ?? 1,
              provenanceSuffix: this.deps.inferenceScale?.provenanceSuffix ?? '',
            },
            this.deps.profileStore,
          );
        }
      } catch {
        /* inference is a nicety — never a playback failure */
      }
    }
    // The preview is not a story (consolidation §2): it is
    // never heard-recorded and never owed — its only trace is
    // that it played.
    if (it.kind === 'preview' && sounded) {
      this.deps.onEvent?.('route_preview', { preview: 'played' });
    }
    // Duo telemetry (Slice 9): every Earl item files its
    // verdict — sounded, or dropped without sounding (a gate
    // drop, a failed/rejected render, a teardown) — on the
    // duo_line family, so the field can read Earl's hit rate
    // per role exactly as it reads color's.
    if (it.duo) {
      this.deps.onEvent?.('duo_line', {
        stage: sounded ? 'sounded' : 'dropped',
        role: it.duo.role,
        member_id: it.duo.memberId ?? null,
        item_id: it.id,
        mode: 'route',
      });
    }
    if (this.closing) return; // settles caused by the closeout itself
    this.resolvedCount += 1;
    this.maybeFeed();
    this.maybeExhaust();
    this.maybeStallRescue();
    // Unsolicited proposals (v16.2 Slice 5): a sounded story
    // settle is a story boundary — the one spoken seam the
    // proposal engine judges. (An unplayed settle is an
    // internal queue event, not a seam the listener heard.)
    // Slice 9.5: a split member's part-1 settle is MID-story
    // — never a boundary; its part-2 settle is the boundary,
    // including when the tail itself settled unplayed after
    // a sounded head (the story ended there either way).
    if (it.kind === 'story' && (sounded || duoTailJoinedSounded) && it.duoPart?.part !== 1) {
      this.evaluateProposalSeam(it);
    }
    this.notify();
  }

  /** GPS feed (App's usePosition already drives this). Dumb guards only. */
  onPosition(pos: GeoPoint & { speedMps?: number; headingDeg?: number | null }): void {
    if (!this.plan || this.closed) return;
    // Ambient bed context feed (Nov 5, 2026): store the fix +
    // the best speed estimate (GPS speed when the App passes it;
    // route-progress-derived otherwise) and re-evaluate.
    this.bedLastPos = { lat: pos.lat, lng: pos.lng };
    if (pos.headingDeg !== undefined) this.lastHeadingDeg = pos.headingDeg;
    const bedPlan = this.plan;
    const bedRate = this.progressPerSec;
    if (typeof pos.speedMps === 'number' && Number.isFinite(pos.speedMps)) {
      this.bedLastSpeedMps = pos.speedMps;
    } else if (bedRate !== null && bedRate > 0 && bedPlan) {
      this.bedLastSpeedMps = bedRate * pathLengthM(bedPlan.path);
    }
    this.feedBedContext();
    const progress = progressAlongPath(pos, this.plan.path);
    // Recent progress rate — the breath's stale-risk input
    // (commit D): sampled from consecutive position fixes.
    const nowMs = Date.now();
    if (this.lastProgressAt > 0 && nowMs > this.lastProgressAt) {
      const rate = (progress - this.lastProgress) / ((nowMs - this.lastProgressAt) / 1000);
      if (Number.isFinite(rate) && rate > 0) this.progressPerSec = rate;
    }
    // Keep the previous fix as well (drop coherence): the
    // suppression judgment reads the LAST interval from this
    // pair, zeros included.
    this.prevProgress = this.lastProgress;
    this.prevProgressAt = this.lastProgressAt;
    this.lastProgress = progress;
    this.lastProgressAt = nowMs;
    // Episode capture movement evidence (Nov 4, 2026): how
    // far the device ever got from its first fix, and how far
    // along the path it ever read — the raw material for the
    // outcome row's driven/stationary call. Recorded before
    // the manifest-hold return: movement is movement, card or
    // no card.
    if (this.firstFix === null) {
      this.firstFix = pos;
    } else {
      const displacement = haversineM(this.firstFix, pos);
      if (displacement > this.maxDisplacementM) this.maxDisplacementM = displacement;
    }
    if (progress > this.maxProgress) this.maxProgress = progress;
    // Stall rescue evidence (Nov 24, 2026): every fix is
    // banked (pruned to the last minute) whether or not the
    // tour has begun — the rescue reads NET displacement
    // across the silence window, so a drive's movement is
    // provable from the fixes themselves.
    this.lastFixPos = pos;
    this.recentFixes.push({ lat: pos.lat, lng: pos.lng, atMs: nowMs });
    while (this.recentFixes.length > 0 && nowMs - this.recentFixes[0].atMs > 60_000) {
      this.recentFixes.shift();
    }
    // Manifest hold (differentiator 3): while the episode card
    // is up, a position update refreshes the progress reading
    // only — no arrival closeout, no corridor pause, no window
    // feed. The guards evaluate from the Start tour tap
    // onward, against the progress the driver actually reached.
    if (this.heldStart) return;
    // Arrival check first: it outranks the corridor guard.
    if (!this.arrivedFlag && hasArrived(pos, this.plan.destination, this.plan.path)) {
      this.arrivedFlag = true;
      const exhausted = this.queueDrained && this.resolvedCount >= this.entries.length;
      void this.close(exhausted ? 'arrival-signoff' : 'arrival-owed');
      return;
    }
    if (this.closed) return;
    const off = isOffCorridor(pos, this.plan.path); // 200 m tolerance, in routeMode
    if (!off) this.guardOverridden = false;
    if (off && !this.guardPausedFlag && !this.userPausedFlag && !this.guardOverridden && this.player.isPlaying()) {
      this.guardPausedFlag = true;
      this.player.pauseByUser();
      this.deps.onEvent?.('route_off_corridor_pause', {});
    } else if (!off && this.guardPausedFlag && !this.userPausedFlag) {
      this.guardPausedFlag = false;
      this.player.resumeByUser();
      this.deps.onEvent?.('route_on_corridor_resume', {});
    }
    // A position update is also a window event: it can open the
    // head story's window (feed it) or close it (drop it stale).
    this.maybeFeed();
    // Stall rescue (Nov 24, 2026): a fix is also the moment a
    // frozen gate convicts — the stage has sat empty through
    // fix after fix while the driver kept moving.
    this.maybeStallRescue();
    this.notify();
  }

  pauseByUser(): void {
    this.userPausedFlag = true;
    this.player.pauseByUser();
    this.notify();
  }

  resumeByUser(): void {
    // An explicit Resume overrides a guard pause (the driver chose
    // to keep listening off-corridor); the guard re-arms on the
    // next corridor return via onPosition. The Resume tap is also
    // a gesture: re-prime first, exactly as freeform's resume does.
    this.player.noteGesture(this.heldFirstItem());
    if (this.guardPausedFlag) this.guardOverridden = true;
    this.userPausedFlag = false;
    this.guardPausedFlag = false;
    this.player.resumeByUser();
    this.notify();
  }

  /**
   * The seat door's context carry (Dec 3, 2026): what this
   * route tour hands the Ask Miles seat when its door is
   * tapped. The anchor place, in order: (1) the last SOUNDED
   * story's unit; (2) the story unit sounding right now (fed
   * but not yet settled); (3) the next unplayed story unit in
   * plan order — the place the episode is about to reach.
   * Route mode holds no area resolution of its own (the plan
   * IS its geography), so past (3) there is no place: the
   * carry is told-tales only. Read-only.
   */
  seatCarry(): SeatContextCarry {
    const toldTales = toldTaleCarryFor(this.toldTales.keys());
    let unit: LibraryUnit | null = this.lastSoundedUnit;
    if (!unit && this.player.current) {
      const currentId = this.player.current.id;
      const entry = this.entries.find(e => e.audible !== null && e.audible.id === currentId);
      if (entry && entry.planItem.kind === 'story' && entry.planItem.unit) {
        unit = entry.planItem.unit;
      }
    }
    if (!unit && this.plan) {
      const next = this.plan.items.find(
        it => it.kind === 'story' && it.unit && !this.playedStoryIds.has(it.unit.id),
      );
      if (next?.unit) unit = next.unit;
    }
    if (!unit) return { placeKey: null, placeName: null, lat: null, lng: null, toldTales };
    return {
      placeKey: unit.placeKey,
      placeName: unit.placeName,
      lat: unit.lat,
      lng: unit.lng,
      toldTales,
    };
  }

  skip(): void {
    this.player.skipCurrent();
  }

  seekBy(sec: number): void {
    this.player.seekBy(sec);
  }

  /**
   * The held first sound, freeform's heldGreeting generalized:
   * while the latch is unearned, the item that owes the first
   * sound — the player's current item, or the parked head of the
   * promised FIFO (a refused carrier is parked there by the
   * fallback sample prime) — rides the next gesture as the prime
   * carrier itself, so the retry IS the first story attempting,
   * not only the sample blip.
   */
  private heldFirstItem(): AudibleItem | null {
    if (this.player.latch === 'earned') return null;
    const current = this.player.current;
    if (current && !current.settled) return current;
    const head = this.player.promised[0];
    if (head && !head.settled) return head;
    return null;
  }

  /** Any in-tour gesture: a re-prime opportunity (P8), routed by the UI / the document net. */
  noteGesture(): void {
    this.player.noteGesture(this.heldFirstItem());
    // Ambient bed tap: a gesture also retries a bed play the
    // autoplay policy refused (never a fault — see ambience.ts).
    this.bed?.noteGesture();
  }

  /** The transport pill's ambient-bed kill switch (Nov 5, 2026). Persisting is the App's job. */
  setBedEnabled(on: boolean): void {
    this.bed?.setEnabled(on);
    this.notify();
  }

  /** The tap-to-hear affordance's tap (P11): a gesture-retry, then a re-drive if nothing is current. */
  bannerTap(): void {
    this.player.noteGesture(this.heldFirstItem());
    if (!this.player.isPlaying() && this.player.current === null) {
      this.player.retryDrive();
    }
    this.notify();
  }

  /**
   * File the drive record (addendum 2) from the runner's own
   * accounting: sounded stories are the played list, the
   * closeout's unplayed plan stories are the owed list — the
   * same lists the owed tease is drawn from, never reconstructed
   * after the fact. The destination place_key is the App's to
   * enrich at write time (the runner cannot know it). A failure
   * inside the dep is swallowed: the record never breaks a tour.
   */
  private writeDriveRecord(unplayedUnits: LibraryUnit[]): void {
    if (this.driveRecordWritten || !this.plan || !this.deps.onDriveRecord) return;
    this.driveRecordWritten = true;
    const names = (units: LibraryUnit[]) => [...new Set(units.map(u => u.placeName))];
    const played = this.plan.items
      .filter(it => it.kind === 'story' && it.unit && this.playedStoryIds.has(it.unit.id))
      .map(it => it.unit as LibraryUnit);
    const humorLineIds = [
      ...new Set(
        this.plan.items
          .filter(it => it.humor === true && typeof it.humorBankId === 'string')
          .map(it => it.humorBankId as string),
      ),
    ];
    try {
      this.deps.onDriveRecord({
        destinationName: this.plan.destinationName,
        destinationPlaceKey: null,
        // Thread re-anchor (Nov 5, 2026): the record stores
        // the thread's continuity identity — its topic when it
        // carries one, else its anchor label (the composer's
        // own matching reads it the same way) — plus the
        // anchor key, the cooldown's stable match.
        threadTopic: this.plan.thread ? (this.plan.thread.topic ?? this.plan.thread.label ?? null) : null,
        anchorKey: this.plan.thread ? (this.plan.thread.anchorKey ?? null) : null,
        // Humor layer (Nov 6, 2026): the bank lines drawn into
        // this plan, in plan order — the cooldown's evidence.
        // Drawn = staged in the plan, whether or not the piece
        // sounded (the scope records every drawn line). The
        // field is omitted entirely when nothing was drawn,
        // so Standard/Family records keep their exact shape.
        ...(humorLineIds.length > 0 ? { humorLineIds } : {}),
        playedSubjects: names(played),
        owedSubjects: names(unplayedUnits),
        endedAt: Date.now(),
      });
    } catch {
      /* the record is a nicety — never a tour failure */
    }
  }

  private async close(kind: 'arrival-owed' | 'arrival-signoff' | 'overrun'): Promise<void> {
    if (!this.plan || this.closed) return;
    this.closed = true;
    this.closing = true;
    // A SOLICITED pick still pending at closeout files NO
    // outcome (Slice 4) — the tour ending is not a dismissal.
    // A PROPOSED pick (Slice 5) goes to the arrival tray
    // instead: its lifecycle record already stands in the
    // store, and the tray is where its decision now lives.
    // An armed but unspoken selection simply dies.
    this.trayPendingProposal();
    this.pendingSuggestion = null;
    this.armedProposal = null;
    const plan = this.plan;
    // The story sounding on the element right now, if any —
    // computed BEFORE the owed set (consolidation §5).
    const currentEntry = this.player.current
      ? this.entries.find(e => e.audible !== null && e.audible.id === this.player.current!.id)
      : undefined;
    const soundingStoryId =
      currentEntry && currentEntry.planItem.kind === 'story' ? currentEntry.planItem.id : null;
    const unplayed = plan.items
      .filter(it => it.kind === 'story' && it.unit && !this.playedStoryIds.has(it.unit.id))
      .map(it => it.unit as LibraryUnit)
      // Consolidation §5 — the owed-line wart: on an ARRIVAL
      // close, the story sounding on the element is NOT owed.
      // The close's queued pieces wait for its settle, so it
      // plays to completion; naming it in the owed line would
      // call a story owed while Miles is finishing it. The
      // overrun handoff keeps it (there the Player cuts it off
      // mid-flight, so it genuinely never completes).
      .filter(u => !(kind !== 'overrun' && u.id === soundingStoryId));
    const closeout = decideCloseout({
      arrived: kind !== 'overrun',
      planExhausted: kind !== 'arrival-owed',
      unplayedPlanUnits: unplayed,
      unheardShelfUnits: plan.shelfTease ? [plan.shelfTease] : [],
    });
    // The wrap-up's play gate (addendum 3): an ARRIVAL close
    // with the plan run out. "Run out" is read off the runner's
    // own accounting, not the closeout kind alone: every plan
    // story has sounded, or the only unsounded story is the
    // one on the element right now (it plays to its end, with
    // the closing piece queued behind it), and nothing is held
    // back by a window or still unfed. A story dropped stale,
    // abandoned in the queue, or never fed fails the gate —
    // that drive was cut short, and today's closeout line
    // speaks instead. The overrun handoff never plays it.
    // A planned-silence entry beyond the feed cursor does not
    // veto "run out" (Nov 11, 2026): the beat is composed air,
    // not a story owed — a post-climax beat still unfed at the
    // arrival moment must not demote a completed episode to
    // the owed closeout or cost it its wrap-up.
    const planRanOut =
      this.entries.every((e, idx) => idx < this.feedCursor || e.planItem.kind === 'silence') &&
      unplayed.every(u => u.id === soundingStoryId);
    const wrapGateOpen = kind !== 'overrun' && planRanOut && plan.wrapUp != null;
    // The accounting just finalized — file the drive record
    // (addendum 2) with the closeout's actual owed list.
    this.writeDriveRecord(unplayed);
    // Drop everything still queued so the closeout line is next,
    // not after five unplayed stories. The items must LEAVE the
    // promised FIFO as they settle: abandon() alone settles an
    // item in place, and a settled husk still sitting in the FIFO
    // deadlocks the player when the pump later shifts it (its
    // drive returns instantly, so it becomes `current` forever
    // and nothing behind it — including this closeout — ever
    // plays). That husk deadlock fired on any arrival-owed
    // closeout with items queued (found by the phase-2 runner
    // harness, Nov 3, 2026); the phase-1 harness never drove the
    // runner, so it shipped unseen. Splice first, then settle.
    const queued = [...this.player.promised];
    this.player.promised.length = 0;
    for (const item of queued) this.player.abandon(item);
    this.endedKind = kind;
    this.freeformTailFlag = kind === 'overrun';
    if (closeout) {
      this.owed = owedLine(closeout.teaseLabel);
      try {
        // The wrap-up (addendum 3) replaces the synthesized
        // sign-off on the completion path only. Its audio is a
        // render-ahead queue item (rendered during the tour,
        // or adopted pre-rendered with the plan);
        // resolveWrapUpUrl waits for it if its queue turn
        // hasn't come, and on its failure today's closeout
        // line speaks instead, synthesized exactly as before.
        // Every other close speaks today's line the same way.
        const wrapUrl = wrapGateOpen ? await this.resolveWrapUpUrl() : null;
        const usedWrapUp = wrapUrl !== null;
        const url = usedWrapUp ? wrapUrl : await this.deps.synthUrl(closeout.line);
        this.player.enqueuePromised({
          id: `route-close-${++runnerSeq}`,
          kind: 'greeting',
          label: usedWrapUp ? 'Wrap-up' : closeout.kind === 'overrun' ? 'Handoff' : 'Sign-off',
          source: { kind: 'url', url },
          durationSec: usedWrapUp ? estimateDurationSec(plan.wrapUp!.text) : 8,
          attempts: 0,
          settled: false,
          onSettle: rec => {
            if (usedWrapUp && rec.sounded) {
              this.deps.onEvent?.('route_wrap_up', { wrap_up: 'played' });
            }
            this.closing = false;
            this.closeoutDoneFlag = true;
            // Ambient bed: ducked under the wrap-up while it
            // sounded (the sounding sync); now fade to zero
            // across its end (scope §5).
            this.bed?.stop(1500);
            this.notify();
          },
        });
      } catch {
        this.closing = false; // spoken line lost; the owed state still stands
        this.closeoutDoneFlag = true;
        this.bed?.stop(1500);
      }
    } else {
      this.closeoutDoneFlag = true;
      this.bed?.stop(1500);
    }
    // Episode capture (Nov 4, 2026): the outcome row files
    // after the queued abandons above, so their settles are
    // already in the accounting (settled-without-sounding).
    // On an arrival close the sounding story plays to
    // completion behind the closeout — name it played; on
    // overrun it is cut off and stays unplayed.
    this.fileEpisodeOutcome(kind, kind !== 'overrun' && soundingStoryId ? [soundingStoryId] : []);
    this.deps.onEvent?.('route_plan_ended', { kind, owed: this.owed, questions: this.questionsAnsweredCount });
    this.notify();
  }

  /**
   * Phase-2 Q&A (Passenger/Walking only — the generator dep is
   * the gate: no generator, no question). Returns false when a
   * question is already in flight (one at a time, like freeform),
   * when the tour is over, or when Q&A is not wired — and while
   * the suggestion channel owns the shared one-interruption
   * slot (a suggestion answer sounding, or a pick pending its
   * verdict; v16.2 audit fix, Nov 17, 2026 — the mirrored
   * condition to the ask side's qaPhase check, freeform's
   * submitQuestion carries the same rule). The refusal is not
   * a dropped question: App's qaLocked derives from the same
   * condition, so the form is locked while the channel is
   * owned. The current plan item is never cut: the answer
   * inserts at the head of the promised FIFO and plays when
   * the current item settles, ahead of the next unplayed plan
   * item. Nothing re-plans.
   */
  submitQuestion(raw: string): boolean {
    // THE QA PARK (Dec 3, 2026): in-tour Q&A is retired behind
    // the Ask Miles seat — while the park stands, the runner
    // refuses outright, even if a generator dep were wired.
    // (The App's parked wiring never wires one — qaGateOpen
    // is closed — so the dep-absence refusal below is the
    // second of two closed doors.)
    if (inTourQaParked()) return false;
    const question = raw.trim();
    if (!question || !this.plan || this.closed || this.endedKind !== null || this.heldStart) return false;
    if (!this.deps.generateAnswer || this.qaPhase !== 'idle') return false;
    if (this.suggestionPhase !== 'idle' || this.pendingSuggestion !== null) return false;
    this.qaPhase = 'generating';
    this.deps.onEvent?.('question_asked', {
      question: question.slice(0, 500),
      ...(this.deps.answerModelLabel ? { model: this.deps.answerModelLabel } : {}),
    });
    void this.runAnswer(question);
    this.notify();
    return true;
  }

  private async runAnswer(question: string): Promise<void> {
    let text: string;
    try {
      const current = this.player.snapshot().currentLabel;
      const lastLine = current ? ` The story playing now is "${current}".` : '';
      text = await this.deps.generateAnswer!(
        `QUESTION FROM THE LISTENER: ${question}\n\nThe listener is on a planned drive to ${this.plan?.destinationName ?? 'their destination'} in San Diego County, hearing stories tiled along the route.${lastLine}`,
      );
    } catch {
      // Generation failed: release the lock, plan untouched —
      // freeform's grace machinery is engine business, not the
      // runner's; a dumb immediate release is the route rule.
      this.qaPhase = 'idle';
      this.notify();
      return;
    }
    if (this.closed || this.endedKind !== null) {
      // The tour ended while the answer was being made; there is
      // no queue left to join and nothing to file against.
      this.qaPhase = 'idle';
      return;
    }
    let url: string;
    try {
      url = await this.deps.synthUrl(text);
    } catch {
      this.qaPhase = 'idle';
      this.notify();
      return;
    }
    if (this.closed || this.endedKind !== null) {
      this.qaPhase = 'idle';
      return;
    }
    const item: AudibleItem = {
      id: `route-answer-${++runnerSeq}`,
      kind: 'answer',
      label: `Answer — ${question.slice(0, 60)}`,
      source: { kind: 'url', url },
      durationSec: estimateDurationSec(text),
      attempts: 0,
      settled: false,
      onSettle: rec => {
        this.deps.onEvent?.('question_playback', {
          completed: rec.completed,
          voice: rec.sounded ? 'gemini' : 'none',
          sounded_ms: Math.round(rec.soundedMs),
          attempts: item.attempts,
        });
        if (rec.sounded) this.questionsAnsweredCount += 1;
        this.qaPhase = 'idle';
        this.notify();
      },
    };
    this.qaPhase = 'answering';
    this.player.enqueueNext(item);
    this.notify();
  }

  /**
   * The suggestion gate, runner side: candidate supply wired
   * (the App opens the gate only for a declared Passenger/
   * Walking ride) AND the bed dep affirmatively declaring
   * this a Passenger/Walking ride. Fail-CLOSED (v16.2 audit
   * fix, Nov 17, 2026): the check is `=== 'passenger'`, the
   * freeform engine's strict shape — a runner with supply
   * wired but no declaration (no bed, or a bed that does not
   * declare the mode) serves nothing. The App always wires
   * the bed with the declared mode, so the strictness costs
   * production nothing; the engine's last line of defense
   * must not be a negative check on an ambient dep.
   */
  private suggestionAvailable(): boolean {
    // The PARK (routeMode.ts, Erik's ruling, Dec 2, 2026) is
    // the outermost fence: while it stands the channel is
    // closed even with supply wired and a Passenger bed —
    // which closes the solicited ask below AND the proposal
    // seam engine (evaluateProposalSeam keys off this same
    // availability). Un-parking is the one-line flip there.
    return (
      !suggestionsParked() && !!this.deps.suggestionCandidates && this.deps.bed?.declaredMode != null // fence lifted Dec 27, 2026 (Erik)
    );
  }

  /**
   * Solicited suggestions (v16.2 Slice 4 — Passenger/Walking
   * only, via the gate above). Returns false when the channel
   * is not wired, the tour is over or still held, or another
   * spoken interruption (a question or a suggestion) is in
   * flight. The current plan item is never cut: the answer
   * inserts at the head of the promised FIFO and plays when
   * the current item settles — the Q&A answer's discipline,
   * which is the story-boundary fence (memorials and climaxes
   * are items in the same queue). Nothing re-plans: an
   * accepted suggestion is recorded, never routed to (detour
   * recomposition is a separate, gated decision).
   */
  submitSuggestionAsk(intent: SuggestionIntent): boolean {
    if (!this.plan || this.closed || this.endedKind !== null || this.heldStart) return false;
    if (!this.suggestionAvailable() || this.suggestionPhase !== 'idle' || this.qaPhase !== 'idle') return false;
    // A fresh ask over a still-pending pick IS that pick's
    // outcome (freeform files the identical rule). A pending
    // PROPOSAL is the exception (Slice 5): the listener
    // turned to the ask channel instead of declining — the
    // proposal goes to the tray for a stopped-state decision.
    if (this.pendingSuggestion) {
      if (this.pendingSuggestion.source === 'proposed') {
        this.trayPendingProposal();
      } else {
        this.deps.onEvent?.('suggestion_outcome', {
          outcome: 'asked-another',
          place_id: this.pendingSuggestion.placeId,
          intent: this.pendingSuggestion.intent,
        });
        this.pendingSuggestion = null;
      }
    }
    this.suggestionPhase = 'answering';
    this.deps.onEvent?.('suggestion_asked', { intent, turn: this.suggestionPicksUsed + 1 });
    void this.runSuggestion(intent);
    this.notify();
    return true;
  }

  private async runSuggestion(intent: SuggestionIntent): Promise<void> {
    let pool: readonly EventCandidate[] = [];
    try {
      const anchors: EventAnchor[] = [];
      if (this.bedLastPos) anchors.push({ lat: this.bedLastPos.lat, lng: this.bedLastPos.lng, kind: 'position' });
      if (this.plan) anchors.push({ lat: this.plan.destination.lat, lng: this.plan.destination.lng, kind: 'destination' });
      pool = await this.deps.suggestionCandidates!(anchors);
    } catch {
      pool = []; // supply failed: the honest none-answer, never a fabricated pick
    }
    if (this.closed || this.endedKind !== null) {
      this.suggestionPhase = 'idle';
      return;
    }
    const answer = composeSuggestion(pool, {
      intent,
      nowMs: Date.now(),
      match: matchInputs(),
      constraints: getConstraints(),
      excludePlaceIds: this.suggestedPlaceIds,
      picksUsed: this.suggestionPicksUsed,
      kidsInCar: this.deps.kidsStopFilter === true,
    });
    this.deps.onEvent?.('suggestion_answered', {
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
      spend_degraded: spendCapReached(localSpendLedgerStore, Date.now()),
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
    let url: string;
    try {
      url = await this.deps.synthUrl(answer.text);
    } catch {
      this.suggestionPhase = 'idle';
      this.notify();
      return;
    }
    if (this.closed || this.endedKind !== null) {
      this.suggestionPhase = 'idle';
      return;
    }
    const item: AudibleItem = {
      id: `route-suggestion-${++runnerSeq}`,
      kind: 'answer',
      label: answer.kind === 'pick' ? `Suggestion — ${answer.candidate.name}` : 'Suggestion',
      source: { kind: 'url', url },
      durationSec: estimateDurationSec(answer.text),
      attempts: 0,
      settled: false,
      onSettle: rec => {
        this.deps.onEvent?.('suggestion_playback', {
          completed: rec.completed,
          voice: rec.sounded ? 'gemini' : 'none',
          sounded_ms: Math.round(rec.soundedMs),
          attempts: item.attempts,
          place_id: pickId,
        });
        if (rec.sounded && pickId !== null) this.suggestionsAnsweredCount += 1;
        this.suggestionPhase = 'idle';
        this.notify();
      },
    };
    // Earl's reaction beat (Slice 9, integration rule): ONE
    // beat after Miles' answer, only on a real pick — never
    // on a sponsored pick (sponsored = Earl absent), never in
    // Family mode (duo off), never beside solemn ground (the
    // last sounded story memorial/climax). Earl's render
    // failure degrades to Miles alone: a missing beat is
    // invisible. enqueueNext unshifts, so Earl is queued
    // FIRST and Miles' answer lands ahead of him — Miles
    // speaks, then Earl reacts.
    let earlItem: AudibleItem | null = null;
    if (
      answer.kind === 'pick' &&
      !answer.sponsored &&
      this.deps.synthEarlUrl &&
      this.plan &&
      this.plan.audience !== 'family'
    ) {
      const lastEntry = this.lastSoundedStoryId
        ? this.entries.find(e => e.planItem.id === this.lastSoundedStoryId)
        : undefined;
      const solemn = lastEntry ? this.planItemSolemn(lastEntry.planItem) : false;
      if (!solemn) {
        const beat = earlSuggestionBeat(intent, false, this.duoBeatCount);
        if (beat) {
          try {
            const earlUrl = await this.deps.synthEarlUrl(beat);
            if (!this.closed && this.endedKind === null) {
              this.duoBeatCount += 1;
              earlItem = {
                id: `route-duo-suggestion-${++runnerSeq}`,
                kind: 'answer',
                label: 'Earl — reaction',
                source: { kind: 'url', url: earlUrl },
                durationSec: earlDurationSec(beat),
                attempts: 0,
                settled: false,
                onSettle: rec => {
                  this.deps.onEvent?.('duo_line', {
                    stage: rec.sounded ? 'sounded' : 'dropped',
                    role: 'suggestion',
                    member_id: null,
                    item_id: earlItem?.id ?? null,
                    mode: 'route',
                  });
                },
              };
            }
          } catch {
            earlItem = null; // verification gate / render failure: Miles alone
          }
        }
      }
    }
    if (this.closed || this.endedKind !== null) {
      this.suggestionPhase = 'idle';
      return;
    }
    if (earlItem) this.player.enqueueNext(earlItem);
    this.player.enqueueNext(item);
    this.notify();
  }

  /**
   * The listener's verdict on the pending pick (Accept /
   * No-thanks). Mirrors freeform: 'asked-another' comes only
   * from a subsequent ask, and a SOLICITED pick pending at
   * tour end files nothing. A PROPOSED pick (Slice 5)
   * resolves on its own channel's vocabulary — and one still
   * pending at tour end goes to the tray instead.
   */
  resolveSuggestion(outcome: Exclude<SuggestionOutcome, 'asked-another'>): boolean {
    if (!this.pendingSuggestion) return false;
    const pending = this.pendingSuggestion;
    this.pendingSuggestion = null;
    if (pending.source === 'proposed') {
      resolveProposalRecord(localProposalStore, pending.placeId, outcome);
      this.deps.onEvent?.('proposal_outcome', {
        outcome,
        place_id: pending.placeId,
        intent: pending.intent,
        surface: 'drive',
        flavor: pending.flavor,
      });
    } else {
      this.deps.onEvent?.('suggestion_outcome', {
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
    this.deps.onEvent?.('proposal_trayed', {
      place_id: this.pendingSuggestion.placeId,
      flavor: this.pendingSuggestion.flavor,
    });
    this.pendingSuggestion = null;
  }

  /**
   * The current plan's story subjects as normalized name
   * keys — the callback flavor's heard evidence in route
   * mode, in two strengths. ALL seated subjects (played or
   * not) exclude a candidate at ARM time: today's episode
   * owns those stories, and proposing one as "still
   * unheard" while it stands in this drive's own plan would
   * be wrong-footed even before it sounds. PLAYED subjects
   * are the SPEAK-time evidence: the story has now actually
   * been heard. (The cross-drive ledger is applied where it
   * lives — in derivation, via the records themselves; see
   * placeMemory.ts rule (b).)
   */
  private planSubjectNameKeys(playedOnly: boolean): Set<string> {
    const out = new Set<string>();
    if (!this.plan) return out;
    for (const it of this.plan.items) {
      if (it.kind !== 'story' || !it.unit) continue;
      if (playedOnly && !this.playedStoryIds.has(it.unit.id)) continue;
      out.add(normalizePlaceName(it.unit.placeName));
    }
    return out;
  }

  /** Memorial or climax: the solemn material a proposal may not neighbor. */
  private planItemSolemn(item: PlanItem): boolean {
    if (item.climax === true || item.portalClimax === true) return true;
    if (!item.unit) return false;
    if (this.plan && this.plan.climaxUnitId !== null && this.plan.climaxUnitId === item.unit.id) {
      return true;
    }
    return memorialFor(item.unit.placeKey, item.unit.angle);
  }

  /** The next story-kind plan item after `item`, in plan order (tissue skipped). */
  private nextStoryItem(item: PlanItem): PlanItem | null {
    if (!this.plan) return null;
    const idx = this.plan.items.indexOf(item);
    if (idx < 0) return null;
    for (let i = idx + 1; i < this.plan.items.length; i++) {
      if (this.plan.items[i].kind === 'story') return this.plan.items[i];
    }
    return null;
  }

  /**
   * Estimated seconds of drive left: path remaining over
   * the sampled progress rate. Null when no trustworthy rate
   * stands (the last-minutes fence then cannot trigger —
   * an estimate is never fabricated for a fence).
   */
  private remainingRouteSec(): number | null {
    if (!this.plan) return null;
    const rate = this.suppressionRatePerSec(Date.now());
    if (rate === null) return null;
    const left = pathLengthM(this.plan.path) - this.lastProgress;
    return left <= 0 ? 0 : left / rate;
  }

  /**
   * The seam engine, run at every sounded story settle —
   * a story boundary the listener experienced. Two stages,
   * one action per boundary (proposals.ts): SPEAK an armed
   * selection (seam judge + speak-time freshness, re-run
   * against this boundary's real neighbors), or ARM the
   * next selection (async: supply + compose + pre-render).
   * Behind the suggestion gate throughout — with no supply
   * dep, or a bed declaring Driving, this never acts.
   */
  private evaluateProposalSeam(settledItem: PlanItem): void {
    if (!this.plan || this.closed || this.endedKind !== null || this.closing || this.heldStart) return;
    if (!this.suggestionAvailable()) return;

    if (this.armedProposal) {
      const armed = this.armedProposal;
      this.armedProposal = null;
      const armedPlaceId = armed.flavor === 'place' ? armed.pick.candidate.placeId : armed.callback.placeId;
      const remainingSec = this.remainingRouteSec();
      const next = this.nextStoryItem(settledItem);
      const verdict = judgeProposalSeam({
        seam: 'story-boundary',
        tourAgeMs: this.startStamp !== null ? Date.now() - this.startStamp : 0,
        remainingMs: remainingSec !== null ? remainingSec * 1000 : null,
        prevSolemn: this.planItemSolemn(settledItem),
        nextSolemn: next ? this.planItemSolemn(next) : false,
        // The runner follows a path, not turn-by-turn steps:
        // no maneuver-proximity signal exists in v1, so the
        // story-boundary seam is the whole discipline (the
        // plan's stated fallback for this fence).
        interchangeNear: false,
        proposalsUsed: this.proposalsUsed,
        channelBusy:
          this.suggestionPhase !== 'idle' || this.qaPhase !== 'idle' || this.pendingSuggestion !== null,
      });
      if (!verdict.ok) {
        this.deps.onEvent?.('proposal_suppressed', {
          reason: verdict.reason,
          place_id: armedPlaceId,
          flavor: armed.flavor,
        });
        return;
      }
      // The speak-time re-judgment is flavor-shaped: a place
      // on its hours, a callback on its heard state (the
      // plan's played subjects are the evidence here).
      if (armed.flavor === 'place') {
        const fresh = judgeCandidateAtSpeak(armed.pick.candidate, Date.now());
        if (!fresh.ok) {
          this.deps.onEvent?.('proposal_dropped', {
            reason: fresh.reason,
            place_id: armedPlaceId,
            flavor: armed.flavor,
          });
          return;
        }
      } else {
        const fresh = judgeCallbackAtSpeak(armed.callback, this.planSubjectNameKeys(true));
        if (!fresh.ok) {
          this.deps.onEvent?.('proposal_dropped', {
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

    // ARM stage: async, and only into an idle channel — the
    // cap counts speech, so an unspoken drive may re-select
    // at a later boundary, but never over an undecided pick
    // or an in-flight interruption.
    if (this.proposalsUsed >= MAX_UNSOLICITED_PROPOSALS_PER_DRIVE) return;
    if (this.proposalSelecting) return;
    if (this.suggestionPhase !== 'idle' || this.qaPhase !== 'idle' || this.pendingSuggestion) return;
    this.proposalSelecting = true;
    void this.armProposal();
  }

  /**
   * Selection: ask the supply for the standing pool (the
   * Slice 4 anchors — position + destination), compose the
   * one pick, and pre-render its line. Any failure — supply,
   * an honest none-answer, synthesis — arms nothing: silence
   * is the correct output, and a later boundary may try
   * again while the cap stands unspent.
   */
  private async armProposal(): Promise<void> {
    try {
      const anchors: EventAnchor[] = [];
      if (this.bedLastPos) anchors.push({ lat: this.bedLastPos.lat, lng: this.bedLastPos.lng, kind: 'position' });
      if (this.plan) anchors.push({ lat: this.plan.destination.lat, lng: this.plan.destination.lng, kind: 'destination' });
      const pool = await this.deps.suggestionCandidates!(anchors);
      if (this.closed || this.endedKind !== null) return;
      const excluded = new Set<string>([...this.suggestedPlaceIds, ...this.proposalPlaceIds]);
      const answer = composeSuggestion(pool, {
        intent: 'any',
        nowMs: Date.now(),
        match: matchInputs(),
        constraints: getConstraints(),
        excludePlaceIds: excluded,
        // The composer's two-pick cap is the SOLICITED
        // channel's accounting; the proposal cap is the
        // seam judge's (see evaluateProposalSeam).
        picksUsed: 0,
        kidsInCar: this.deps.kidsStopFilter === true,
      });
      if (answer.kind === 'pick') {
        const url = await this.deps.synthUrl(answer.recommendation);
        if (this.closed || this.endedKind !== null) return;
        // Earl's reaction beat, pre-rendered beside the pick
        // (Slice 9): never on a sponsored pick, never in
        // Family mode; a failed render arms without him.
        let earlUrl: string | null = null;
        let earlText: string | null = null;
        if (!answer.sponsored && this.deps.synthEarlUrl && this.plan?.audience !== 'family' && !this.deps.kidsStopFilter) {
          const beat = earlSuggestionBeat('any', false, this.duoBeatCount);
          if (beat) {
            try {
              earlUrl = await this.deps.synthEarlUrl(beat);
              earlText = beat;
              this.duoBeatCount += 1;
            } catch {
              earlUrl = null;
            }
          }
        }
        if (this.closed || this.endedKind !== null) return;
        this.armedProposal = { flavor: 'place', pick: answer, url, earlUrl, earlText };
        return;
      }
      // The priority rule (placeMemory.ts): the callback
      // flavor arms ONLY when the pool composed no pick — a
      // perishable place recommendation always outranks an
      // evergreen memory. (A supply FAILURE is not a
      // none-answer: it lands in the catch below and arms
      // nothing, exactly as Slice 5 left it — the callback
      // fills an honest empty pool, not an outage.) The
      // derivation's heard evidence here is the plan itself:
      // every seated subject is excluded, played or not —
      // today's episode owns those stories.
      if (this.deps.placeMemoryRecords) {
        const candidates = deriveCallbackCandidates(
          this.deps.placeMemoryRecords(),
          this.planSubjectNameKeys(false),
          Date.now(),
          { excludePlaceIds: excluded },
        );
        if (candidates.length > 0) {
          const callback = candidates[0];
          const url = await this.deps.synthUrl(callback.line);
          if (this.closed || this.endedKind !== null) return;
          // Earl's grievance beat, pre-rendered beside the
          // callback (Slice 9): the bridge took his ferry —
          // a callback is where his complaint belongs. Never
          // in Family mode; a failed render arms without him.
          let earlUrl: string | null = null;
          let earlText: string | null = null;
          if (this.deps.synthEarlUrl && this.plan?.audience !== 'family') {
            const beat = earlCallbackBeat(this.duoBeatCount);
            if (beat) {
              try {
                earlUrl = await this.deps.synthEarlUrl(beat);
                earlText = beat;
                this.duoBeatCount += 1;
              } catch {
                earlUrl = null;
              }
            }
          }
          if (this.closed || this.endedKind !== null) return;
          this.armedProposal = { flavor: 'place-memory', callback, url, earlUrl, earlText };
        }
      }
    } catch {
      /* selection failed: silence, never a fabricated proposal */
    } finally {
      this.proposalSelecting = false;
    }
  }

  /**
   * Speak an armed proposal: ONE line (the composer's
   * recommendation — reason + detour + time fact; the
   * solicited off-ramp is not spoken, because a proposal's
   * off-ramp is ignoring it), inserted at the head of the
   * promised FIFO exactly like a solicited answer, so it
   * sounds at this boundary. Zero required interaction: the
   * pick becomes the pending suggestion (the Ask sheet's
   * outcome row is its decision surface), and undecided at
   * tour end means the tray, never an inferred verdict.
   */
  private speakProposal(
    armed:
      | { flavor: 'place'; pick: SuggestionPick; url: string; earlUrl?: string | null; earlText?: string | null }
      | { flavor: 'place-memory'; callback: CallbackCandidate; url: string; earlUrl?: string | null; earlText?: string | null },
  ): void {
    // Both flavors normalize to the one spoken shape (the
    // freeform engine's speakProposal is the mirror): a
    // place speaks the composer's recommendation; a callback
    // speaks its composed memory line and carries no hours,
    // no detour, no sponsor — passedAt carries the pass.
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
            hoursFetchedAt: Date.now(),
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
      offeredAt: Date.now(),
      sessionId: this.deps.episodeIds?.tourId ?? null,
      state: 'spoken',
      flavor: armed.flavor,
      passedAt: spoken.passedAt,
    });
    this.deps.onEvent?.('proposal_offered', {
      place_id: spoken.placeId,
      candidate_kind: spoken.kind,
      reason_codes: spoken.reasonCodes,
      primary_reason: spoken.primaryReason,
      sponsored: spoken.sponsored,
      detour_minutes: spoken.detourMinutes,
      flavor: armed.flavor,
      spend_degraded: spendCapReached(localSpendLedgerStore, Date.now()),
    });
    const item: AudibleItem = {
      id: `route-proposal-${++runnerSeq}`,
      kind: 'answer',
      label: `Suggestion — ${spoken.name}`,
      source: { kind: 'url', url: armed.url },
      durationSec: estimateDurationSec(spoken.line),
      attempts: 0,
      settled: false,
      onSettle: rec => {
        this.deps.onEvent?.('proposal_playback', {
          completed: rec.completed,
          voice: rec.sounded ? 'gemini' : 'none',
          sounded_ms: Math.round(rec.soundedMs),
          attempts: item.attempts,
          place_id: spoken.placeId,
          flavor: armed.flavor,
        });
        if (rec.sounded) this.proposalsSpokenCount += 1;
        this.suggestionPhase = 'idle';
        this.notify();
      },
    };
    // The channel's one-interruption rule covers proposals
    // too: while this line sounds, no ask can queue behind it.
    this.suggestionPhase = 'answering';
    // Earl's beat rides behind Miles' line (Slice 9):
    // enqueueNext unshifts, so Earl queues first and Miles'
    // proposal lands ahead of him.
    if (armed.earlUrl && armed.earlText) {
      const beatText = armed.earlText;
      {
        const earlItem: AudibleItem = {
          id: `route-duo-proposal-${++runnerSeq}`,
          kind: 'answer',
          label: 'Earl — reaction',
          source: { kind: 'url', url: armed.earlUrl },
          durationSec: earlDurationSec(beatText),
          attempts: 0,
          settled: false,
          onSettle: rec => {
            this.deps.onEvent?.('duo_line', {
              stage: rec.sounded ? 'sounded' : 'dropped',
              role: armed.flavor === 'place' ? 'suggestion' : 'callback',
              member_id: null,
              item_id: earlItem.id,
              mode: 'route',
            });
          },
        };
        this.player.enqueueNext(earlItem);
      }
    }
    this.player.enqueueNext(item);
    this.notify();
  }

  /** User ends the route: teardown, no sign-off line, owed state kept if already set. */
  endTour(): void {
    // A SOLICITED pick still pending files NO outcome (Slice
    // 4): unmeasured is honest — a dismissal is never inferred
    // from the tour simply ending. A PROPOSED pick (Slice 5)
    // goes to the arrival tray instead (see close()).
    this.trayPendingProposal();
    this.pendingSuggestion = null;
    this.armedProposal = null;
    // An End Tour on a tour that actually began still concludes
    // a drive (addendum 2): file its record from the standing
    // accounting before teardown. A never-begun plan (the
    // manifest hold, backed out of) concludes nothing and files
    // nothing; a tour already closed out filed its record there.
    if (this.begun && this.plan && !this.closed) {
      const unplayed = this.plan.items
        .filter(it => it.kind === 'story' && it.unit && !this.playedStoryIds.has(it.unit.id))
        .map(it => it.unit as LibraryUnit);
      this.writeDriveRecord(unplayed);
    }
    // Episode capture (Nov 4, 2026): a user end files the
    // outcome row whenever a plan exists — begun (the drive's
    // partial accounting) or backed out of the manifest card
    // unbegun (played empty, end 'user-ended'). A tour that
    // already closed out filed its row in close(); the
    // once-guard makes this a no-op there.
    if (this.plan) this.fileEpisodeOutcome('user-ended');
    this.endedKind = this.endedKind ?? 'user-ended';
    this.closed = true;
    this.player.teardown();
    // Ambient bed: ~1.5 s fade + full stop on End Tour (scope §5).
    this.bed?.stop(1500);
    this.notify();
  }
}
