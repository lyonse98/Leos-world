import { useEffect, useRef, useState } from 'react';
import { Play, Pause, Square, Send, MapPin, MessageCircle, Volume2, Waves, Bookmark, Pencil, X, Check } from 'lucide-react';
import { Tour, type TourView } from './core/tour';
import { createBrowserAudio } from './core/player';
import { isTesterUnlocked, tryTesterUnlock } from './core/accessGate';
import { getProfile, matchInputs, observeThreadPick, setSeedState, shouldOfferSeed } from './core/profile';
import {
  defaultRiderPreset,
  inferenceScaleFor,
  loadRiderPresets,
  mergePresetTopics,
  riderAckLine,
  riderPresetClass,
  type RiderPreset,
  type RiderPresetState,
} from './core/riderPresets';
import { RiderChips, RiderPresetEditor } from './riderPresetUi';
import { isKidAngle, kidGateOpen } from './core/kidAngles';
import { SeedCard, YourMilesScreen } from './profileUi';
import { LookupSeat } from './lookupUi';
import { usePosition, useWakeLock } from './hooks';
import {
  assessThreadCarried,
  budgetSecFor,
  buildWrapUpContext,
  composeRoutePlan,
  computeRoute,
  distanceToPathM,
  estimateDurationSec,
  familyHardExcluded,
  fetchHeardAwareCandidates,
  generatedKidForAudioPath,
  generatedRatingForAudioPath,
  haversineM,
  heardKeysForStories,
  isRouteModeEnabled,
  isShortCutAngle,
  memberFetchSizing,
  orderFetchCandidates,
  parseRouteInput,
  partitionRoutePools,
  qaGateOpen,
  qualifyingForkAlternatives,
  resolveDestination,
  resolveThreadCandidates,
  resolveToneSuggestion,
  duoGateOpen,
  routeOptionLabel,
  seatDoorGateOpen,
  seatWovenMembers,
  selectMemberFetchEntries,
  suggestionGateOpen,
  threadOptionLabel,
  toneOptionLabel,
  wovenIndexSupportByTopic,
  WOVEN_MEMBER_CAP,
  type ComputedRouteOption,
  type GeocodedDestination,
  type LibraryUnit,
  type PlanItem,
  type RouteAudience,
  type RouteChoiceRecord,
  type SeatContextCarry,
  type ThreadCandidate,
  type ThreadChoice,
  type ThreadMenuRecord,
  type ToneAlternative,
  type ToneMenuRecord,
  type ToneSource,
  type TourMode,
} from './core/routeMode';
import {
  advanceRouteBuildStage,
  routeBuildFailure,
  routeBuildUiState,
  RoutePlanRunner,
  routeStartButtonState,
  routeTransportButtons,
  ROUTE_BUILD_STAGE_LABELS,
  type RouteBuildFailure,
  type RouteBuildStage,
  type RouteRunnerView,
} from './core/routePlayback';
import { finishLiveRenderBlob, decodeWavPcm16, findSilenceSpans } from './core/audioFinish';
import type { DuoSilenceMap } from './core/duo';
import { discoverEventCandidates, type EventAnchor } from './core/currentEvents';
import { combinedEventsFeed } from './core/ticketmasterFeed';
import type { SuggestionIntent } from './core/suggestions';
import {
  judgeTrayRecord,
  loadProposalRecords,
  localProposalStore,
  resolveProposalRecord,
  type ProposalRecord,
} from './core/proposals';
import {
  DEFAULT_NARRATION_VOICE,
  narrationRequest,
  wrapUpTextFor,
  type NarrationDeps,
} from './core/narration';
import { discoverGapSubjects, fillRouteGaps, type GapFillDeps } from './core/routeGapFill';
import { generateColorPiecesOnly, stageHumorBankDraws } from './core/routeColor';
import { SessionAuthority, type SessionClaim } from './core/sessionAuthority';
import { buildManifest, originAreaName, type RouteManifest } from './core/routeManifest';
import {
  humorCooldownLineIds,
  loadDriveRecords,
  normalizePlaceName,
  saveDriveRecord,
  stillOwedSubjects,
} from './core/routeHistory';
import { expandShortCutHeard, shortCutDurationSecFor, shortCutTwinIdFor } from './data/shortCuts';
import { tagsFor } from './data/routeTags';
import { presenceFor, wovenEligibleFor } from './data/routePresence';
import { memorialFor } from './data/routeMemorial';
import { datesFor } from './data/storyDates';
import { dayBankFor, monthDayOf } from './core/onThisDay';
import { loadAmbientEnabled, saveAmbientEnabled } from './core/ambience';
import {
  BUILD_ID,
  bucketUrl,
  captureRouteEpisode,
  deviceKey,
  emitEvent,
  fetchHeardStoryTexts,
  fetchHeardTellings,
  fetchHeardTopics,
  fetchHostedFillerRows,
  fetchKidPoolRows,
  fetchLibraryIndex,
  fetchLibraryRow,
  ingestRouteGapStory,
  writeGeneratedStoryText,
  lsGet,
  lsSet,
  recordHeard,
} from './core/backend';
import { deliverEpisodeCapture } from './core/episodeCapture';
import {
  generateAnswerText,
  generateDuoLinesText,
  generateStoryText,
  synthesizeEarlSpeech,
  synthesizeSpeech,
} from './core/gemini';
import { applyDuoToPlan } from './core/duo';
import {
  addEpisodeColorPieces,
  applyEpisodePieces,
  classifyEpisodeFetchFailure,
  createRouteEpisode,
  enableRoutePush,
  failureLabel,
  fetchRouteEpisode,
  fetchRouteEpisodeDetailed,
  forgetEpisodeId,
  latestEpisodeForDevice,
  markEpisodeDriven,
  mergeColorPiecesIntoPlan,
  preloadEpisode,
  pushState,
  rememberEpisodeId,
  rememberedEpisodeDestination,
  rememberedEpisodeId,
  syncRoutePush,
  type RouteEpisode,
} from './core/routeEpisode';
import {
  addDestination,
  findDuplicate,
  loadSavedDestinations,
  removeDestination,
  renameDestination,
  storeSavedDestinations,
  touchDestination,
  type SavedDestination,
  type SavedDestinationInput,
} from './core/savedRoutes';
import { LEO_QA_MODEL_ID } from './services/leoPersona';
import { SIT_DOWN_CHOICES, composeSitDownEpisode, type SitDownChoice } from './core/sitDown';

/**
 * Route-mode flag (v16.1, Nov 2, 2026): defaults ON on this branch
 * so Erik's branch-switch publish shows the mode box with no env
 * fiddling; VITE_ROUTE_MODE=0 restores the exact v15 landing (no
 * mode box, no intake form, freeform only). The freeform engine is
 * never touched by route code — route tours run on RoutePlanRunner,
 * a thin shell over the same Player.
 */
const ROUTE_MODE_ENABLED = isRouteModeEnabled(
  import.meta.env.VITE_ROUTE_MODE as string | undefined,
);

/**
 * Duo silence lane (v16.2 Slice 9.5): a woven member's
 * measured audio shape for the duo pass's split decision —
 * the shelf file fetched once, PCM-decoded, and scanned for
 * its verified silences. Cached per audio path for the
 * session (a member's shape never changes mid-drive, and
 * the cache is small: a handful of members per episode).
 * ANY failure — no path, a network miss, an undecodable
 * file — resolves null, and the duo pass cluster-stages
 * that member exactly as Slice 9 built. The fetch races
 * nothing: it runs inside the plan build, beside the duo's
 * line generation, and the opening never waits on it (the
 * duo pass runs after the plan's shape is final).
 */
const duoSilenceCache = new Map<string, Promise<DuoSilenceMap | null>>();
function duoSilenceFor(audioPath: string | null): Promise<DuoSilenceMap | null> {
  if (!audioPath) return Promise.resolve(null);
  const cached = duoSilenceCache.get(audioPath);
  if (cached) return cached;
  const pending = (async (): Promise<DuoSilenceMap | null> => {
    try {
      const res = await fetch(bucketUrl(audioPath));
      if (!res.ok) return null;
      const pcm = decodeWavPcm16(new Uint8Array(await res.arrayBuffer()));
      if (!pcm || pcm.channels.length === 0 || pcm.sampleRate <= 0) return null;
      const frames = pcm.channels[0]?.length ?? 0;
      if (frames === 0) return null;
      return { totalSec: frames / pcm.sampleRate, silences: findSilenceSpans(pcm) };
    } catch {
      return null;
    }
  })();
  if (duoSilenceCache.size > 32) duoSilenceCache.clear();
  duoSilenceCache.set(audioPath, pending);
  return pending;
}

/**
 * Drive-record store (addendum 2): the shell's own localStorage
 * helpers — client-side only, like the rest of the local state.
 * A failed read degrades to "no prior drives", never an error.
 */
const driveRecordStore = {
  read: () => lsGet('routeDrives'),
  write: (value: string) => lsSet('routeDrives', value),
};

/**
 * Q&A gate (v16 phase 2 — Erik, Nov 3, 2026, activating the Nov 2
 * mode ruling): Q&A is available if and only if the ride's DECLARED
 * mode is Passenger/Walking. The Nov 2 liability suspension lifted
 * for passengers and walkers only; Driving keeps the suspension's
 * exact behavior — no question surface anywhere, and no component
 * can reach the question pipeline (the submit handlers refuse, and
 * a driving route runner never receives an answer generator).
 * The gate is qaGateOpen(ROUTE_MODE_ENABLED, rideMode) from
 * routeMode.ts: flag off (the v15 landing has no mode box, so no
 * mode is ever declared) also keeps Q&A off. The freeform pipeline
 * itself (Tour.submitQuestion and everything downstream, including
 * serialization and the welcome discharge) was left intact and
 * dormant in the engine through the suspension; phase 2 only
 * re-wires the App layer to it under this gate.
 */

type Pose = 'idle' | 'speaking' | 'listening' | 'thinking' | 'wave' | 'pointing' | 'liked';

/**
 * Miles in his world (Erik, Nov 2, 2026 ~12:03 — UI/presentation
 * only): the pose renders started life as square RGB images with a
 * baked-in background and no alpha, so dropping one into a flex slot
 * read as "a box with Miles in it" — a JPG in a frame. First pass
 * dissolved the square in feather masks; this pass removes the
 * background for real: MilesFigure renders the transparent CUTOUTS
 * (public/miles/miles-<pose>-cut.webp, generated from the approved
 * renders by scripts/assets/make-cutouts.py — same art, alpha
 * channel, cropped to the full head-to-waist bust). No masks remain
 * on the figure: a soft drop shadow is legitimate again because it
 * now traces HIM, not a rectangle. He stands inside a layered
 * CSS/SVG scene (sky wash, sun disc, sage hill silhouettes, a road
 * ribbon and ground plane with a soft contact shadow) shared by the
 * gate, the landing, and the tour screen. Pose selection and every
 * behavior around this component are unchanged.
 */
function MilesFigure({ pose, large, tour }: { pose: Pose; large?: boolean; tour?: boolean }) {
  const sizeClass = tour ? 'h-[min(62vh,36rem)]' : large ? 'h-64 sm:h-80' : 'h-44 sm:h-56';
  return (
    <div className={`relative w-full overflow-x-clip ${sizeClass}`}>
      {/* The world he stands in — decorative only, pointer-events
          none throughout. The clip layer keeps the scene's bleed
          from ever widening the page, and its own radial mask
          dissolves the scene's edges into the app ground. */}
      <div aria-hidden="true" className="pointer-events-none absolute -inset-x-5 top-0 bottom-0 z-0 sm:-inset-x-8">
        <div className="miles-scene-clip absolute inset-0 overflow-hidden">
          <div className="miles-sky absolute -inset-x-[10%] -top-[14%] bottom-[4%]" />
          <div
            className={`miles-sun absolute rounded-full ${
              tour ? 'top-[1%] right-[4%] h-48 w-48' : 'top-[3%] right-[8%] h-32 w-32'
            }`}
          />
          <svg
            className={`absolute left-1/2 -translate-x-1/2 ${tour ? 'bottom-[8%] w-[175%]' : 'bottom-[10%] w-[155%]'}`}
            viewBox="0 0 600 180"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              d="M0 112 C70 74 148 122 228 94 C308 66 388 114 468 86 C528 65 572 84 600 74 L600 180 L0 180 Z"
              fill="#6d8a63"
              fillOpacity="0.16"
            />
            <path
              d="M0 140 C86 106 168 150 258 126 C348 102 430 148 518 120 C556 108 584 116 600 110 L600 180 L0 180 Z"
              fill="#4f6b47"
              fillOpacity="0.2"
            />
          </svg>
          <div className="miles-ground absolute -bottom-[8%] left-1/2 h-[36%] w-[135%] -translate-x-1/2" />
          <div
            className={`miles-road absolute -bottom-[5%] left-1/2 -translate-x-1/2 ${
              tour ? 'h-[34%] w-[58%]' : 'h-[30%] w-[52%] opacity-80'
            }`}
          />
          <div className="absolute bottom-[2.5%] left-1/2 h-[6%] w-[54%] -translate-x-1/2 rounded-[100%] bg-ink/20 blur-md" />
        </div>
      </div>

      {/* The figure himself: the transparent cutout, bottom-anchored
          at full height so the whole head-to-waist bust is always
          visible — the container never crops his torso. The drop
          shadow follows his silhouette (hair, arms, pointing hand),
          which is what grounds him in the scene; the elliptical
          contact shadow in the scene layer sits under his waist. */}
      <div className="absolute inset-0 z-10 flex items-end justify-center">
        <img
          src={`/miles/miles-${pose}-cut.webp`}
          alt="Miles, your tour guide"
          className="relative h-full w-auto max-w-none object-contain select-none [filter:drop-shadow(0_10px_16px_rgba(21,34,45,0.22))]"
          draggable={false}
        />
      </div>
    </div>
  );
}

/**
 * The Q&A form — text only (Erik's Oct 29 decision; voice /
 * hold-to-talk stays removed). Rendered ONLY when the phase-2
 * declared-mode gate is open (Passenger/Walking), inside the Ask
 * sheet on the tour screens. In Driving mode — and on the
 * flag-off v15 landing's tours — this component never mounts, so
 * no question input, hint, or submit affordance exists. Styling
 * follows the Nov 2 friendliness pass (cream card, pill input,
 * ink button), replacing the pre-suspension dark chrome.
 */
function QuestionForm({
  question,
  qaLocked,
  qaPhase,
  onQuestionChange,
  onFocusChange,
  onSubmit,
}: {
  question: string;
  qaLocked: boolean;
  qaPhase: TourView['qaPhase'];
  onQuestionChange: (q: string) => void;
  onFocusChange: (focused: boolean) => void;
  onSubmit: (e: React.FormEvent) => void;
}) {
  return (
    <form onSubmit={onSubmit} className="w-full">
      <div
        className={`flex items-center gap-2 rounded-full border-2 bg-white py-1.5 pr-1.5 pl-5 ${
          qaLocked ? 'border-sage/20 opacity-60' : 'border-sage/30'
        }`}
      >
        <input
          value={question}
          onChange={e => onQuestionChange(e.target.value)}
          onFocus={() => onFocusChange(true)}
          onBlur={() => onFocusChange(false)}
          disabled={qaLocked}
          placeholder={
            qaLocked
              ? qaPhase === 'generating'
                ? 'Miles is answering…'
                : 'One question at a time…'
              : 'Ask Miles about this place…'
          }
          className="w-full bg-transparent text-sm text-ink placeholder:text-inksoft/50 focus:outline-none"
          maxLength={300}
        />
        <button
          type="submit"
          disabled={qaLocked || question.trim().length === 0}
          aria-label="Ask"
          className="rounded-full bg-ink p-2.5 text-cream shadow-md shadow-ink/20 transition enabled:hover:bg-sagedeep disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </div>
      <p className="mt-1.5 text-center text-[11px] text-inksoft">
        Type a question — Miles answers one at a time, then the tour rolls on.
      </p>
    </form>
  );
}

/**
 * The suggestion panel (v16.2 Slice 4) — the solicited-
 * suggestion surface, rendered ONLY when the suggestion gate
 * is open (Passenger/Walking), inside the Ask sheet above the
 * question form. In Driving mode this component never mounts:
 * no chips, no outcome row, no surface at all. The ask is a
 * tap, not a text field — three intents, one at a time; a
 * delivered pick shows its outcome row (Sounds good / Another
 * / No thanks) until the listener rules on it or asks again.
 * Deliberately separate from the QuestionForm: suggestions
 * are not questions, and neither surface borrows the other's
 * state.
 */
function SuggestionPanel({
  suggestion,
  onAsk,
  onResolve,
}: {
  suggestion: TourView['suggestion'];
  onAsk: (intent: SuggestionIntent) => void;
  onResolve: (outcome: 'accepted' | 'dismissed') => void;
}) {
  const busy = suggestion.phase !== 'idle';
  const chip = (intent: SuggestionIntent, label: string) => (
    <button
      type="button"
      disabled={busy}
      onClick={() => onAsk(intent)}
      className="flex-1 whitespace-nowrap rounded-full bg-sage/25 px-3 py-2.5 text-sm font-bold text-ink transition hover:bg-sage/40 active:scale-[0.99] disabled:opacity-50"
    >
      {label}
    </button>
  );
  return (
    <div className="mb-3 border-b border-ink/10 pb-3">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-sagedeep">Need a stop?</p>
      <div className="mt-2 flex gap-2">
        {chip('food', 'Food')}
        {chip('drink', 'Drink')}
        {chip('do', 'Something to do')}
      </div>
      {suggestion.pending && (
        <div className="mt-3 rounded-3xl bg-cream2/80 px-4 py-3">
          <p className="text-sm font-semibold text-ink">
            Miles suggested <span className="font-black">{suggestion.pending.name}</span>
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              onClick={() => onResolve('accepted')}
              className="min-w-0 flex-1 whitespace-nowrap rounded-full bg-ink px-2 py-2 text-sm font-bold text-cream transition hover:bg-sagedeep active:scale-[0.99]"
            >
              Sounds good
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => suggestion.pending && onAsk(suggestion.pending.intent)}
              className="min-w-0 flex-1 whitespace-nowrap rounded-full bg-sage/25 px-2 py-2 text-sm font-bold text-ink transition hover:bg-sage/40 active:scale-[0.99] disabled:opacity-50"
            >
              Another
            </button>
            <button
              type="button"
              onClick={() => onResolve('dismissed')}
              className="min-w-0 flex-1 whitespace-nowrap rounded-full bg-cream px-2 py-2 text-sm font-bold text-ink transition hover:bg-sage/25 active:scale-[0.99]"
            >
              No thanks
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Why Miles proposed a place, in plain words (the composer's reason vocabulary). */
const TRAY_REASON_LABELS: Record<string, string> = {
  'profile-match': 'Matches your tastes',
  'closes-soon': 'Was closing soon',
  'shelf-story': 'A place Miles has a story about',
  'top-rated': 'Top-rated nearby',
  nearby: 'Right nearby',
  'open-now': 'Open now',
  'place-memory': 'A story you passed, still unheard',
};

/**
 * The proposal's time fact, rendered for a STOPPED reader:
 * an entry whose window has passed says so plainly — an
 * expired entry never renders as a live claim.
 */
function trayTimeLabel(record: ProposalRecord, expired: boolean): string {
  // A place-memory entry (Slice 6) has no hours to expire —
  // its claim is the unheard story. Heard since = caught up;
  // still unheard = the pass fact, in the pass's own month.
  if (record.flavor === 'place-memory') {
    if (expired) return 'You heard this story on a later drive — all caught up';
    if (record.passedAt !== null) {
      const passed = new Date(record.passedAt);
      const month = new Intl.DateTimeFormat('en-US', { month: 'long' }).format(passed);
      const when =
        passed.getFullYear() === new Date().getFullYear() ? `in ${month}` : `in ${month} ${passed.getFullYear()}`;
      return `Passed on a drive ${when} — its story is still unheard`;
    }
    return 'A story you passed — still unheard';
  }
  if (record.closesAtMs !== null) {
    const until = new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit' }).format(
      new Date(record.closesAtMs),
    );
    return expired ? `Was open until ${until} — that window has passed` : `Open until ${until}`;
  }
  return expired ? 'Its hours are too old to vouch for now' : 'Open around the clock';
}

/**
 * The arrival tray (v16.2 Slice 5): proposals the listener
 * didn't decide while moving, carried to the stopped-state
 * landing — "triage while moving, decide when stopped".
 * Entries re-judge freshness on every render (and on a
 * 30-second tick while the landing stands): an expired
 * entry stays visible but inert — it renders as expired,
 * never as a live claim. Accepting saves the place and
 * files the outcome; it never re-plans anything. Mounted
 * only behind the suggestion gate, so in Driving there is
 * no tray at all.
 */
function SuggestionTray({
  refreshKey,
  onResolve,
}: {
  refreshKey: number;
  onResolve: (record: ProposalRecord, outcome: 'accepted' | 'dismissed') => void;
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  // Place-memory entries expire on heard evidence, not
  // hours (Slice 6): the tray reads the heard ledger's place
  // names (best-effort, like every ledger read in the shell)
  // and hands their normalized keys to the display judge.
  // Until a read LANDS, callbacks render UNVERIFIED —
  // visible but non-actionable, with no "still unheard"
  // claim (v16.2 audit fix, Nov 17, 2026: a failed read used
  // to leave them actionable all session) — and the tray's
  // 30-second tick keeps retrying the read until one lands,
  // so the state resolves instead of pinning.
  const [heardNameKeys, setHeardNameKeys] = useState<ReadonlySet<string> | undefined>(undefined);
  const heardReadLandedRef = useRef(false);
  useEffect(() => {
    setNowMs(Date.now());
    let live = true;
    const readHeard = () => {
      fetchHeardTopics(deviceKey())
        .then(topics => {
          if (!live) return;
          heardReadLandedRef.current = true;
          setHeardNameKeys(new Set(topics.map(t => normalizePlaceName(t))));
        })
        .catch(() => {
          /* best-effort: callbacks stay unverified; the tick retries */
        });
    };
    readHeard();
    const t = setInterval(() => {
      setNowMs(Date.now());
      if (!heardReadLandedRef.current) readHeard();
    }, 30_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [refreshKey]);
  const entries = loadProposalRecords(localProposalStore)
    .map(record => ({ record, judgment: judgeTrayRecord(record, nowMs, heardNameKeys) }))
    .filter(e => e.judgment.visible);
  if (entries.length === 0) return null;
  return (
    <div className="mt-4 w-full rounded-[2rem] bg-white/70 p-4 shadow-lg shadow-ink/10">
      <p className="text-xs font-bold uppercase tracking-[0.18em] text-sagedeep">From your drive</p>
      {entries.map(({ record, judgment }) => (
        <div key={`${record.placeId}:${record.offeredAt}`} className="mt-3 rounded-3xl bg-cream2/80 px-4 py-3">
          <p className="text-sm font-black text-ink">{record.name}</p>
          <p className="mt-0.5 text-xs text-inksoft">
            {judgment.unverified
              ? 'A story you passed — checking whether you have heard it since'
              : `${TRAY_REASON_LABELS[record.primaryReason] ?? 'Miles suggested it'} · ${trayTimeLabel(record, judgment.expired)}`}
          </p>
          {record.state === 'accepted' ? (
            <p className="mt-2 text-xs font-bold text-sagedeep">Saved ✓</p>
          ) : judgment.actionable ? (
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={() => onResolve(record, 'accepted')}
                className="flex-1 whitespace-nowrap rounded-full bg-ink px-3 py-2 text-sm font-bold text-cream transition hover:bg-sagedeep active:scale-[0.99]"
              >
                Sounds good
              </button>
              <button
                type="button"
                onClick={() => onResolve(record, 'dismissed')}
                className="flex-1 whitespace-nowrap rounded-full bg-cream px-3 py-2 text-sm font-bold text-ink transition hover:bg-sage/25 active:scale-[0.99]"
              >
                No thanks
              </button>
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/**
 * trymiles.app poster backdrop (Nov 2, 2026 friendliness pass;
 * composition adjusted the same day for the cutouts): soft sage +
 * warm-sand light blobs and the site's giant outlined MILES behind
 * everything — warm cream ground via the root's bg-cream.
 *
 * Poster composition (Erik, Nov 2, 2026 ~12:11 — "i dont like how
 * image is opaque over the 'miles' text. either rearrange or change
 * opacity"): the text band is pinned to the TOP of the screen, so it
 * sits behind the figure's head-and-shoulders zone rather than
 * centered behind his torso, and the figure — rendered later, in
 * <main>'s relative stacking context — is unambiguously in front.
 * With the opaque square this arrangement failed because the whole
 * rectangle swallowed the letters; with the transparent cutouts
 * only his silhouette crosses the outline text, which is the
 * trymiles poster look. The stroke opacity also drops a notch
 * (0.10 → 0.08) so the band reads as backdrop, not a headline
 * competing with him. Purely decorative; pointer-events-none
 * throughout.
 */
function PosterBackdrop() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="leo-float absolute -top-20 -left-20 h-72 w-72 rounded-full bg-sage/25 blur-3xl" />
      <div className="leo-float-slow absolute top-1/3 -right-24 h-80 w-80 rounded-full bg-amber-200/40 blur-3xl" />
      <div
        aria-hidden="true"
        className="absolute top-1 left-1/2 -translate-x-1/2 text-[6.5rem] leading-none font-black tracking-wide whitespace-nowrap text-transparent select-none [-webkit-text-stroke:2px_rgba(21,34,45,0.08)] sm:text-[9rem]"
      >
        MILES
      </div>
    </div>
  );
}

/**
 * Legal links footer (Nov 2, 2026): Terms of Use + Privacy Policy,
 * live at trymiles.app/terms and trymiles.app/privacy. Shown on the
 * access gate and the pre-tour landing only — the in-tour screen
 * stays face-only with nothing tappable beyond the transport bar.
 * Feedback link added Nov 7, 2026 (Erik's ruling): the anonymous
 * tester feedback form at trymiles.app/feedback rides the same
 * footer, same treatment.
 */
function LegalLinks() {
  return (
    <p className="pt-3 text-center text-xs text-inksoft/70">
      <a
        href="https://trymiles.app/terms"
        target="_blank"
        rel="noreferrer"
        className="inline-block px-1.5 py-3.5 underline underline-offset-2"
      >
        Terms
      </a>
      {' · '}
      <a
        href="https://trymiles.app/privacy"
        target="_blank"
        rel="noreferrer"
        className="inline-block px-1.5 py-3.5 underline underline-offset-2"
      >
        Privacy
      </a>
      {' · '}
      <a
        href="https://trymiles.app/feedback"
        target="_blank"
        rel="noreferrer"
        className="inline-block px-1.5 py-3.5 underline underline-offset-2"
      >
        Feedback
      </a>
    </p>
  );
}


/**
 * Pope Leo amendment 2 (Erik adopted Dec 31, 2026): plain
 * synthetic-voice disclosure, human-source credits, and Kids
 * parent co-listening framing. Miles is a tool that sends people
 * into real places and toward real people — never a simulated
 * companion, and never a character for children to bond with.
 */
export const SYNTHETIC_VOICE_DISCLOSURE =
  'Miles is an AI guide with a synthetic voice — not a human, and not a recording of one. Stories are drawn from public records and local history, and he may occasionally get a detail wrong.';
export const KIDS_CO_LISTENING_NOTE =
  'Kids mode is for listening together: a parent or grown-up rides along, sets the time bound, and talks about what you pass. Miles is a storytelling tool, not a friend or character for children to bond with.';

function SyntheticVoiceDisclosure({ className = '' }: { className?: string }) {
  return (
    <p className={`text-center text-xs leading-relaxed text-inksoft/90 ${className}`} data-miles-disclosure="synthetic-voice">
      {SYNTHETIC_VOICE_DISCLOSURE}
    </p>
  );
}

function SourcesAndCredits() {
  return (
    <details className="mt-3 w-full rounded-[1.5rem] bg-white/60 px-5 py-3 text-left shadow-sm shadow-ink/5" data-miles-credits="sources">
      <summary className="cursor-pointer text-center text-xs font-bold text-inksoft underline underline-offset-2">
        Sources &amp; credits
      </summary>
      <div className="mt-3 space-y-2 text-xs leading-relaxed text-inksoft">
        <p>
          Miles&rsquo;s stories are built from public records, local history, and place
          research. Archival clips are public-domain recordings — including Library of
          Congress / National Jukebox material — introduced as what they are, never passed
          off as a venue&rsquo;s own band or a living storyteller.
        </p>
        <p>
          Local picks are human-curated and credited as picks, never paid ranking. As
          partnerships with museums, venues, and local storytellers come aboard, their
          voices and recordings will be credited by name here and in the telling — and
          paid as revenue comes, not mined and called ours.
        </p>
        <p>
          Spot a wrong detail? Tell us via Feedback below and we&rsquo;ll correct the record.
        </p>
      </div>
    </details>
  );
}

function KidsCoListeningNote() {
  return (
    <p className="mt-3 rounded-[1.25rem] bg-sage/20 px-4 py-3 text-xs leading-relaxed text-ink" data-miles-kids="co-listening">
      {KIDS_CO_LISTENING_NOTE}
    </p>
  );
}

/**
 * Compact header for the stepped pre-tour screens (Nov 3, 2026
 * landing restructure): Miles's face at the standard (non-large)
 * size, the wordmark, and the located line — sized so each step
 * fits one phone viewport with room for its choices below.
 */
function PreTourHeader({
  granted,
  position,
  locationError,
}: {
  granted: boolean;
  position: { lat: number; lng: number } | null;
  locationError: string | null;
}) {
  return (
    <>
      <MilesFigure pose="wave" />
      <h1 className="mt-1 text-center text-4xl font-black tracking-tight text-ink">Miles</h1>
      <div className="mt-2 flex items-center justify-center gap-2 text-xs font-semibold text-inksoft">
        <MapPin className="h-4 w-4 text-sagedeep" />
        {granted && position ? (
          <span>
            Located — {position.lat.toFixed(3)}, {position.lng.toFixed(3)}
          </span>
        ) : locationError ? (
          <span className="text-amber-700">{locationError}</span>
        ) : (
          <span>Finding you…</span>
        )}
      </div>
    </>
  );
}

/**
 * Tester access gate screen (Nov 2, 2026). Rendered INSTEAD of the
 * tour shell while locked: nothing in MilesApp — no Tour, no landing
 * warm, no position watch — mounts behind this screen, so a locked
 * boot fires zero Gemini/Places traffic. Miles' landing styling.
 */
function AccessGate({ onUnlock }: { onUnlock: () => void }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (tryTesterUnlock(code)) onUnlock();
    else setError(true);
  };

  return (
    <div className="miles-app-bg relative min-h-full overflow-y-auto bg-cream text-ink">
      <PosterBackdrop />
      <main className="safe-top safe-bottom relative mx-auto flex min-h-full w-full max-w-xl flex-col items-center px-6 py-8">
        <MilesFigure pose="wave" large />
        <h1 className="mt-2 text-center text-5xl font-black tracking-tight text-ink sm:text-6xl">
          Miles
        </h1>
        <p className="mt-3 text-center text-sm leading-relaxed text-inksoft sm:text-base">
          Miles is in early testing right now. If someone sent you this link,
          they&rsquo;ll have given you a tester code — pop it in and we&rsquo;ll roll.
        </p>

        <form onSubmit={submit} className="mt-8 w-full rounded-[2rem] bg-white/70 p-5 shadow-xl shadow-ink/10">
          <input
            value={code}
            onChange={e => {
              setCode(e.target.value);
              setError(false);
            }}
            type="text"
            placeholder="Tester code"
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            aria-label="Tester code"
            className="w-full rounded-full border-2 border-sage/30 bg-white px-5 py-3.5 text-center text-base tracking-widest text-ink placeholder:normal-case placeholder:tracking-normal placeholder:text-inksoft/50 focus:border-sagedeep focus:outline-none"
          />
          {error && (
            <p className="mt-2 text-center text-xs text-amber-700">
              That code doesn&rsquo;t look right — check with whoever sent you the link.
            </p>
          )}
          <button
            type="submit"
            className="mt-3 w-full rounded-full bg-ink px-4 py-3.5 text-sm font-bold text-cream shadow-lg shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99]"
          >
            Unlock
          </button>
        </form>

        <SyntheticVoiceDisclosure className="mt-auto pt-8" />
        <SourcesAndCredits />
        <LegalLinks />
      </main>
    </div>
  );
}

export default function App() {
  // Tester gate first (Nov 2, 2026): the unlock check is a synchronous
  // localStorage read in the state initializer, so the very first
  // render already knows. Locked → the gate screen alone mounts;
  // MilesApp (which constructs the Tour and warms the landing) never
  // mounts, and no spend machinery starts. Unlocked → straight to
  // the shell, exactly as before, gate never shown again on this
  // device.
  const [unlocked, setUnlocked] = useState<boolean>(() => isTesterUnlocked());
  if (!unlocked) return <AccessGate onUnlock={() => setUnlocked(true)} />;
  return <MilesApp />;
}

/**
 * Route choice (Nov 5, 2026): one row of the fork picker — a
 * road the build could compose on, with its index into the
 * build's full parsed option list (the index capture and the
 * route_picked event file). Display order is the picker's
 * own: the default road first, then the qualifying
 * alternatives fastest-first.
 */
interface RoutePickChoice {
  option: ComputedRouteOption;
  captureIndex: number;
}

interface RoutePickerState {
  choices: RoutePickChoice[];
  /** Display index of the selected row (the fastest road pre-selected). */
  selected: number;
}

/**
 * One settled menu outcome (thread menu, Nov 5, 2026): the
 * candidate the listener picked (null = "Just the road — no
 * thread"), plus the menu record the plan files. A candidate
 * the listener changed away from the pre-selected default is
 * a menu pick; keeping the default is 'default-detected' —
 * the record's source taxonomy (routeMode's ThreadSource).
 */
interface ThreadPickChoice {
  candidate: ThreadCandidate | null;
  menu: ThreadMenuRecord;
}

/**
 * One settled SEAM card outcome (thread menu Nov 5, 2026 +
 * tone suggestion Nov 7, 2026): the thread outcome when the
 * card carried a thread section, plus the tone outcome the
 * card always settles when it appears. A card with no thread
 * section leaves `thread` undefined — the composer resolves
 * the drive's thread itself, exactly as on a no-menu build.
 */
interface SeamPickChoice {
  thread?: ThreadPickChoice;
  /** The final tone the build composes with (null = no lean — today's no-tone behavior). */
  tone: string | null;
  /** The tone menu's record — filed on the plan for the episode capture. */
  toneMenu: ToneMenuRecord;
}

interface SeamPickerState {
  /** Thread section rows (empty = the card carries no thread section). */
  candidates: ThreadCandidate[];
  /** Thread selection: an index into candidates, or -1 for "Just the road — no thread". */
  selected: number;
  /** The thread detection default's index (the pre-selection). */
  defaultIndex: number;
  /**
   * Tone section rows: the qualifying tones in menu order,
   * plus the prose tone as an added row when the listener's
   * own ask doesn't qualify in-cast. Empty = no tone section.
   */
  toneRows: ToneAlternative[];
  /** Tone selection: an index into toneRows, or -1 for "No lean — keep it mixed". */
  toneSelected: number;
  /** The tone pre-selection's index — the confirm reads a kept pre-selection by its source, a change as a menu pick. */
  toneDefaultSelected: number;
  /** How the tone pre-selection was arrived at: the cast's suggestion ('detected') or the listener's prose ask ('prose'). */
  tonePreSource: 'detected' | 'prose' | 'none';
}

function MilesApp() {
  // One Tour instance per tour (C2 discipline): an ended engine is
  // never restarted — START constructs a fresh engine, so no
  // per-tour state (ledgers, timers, the player's teardown) can
  // leak across tours. The landing instance only warms caches (S1);
  // its warming lives in shared on-device caches, so replacing it
  // at START loses nothing.
  const [engine, setEngine] = useState<Tour>(() => new Tour({ audio: createBrowserAudio() }));
  const engineRef = useRef(engine);
  engineRef.current = engine;

  const [view, setView] = useState<TourView>(() => engine.view());
  useEffect(() => {
    setView(engine.view());
    return engine.subscribe(() => setView(engine.view()));
  }, [engine]);

  // ---- route mode state (v16.1; all inert unless ROUTE_MODE_ENABLED) ----
  const [tourMode, setTourMode] = useState<TourMode>('driving');
  const [sitDownChoice, setSitDownChoice] = useState<SitDownChoice>(SIT_DOWN_CHOICES[0]);
  const [sitDownStatus, setSitDownStatus] = useState('');
  const sitDownAudioRef = useRef<HTMLAudioElement | null>(null);
  const sitDownQueueRef = useRef<{place_key:string;angle:string;place_name:string}[]>([]);
  const playNextSitDown = async () => {
    const next = sitDownQueueRef.current.shift();
    if (!next) { setSitDownStatus('Episode finished.'); return; }
    const row = await fetchLibraryRow(next.place_key, next.angle);
    if (!row?.audio_path) { void playNextSitDown(); return; }
    setSitDownStatus(`Now playing: ${next.place_name}`);
    const audio = new Audio(bucketUrl(row.audio_path));
    sitDownAudioRef.current = audio;
    audio.onended = () => void playNextSitDown();
    audio.onerror = () => void playNextSitDown();
    void audio.play().catch(() => setSitDownStatus('Tap play again — browser blocked audio.'));
  };
  const startSitDown = async () => {
    sitDownAudioRef.current?.pause();
    setSitDownStatus('Composing episode…');
    const index = await fetchLibraryIndex();
    const episode = composeSitDownEpisode(index, sitDownChoice);
    if (!episode.length) { setSitDownStatus('No library stories for that choice yet.'); return; }
    sitDownQueueRef.current = episode;
    setSitDownStatus(`${sitDownChoice.label}: ${episode.length} stories`);
    void playNextSitDown();
  };
  // The mode snapshot for the ride actually running (v16 phase 2):
  // tourMode is the landing's declared choice; rideMode copies it
  // at the moment a tour starts (freeform or route) and is what
  // the Q&A gate reads in-tour. It defaults to 'driving' — the
  // closed position — and the mode box is the only way it ever
  // becomes 'passenger', so a flag-off build can never open the
  // gate. The Ask sheet's open state lives here too.
  const [rideMode, setRideMode] = useState<TourMode>('driving');
  // The latched mode as a ref, for engine deps constructed
  // inside the same tap that latches it (the state update has
  // not rendered yet at construction time; the ref has).
  const rideModeRef = useRef<TourMode>('driving');
  const latchRideMode = (mode: TourMode) => {
    rideModeRef.current = mode;
    setRideMode(mode);
  };
  const [askOpen, setAskOpen] = useState(false);
  // The lookup seat (Dec 2, 2026): a third surface beside the
  // tours, opened from the landing's mode step. In this state
  // it lives only while no tour runs — the landing is its
  // door, and its tour handoff starts through startTour like
  // any other start.
  const [lookupOpen, setLookupOpen] = useState(false);
  // The seat door (Dec 3, 2026): the seat's SECOND door, from
  // inside a tour. While tourSeatOpen stands, a tour is paused
  // behind the seat (doorHoldRef remembers which engine, and
  // whether the door itself did the pausing), and seatCarry
  // holds the context the tour handed over — its current
  // place plus the tales it already told (the salvage from
  // the retired in-tour Q&A). The seat's "Back to tour" door
  // resumes the held tour in place; starting a new tour from
  // inside the seat replaces the held one (startTourFromLookup).
  const [tourSeatOpen, setTourSeatOpen] = useState(false);
  const [seatCarry, setSeatCarry] = useState<SeatContextCarry | null>(null);
  const doorHoldRef = useRef<{ kind: 'freeform' | 'route'; pausedByUs: boolean } | null>(null);
  const qaOpen = qaGateOpen(ROUTE_MODE_ENABLED, rideMode);
  // The seat door's gate (Dec 3, 2026): the door stands where
  // in-tour Q&A lawfully stood — flag on + declared
  // Passenger/Walking. It is NOT closed by the Q&A park: the
  // park retires the embedded channel, this door replaces it.
  const seatDoorAvailable = seatDoorGateOpen(ROUTE_MODE_ENABLED, rideMode);
  // Solicited suggestions (v16.2 Slice 4): the sibling gate —
  // separate channel. Fence lifted Dec 27, 2026 (Erik):
  // editorial suggestions ride Driving too (audio proposals,
  // caps in proposals.ts).
  const suggestionsOpen = suggestionGateOpen(ROUTE_MODE_ENABLED, rideMode);
  // The Ask pill (Erik, Dec 29, 2026 drive notes): Q&A is
  // Passenger-only, so no "Ask" surface in Driving — the pill
  // had leaked in through suggestionsOpen after the Dec 27
  // fence lift. Suggestions themselves stay (unsolicited audio
  // proposals in Driving; the solicited sheet behind this pill
  // in Passenger/Walking). The seat door above is already
  // Passenger-only by its own gate.
  const askPillAvailable = qaOpen || (suggestionsOpen && rideMode === 'passenger');
  const [routeFormOpen, setRouteFormOpen] = useState(false);
  // Landing steps (Nov 3, 2026 restructure, flag-on only): 'mode'
  // (Driving vs Passenger/Walking) → 'choice' (Freeform vs Route,
  // equal prominence) → 'route' (the intake). Each step fits one
  // viewport — no scrolling. Flag-off never reads this: the exact
  // v15 landing renders instead.
  const [landingStep, setLandingStep] = useState<'mode' | 'choice' | 'route'>('mode');
  // Personalization (Nov 13, 2026): which profile panel is open
  // over the landing — the one-time seed card, or the Your Miles
  // screen. Neither ever renders in-tour (the face-only rule).
  const [profilePanel, setProfilePanel] = useState<'none' | 'seed' | 'miles'>('none');
  // The seed invitation's local dismissal (the recorded skip in
  // the profile makes it permanent; this clears it immediately).
  const [seedOfferGone, setSeedOfferGone] = useState(false);
  const [routeDest, setRouteDest] = useState('');
  // (Tone suggestion, Nov 7, 2026: there is deliberately no
  // intake tone state anymore — the Mood select is gone. The
  // tone a build runs with is settled at the seam menu from
  // the cast itself, or from the prose the listener typed;
  // see the seam staging in buildRoute.)
  // Audience coloring (Nov 5, 2026): the rating for THIS
  // build — 'standard' (the full story, Color Puck riding
  // along), 'family' (the G-rated telling), or 'unfiltered'
  // (Standard's telling plus the curated humor bank drawn
  // into the color slots; humor layer, Nov 6, 2026).
  // Per-build like tone/topics, never remembered, and
  // deliberately NOT coupled to the Driving/Passenger mode
  // box: the kids-in-the-car case is a Driving drive. The
  // control is the only source — the parse never reads a
  // rating out of prose. Default stays Standard.
  const [routeAudience, setRouteAudience] = useState<RouteAudience>('standard');
  // Rider presets (Dec 13, 2026, W0+W1): who's in the car for
  // THIS route build. Chips pre-select from the stored default;
  // tapping a chip drives the audience select (◆1 — the select
  // stays visible as the override). Per-build like the audience:
  // the snapshot at Build tap is what composes.
  const [riderState, setRiderState] = useState<RiderPresetState>(() => loadRiderPresets());
  const [riderPresetId, setRiderPresetId] = useState<string>(
    () => defaultRiderPreset(loadRiderPresets()).id,
  );
  const [riderEditorOpen, setRiderEditorOpen] = useState(false);
  const riderPreset: RiderPreset =
    riderState.presets.find(p => p.id === riderPresetId) ?? defaultRiderPreset(riderState);
  const profilePaused = getProfile().paused;
  const selectRiderPreset = (preset: RiderPreset) => {
    setRiderPresetId(preset.id);
    setRouteAudience(preset.audience);
  };
  const [routeStatus, setRouteStatus] = useState('');
  const [routeBuilding, setRouteBuilding] = useState(false);
  // Change destination (Nov 23, 2026): the destination the
  // in-flight build actually captured at its Build tap. The
  // form field stays editable while a build runs, so the
  // field's text is NOT evidence of where the build is
  // headed — this snapshot is, and the building state's
  // Change row displays it.
  const [routeBuildingDest, setRouteBuildingDest] = useState('');
  // Build staging honesty (Nov 4, 2026): the build's current
  // phase (its label rides the status line) and its filed
  // failure — a dead build renders a dedicated failed state
  // with a Try again, never a silent return to the idle form.
  const [routeBuildStage, setRouteBuildStage] = useState<RouteBuildStage>('route');
  const [routeFailure, setRouteFailure] = useState<RouteBuildFailure | null>(null);
  // Route choice (Nov 5, 2026): the fork picker's state while
  // a build pauses at the route hand-off, and the resolver
  // that resumes it — the confirm tap (or Back) settles the
  // promise buildRoute is awaiting. Null whenever no picker
  // is up; a build with no fork never touches either.
  const [routePicker, setRoutePicker] = useState<RoutePickerState | null>(null);
  const routePickResolveRef = useRef<((pick: RoutePickChoice | null) => void) | null>(null);
  // Seam menu (thread menu Nov 5, 2026 — the re-anchor
  // amendment; tone section added Nov 7, 2026): the card's
  // state while a build pauses after the cast fetch, and the
  // resolver that resumes it — exactly the route picker's
  // seam. The card offers the threads THIS drive can actually
  // carry (the composer's own candidate set), so the blind
  // topic chips it replaced are gone from both route forms —
  // and, since Nov 7, the tones this drive's cast can actually
  // lean on, in place of the intake's blind Mood select. Null
  // whenever no card is up; a build with fewer than two
  // qualifying threads AND no qualifying (or prose-asked) tone
  // never touches either.
  const [seamPicker, setSeamPicker] = useState<SeamPickerState | null>(null);
  const seamPickResolveRef = useRef<((pick: SeamPickChoice | null) => void) | null>(null);
  const [routeRunner, setRouteRunner] = useState<RoutePlanRunner | null>(null);
  const [routeView, setRouteView] = useState<RouteRunnerView | null>(null);
  // Manifest (differentiator 3): the built plan's episode card,
  // shown on the tour screen until the Start tour tap.
  const [routeManifest, setRouteManifest] = useState<RouteManifest | null>(null);
  const [routeActive, setRouteActive] = useState(false);
  // Background render (Dec 10, 2026): the durable episode this
  // device built or loaded, its render progress for the
  // manifest/ready cards, and the push permission state.
  const [episodeProgress, setEpisodeProgress] = useState<{
    episodeId: string;
    destinationName: string;
    state: 'rendering' | 'ready' | 'failed';
    readyPieces: number;
    totalPieces: number;
  } | null>(null);
  const [episodeCard, setEpisodeCard] = useState<{
    episode: RouteEpisode;
    // 'awaiting-preload' (Dec 13, 2026): the ready card stands
    // BEFORE any pre-load; the ~12MB burst rides a tap, never
    // an open. 'ready' now means pre-loaded onto this phone.
    phase: 'recording' | 'awaiting-preload' | 'preloading' | 'ready' | 'failed';
    done: number;
    total: number;
  } | null>(null);
  // Transient episode-fetch failure (Dec 13, 2026): the pointer
  // is KEPT and this retry card stands in for the episode card
  // until a fetch lands. Only a definitive 404/410 forgets.
  const [episodeRetry, setEpisodeRetry] = useState<{
    episodeId: string;
    destinationName: string | null;
  } | null>(null);
  // Saved destinations (Dec 13, 2026): name + coordinates,
  // one tap composes. lastResolvedDest is the most recent
  // destination a build actually resolved — the save offer's
  // source (typed text alone has no coordinates to save).
  const [savedDests, setSavedDests] = useState<SavedDestination[]>(() => loadSavedDestinations());
  const [editingSavedId, setEditingSavedId] = useState<string | null>(null);
  const [editingSavedName, setEditingSavedName] = useState('');
  const [lastResolvedDest, setLastResolvedDest] = useState<SavedDestinationInput | null>(null);
  const [pushUi, setPushUi] = useState(() => pushState());
  const episodeRef = useRef<RouteEpisode | null>(null);
  const episodePollRef = useRef<number | null>(null);
  const episodeWaitersRef = useRef(new Map<string, ((url: string | null) => void)[]>());

  const [owedLine, setOwedLine] = useState<string | null>(null);
  const routeRunnerRef = useRef<RoutePlanRunner | null>(null);
  const routeSessionRef = useRef('');
  const positionRef = useRef<{ lat: number; lng: number } | null>(null);
  // Session arbitration (Nov 6, 2026 — field fix, lane A):
  // ONE authority over every live session on the device —
  // route builds, route tours, freeform tours. The newest
  // user intent claims it; every earlier claim is stale from
  // that instant and its holder stands down at its next
  // checkpoint. This is the mechanism that makes two tours
  // at once, a superseded build playing over a tour, and
  // rival builds impossible by construction rather than by
  // care. See core/sessionAuthority.ts.
  const sessionAuthorityRef = useRef<SessionAuthority | null>(null);
  if (sessionAuthorityRef.current === null) {
    sessionAuthorityRef.current = new SessionAuthority();
  }
  const sessionAuthority = sessionAuthorityRef.current;
  const freeformClaimRef = useRef<SessionClaim | null>(null);
  const routeClaimRef = useRef<SessionClaim | null>(null);
  // The in-flight build's claim (Nov 23, 2026): held so the
  // intake's Change control can retire the build through the
  // authority — releasing it makes the build's next
  // superseded() checkpoint discard the build silently.
  // Cleared at handover, where the claim upgrades to the
  // tour's and routeClaimRef takes over.
  const routeBuildClaimRef = useRef<SessionClaim | null>(null);

  /**
   * End the live route tour, if any (the endRoute path,
   * factored so the arbitration sites share it): the runner
   * keeps any closeout 'Miles owes you' state it already set;
   * the session claim is released back to the authority.
   */
  const stopRouteTour = () => {
    if (routeRunnerRef.current?.view().owed) setOwedLine(routeRunnerRef.current.view().owed);
    routeRunnerRef.current?.endTour();
    setRouteActive(false);
    setRouteManifest(null);
    setLandingStep('mode');
    routeRunnerRef.current = null;
    setRouteRunner(null);
    if (routeClaimRef.current) {
      sessionAuthority.release(routeClaimRef.current);
      routeClaimRef.current = null;
    }
  };

  const { position, error: locationError, granted, accuracyM } = usePosition(pos => {
    engineRef.current?.onPosition(pos);
    positionRef.current = { lat: pos.lat, lng: pos.lng };
    routeRunnerRef.current?.onPosition({ lat: pos.lat, lng: pos.lng, speedMps: pos.speedMps, headingDeg: pos.headingDeg });
  });
  useWakeLock(view.phase === 'active' || routeActive);

  useEffect(() => {
    if (!routeRunner) return;
    setRouteView(routeRunner.view());
    return routeRunner.subscribe(() => setRouteView(routeRunner.view()));
  }, [routeRunner]);

  // Route closeout transition: only once the closeout line has
  // sounded (or failed) does the App move on — overrun resumes
  // freeform for the tail; arrival ends on the landing with the
  // 'Miles owes you' line as post-tour state (a line, not a screen).
  useEffect(() => {
    if (!routeActive || !routeView?.closeoutDone || !routeView.endedKind) return;
    const owed = routeView.owed;
    const tail = routeView.freeformTail;
    setRouteActive(false);
    setLandingStep('mode');
    routeRunnerRef.current = null;
    // Session arbitration (lane A): the route session is
    // over — its claim is released, and the freeform tail,
    // when there is one, takes a claim of its own before it
    // starts (it is a new session, not a continuation).
    if (routeClaimRef.current) {
      sessionAuthority.release(routeClaimRef.current);
      routeClaimRef.current = null;
    }
    if (owed) setOwedLine(owed);
    if (tail) {
      setResumeOffered(false);
      freeformClaimRef.current = sessionAuthority.claim('freeform-tour', `freeform-tail-${Date.now()}`);
      engineRef.current?.endTour();
      const fresh = new Tour({
        audio: createBrowserAudio(),
        clipUrls: engineRef.current?.clipUrls,
        declaredMode: () => rideModeRef.current,
        // Place-memory callbacks (v16.2 Slice 6): the
        // drive-record supply; the flavor still cannot fire
        // with the suggestion gate closed (the seam engine
        // sits behind declaredMode, as every proposal does).
        placeMemoryRecords: () => loadDriveRecords(driveRecordStore),
      });
      engineRef.current = fresh;
      setEngine(fresh);
      fresh.start(false);
    }
  }, [routeActive, routeView]);

  const [resumeOffered, setResumeOffered] = useState<boolean>(() => Tour.hasResumableSession());
  const [question, setQuestion] = useState('');
  const [questionFocused, setQuestionFocused] = useState(false);
  const [tourSeconds, setTourSeconds] = useState(0);
  const warmedForRef = useRef<Tour | null>(null);

  // Landing warm (S1): opener assets + library index, committing nothing.
  useEffect(() => {
    if (granted && warmedForRef.current !== engine && view.phase === 'idle') {
      warmedForRef.current = engine;
      void engine.warmLanding();
    }
  }, [granted, view.phase, engine]);

  // Tour clock (display only).
  useEffect(() => {
    if (view.phase !== 'active') return;
    const started = Date.now();
    const t = setInterval(() => setTourSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(t);
  }, [view.phase]);

  // Interruption: stepping away mid-story arms the resume banner.
  // Return (Nov 30, 2026): coming back — visibility restore,
  // pageshow, or focus — reconciles the engine's believed
  // playback state against the element's actual state, so a
  // tour that was left without pausing never claims playing in
  // silence and the banner's Resume tap lands on a live element.
  // Reconciliation is a no-op when belief and element agree, so
  // the three triggers may overlap freely.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && view.phase === 'active' && view.nowPlaying) {
        engine.setInterrupted();
      }
      if (document.visibilityState === 'visible' && view.phase === 'active') {
        void engine.reconcileOnReturn();
      }
    };
    const onReturn = () => {
      if (view.phase === 'active') void engine.reconcileOnReturn();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [engine, view.phase, view.nowPlaying]);

  // P2 salvage — document-level hold-retry net (A's hold watch):
  // while the unlock latch is unearned or lost, ANY pointerdown
  // anywhere retries the unlock — capture phase, so the retry
  // primes before the tap's own handlers run, and the driver never
  // has to find a specific control. The net lives exactly while the
  // latch is unearned/lost in an active tour; the Player coalesces
  // retries onto an in-flight prime, so extra taps are free.
  useEffect(() => {
    if (view.phase !== 'active' || view.latch === 'earned') return;
    const onDown = () => engineRef.current?.noteGesture();
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [view.phase, view.latch]);

  // The same net, route side (Nov 3, 2026): a route tour runs on
  // the runner's OWN audio element, which the freeform net above
  // can never prime. While a route tour is active and its latch
  // is unearned or lost, any pointerdown retries the route
  // player's unlock — capture phase, same discipline.
  const routeLatch = routeView?.latch;
  useEffect(() => {
    if (!routeActive || routeLatch === undefined || routeLatch === 'earned') return;
    const onDown = () => routeRunnerRef.current?.noteGesture();
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [routeActive, routeLatch]);

  // Media Session: metadata + transport handlers (seek ±30 s).
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    if (view.nowPlaying) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: view.nowPlaying.label,
        artist: "Miles",
        album: "Miles — AI Guide for the Road",
      });
    }
    const set = (action: MediaSessionAction, fn: (() => void) | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        /* unsupported action on this platform */
      }
    };
    set('play', () => engine.resumeByUser());
    set('pause', () => engine.pauseByUser());
    set('seekbackward', () => engine.seekBy(-30));
    set('seekforward', () => engine.seekBy(30));
    set('nexttrack', () => engine.skip());
    return () => {
      set('play', null);
      set('pause', null);
      set('seekbackward', null);
      set('seekforward', null);
      set('nexttrack', null);
    };
  }, [engine, view.nowPlaying]);

  // Media Session for route tours: same OS controls, wired to the
  // runner instead of the freeform engine. Face-only screen + these
  // controls are the whole route chrome (spec: OS Media Session
  // controls unaffected in both modes).
  useEffect(() => {
    if (!routeActive || !routeRunner || !('mediaSession' in navigator)) return;
    if (routeView?.nowPlaying) {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: routeView.nowPlaying.label,
        artist: 'Miles',
        album: 'Miles — AI Guide for the Road',
      });
    }
    const set = (action: MediaSessionAction, fn: (() => void) | null) => {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        /* unsupported action on this platform */
      }
    };
    set('play', () => routeRunner.resumeByUser());
    set('pause', () => routeRunner.pauseByUser());
    set('seekbackward', () => routeRunner.seekBy(-30));
    set('seekforward', () => routeRunner.seekBy(30));
    set('nexttrack', () => routeRunner.skip());
    return () => {
      set('play', null);
      set('pause', null);
      set('seekbackward', null);
      set('seekforward', null);
      set('nexttrack', null);
    };
  }, [routeActive, routeRunner, routeView?.nowPlaying]);

  const pose: Pose = view.likedSubject
    ? 'liked'
    : view.banner
      ? 'pointing'
      : view.nowPlaying
        ? 'speaking'
        : view.qaPhase === 'generating'
          ? 'thinking'
          : questionFocused
            ? 'listening'
            : view.phase === 'active' && tourSeconds < 6
              ? 'wave'
              : 'idle';

  const startTour = (resume: boolean, modeOverride?: TourMode) => {
    // Session arbitration (Nov 6, 2026 — lane A): the newest
    // intent takes the session, from this tap. A pending
    // route build is retired where it stands — its picker
    // pauses resolve as a Back, so the stale build wakes,
    // finds its claim superseded at its next checkpoint, and
    // discards itself (plan, runner, UI) without ever
    // staging or sounding over this tour; the build UI resets
    // here because the build no longer owns it. A route tour
    // still active (not reachable from the landing today —
    // the route screen replaces it — but guarded so the
    // invariant has no UI-shaped hole) ends through its
    // normal path. The incumbent freeform engine ends before
    // it is replaced: a replaced-but-never-ended engine used to
    // keep its timers, serve cycles, and generation loops
    // running underneath the new tour.
    freeformClaimRef.current = sessionAuthority.claim('freeform-tour', `freeform-${Date.now()}`);
    routePickResolveRef.current?.(null);
    routePickResolveRef.current = null;
    setRoutePicker(null);
    seamPickResolveRef.current?.(null);
    seamPickResolveRef.current = null;
    setSeamPicker(null);
    setRouteBuilding(false);
    setRouteFailure(null);
    setRouteStatus('');
    if (routeActive) stopRouteTour();
    engineRef.current?.endTour();
    setResumeOffered(false);
    // Snapshot the declared mode for this ride (phase-2 Q&A gate).
    // The lookup seat's handoff passes its asked mode explicitly
    // (Amendment 2): the latch is the same one the mode box
    // feeds, so the declared mode governs this ride's gates
    // exactly as a landing start's does.
    latchRideMode(modeOverride ?? tourMode);
    setAskOpen(false);
    // A fresh engine per tour, constructed and started inside the
    // tap: the GREETING's attempt is the handler's first media
    // action (O1), and no state from a previous tour can leak in.
    // The landing engine's warmed clip blob URLs ride along (P2):
    // the greeting — the prime carrier — plays from a local blob,
    // not a network fetch inside the tap.
    const fresh = new Tour({
      audio: createBrowserAudio(),
      clipUrls: engineRef.current?.clipUrls,
      // The suggestion gate's input (Slice 4): the latched
      // declared mode, read at ask time.
      declaredMode: () => rideModeRef.current,
      // Place-memory callbacks (v16.2 Slice 6): see the
      // freeform-tail construction — same supply, same gate.
      placeMemoryRecords: () => loadDriveRecords(driveRecordStore),
    });
    engineRef.current = fresh;
    setEngine(fresh);
    fresh.start(resume);
  };

  /**
   * The lookup seat's tour handoff (Dec 2, 2026, Amendment 2):
   * the seat asked the mode (walking / passenger / driving,
   * already mapped to the declared two-value gate by the seat),
   * and the freeform tour starts from here through the ordinary
   * start — same latch, same gates, same engine discipline.
   *
   * THE REPLACEMENT EDGE (Dec 3, 2026): when the seat was
   * entered from a tour, a tour is PAUSED behind it. Starting
   * a new tour here closes that held tour and replaces it —
   * startTour ends the incumbent engine (and a held route
   * tour) through the ordinary arbitration — never two tours
   * stacked. The replacement is filed (seat_tour_replaced) so
   * the field can tell a door replacement from a fresh start.
   */
  const startTourFromLookup = (mode: TourMode) => {
    const heldKind = tourSeatOpen ? (doorHoldRef.current?.kind ?? null) : null;
    setLookupOpen(false);
    if (tourSeatOpen) {
      setTourSeatOpen(false);
      setSeatCarry(null);
      doorHoldRef.current = null;
      void emitEvent(
        'seat-door',
        'seat_tour_replaced',
        { held_tour: heldKind },
        { lat: position?.lat ?? null, lng: position?.lng ?? null, movementMode: rideMode },
      );
    }
    setTourMode(mode);
    startTour(false, mode);
  };

  /**
   * The seat door, freeform side (Dec 3, 2026): pause the
   * tour where it stands — its state is HELD, never ended —
   * take its context carry, and open the seat over it. The
   * door pauses only a tour that is actually sounding: a tour
   * the listener already paused (or one holding a banner)
   * keeps its own state, and the return respects it.
   */
  const openSeatFromFreeform = () => {
    if (!seatDoorAvailable) return;
    const carry = engine.seatCarry();
    const pausedByUs = !view.userPaused && view.banner === null;
    if (pausedByUs) engine.pauseByUser();
    doorHoldRef.current = { kind: 'freeform', pausedByUs };
    setSeatCarry(carry);
    setTourSeatOpen(true);
    void emitEvent(
      'seat-door',
      'seat_door_opened',
      {
        tour: 'freeform',
        place_key: carry.placeKey,
        place_name: carry.placeName,
        told_tales: carry.toldTales.length,
      },
      { lat: position?.lat ?? null, lng: position?.lng ?? null, movementMode: rideMode },
    );
  };

  /** The seat door, route side (Dec 3, 2026): the same hold,
   * judged on the runner's own pause state — a listener pause
   * or a guard pause is the tour's own and is never stacked
   * over; the door pauses only a sounding, unpaused tour. */
  const openSeatFromRoute = () => {
    if (!seatDoorAvailable) return;
    const runner = routeRunnerRef.current;
    if (!runner) return;
    const carry = runner.seatCarry();
    const rv = routeView;
    const pausedByUs =
      rv?.phase === 'playing' && !rv.userPaused && !rv.guardPaused;
    if (pausedByUs) runner.pauseByUser();
    doorHoldRef.current = { kind: 'route', pausedByUs };
    setSeatCarry(carry);
    setTourSeatOpen(true);
    void emitEvent(
      'seat-door',
      'seat_door_opened',
      {
        tour: 'route',
        place_key: carry.placeKey,
        place_name: carry.placeName,
        told_tales: carry.toldTales.length,
      },
      { lat: position?.lat ?? null, lng: position?.lng ?? null, movementMode: rideMode },
    );
  };

  /**
   * The return (Dec 3, 2026): the seat's "Back to tour" door.
   * The seat closes and the held tour resumes IN PLACE. A
   * tour the door itself paused is resumed by the door; a
   * tour the listener had paused stays paused (their pause is
   * never overridden). The freeform side then runs the
   * standing return reconciliation — the pause fix's
   * semantics: if the platform discarded the audio element
   * while the seat covered the tour, the current item is
   * re-driven in place; a deliberate listener pause is never
   * touched by it. The route side's resumeByUser is its own
   * return discipline (re-prime + resume), so nothing further
   * runs there. A tour that ended behind the seat is not
   * resumed at all — the close simply lands wherever the app
   * now stands.
   */
  const returnFromSeatToTour = () => {
    const hold = doorHoldRef.current;
    doorHoldRef.current = null;
    setSeatCarry(null);
    setTourSeatOpen(false);
    if (!hold) return;
    if (hold.kind === 'freeform') {
      if (engine.view().phase === 'active') {
        if (hold.pausedByUs) engine.resumeByUser();
        void engine.reconcileOnReturn();
      }
    } else if (routeActive) {
      if (hold.pausedByUs) routeRunnerRef.current?.resumeByUser();
    }
    void emitEvent(
      'seat-door',
      'seat_door_returned',
      { tour: hold.kind, resumed: hold.pausedByUs },
      { lat: position?.lat ?? null, lng: position?.lng ?? null, movementMode: rideMode },
    );
  };

  /** The freeform End Tour tap: end the engine and give the session up. */
  const endFreeform = () => {
    engine.endTour();
    if (freeformClaimRef.current) {
      sessionAuthority.release(freeformClaimRef.current);
      freeformClaimRef.current = null;
    }
  };

  /**
   * P2 salvage — pointerdown-first-action: the tour starts on the
   * START tap's pointerdown (the earliest user-activation moment),
   * not on click, which trails it by the tap's full press duration.
   * Keyboard activation has no pointerdown; it arrives as a click
   * with detail === 0 and takes the same path. A mouse/touch tap
   * fires BOTH events — the detail guard keeps it to one start.
   */
  const startOnPointerDown = (resume: boolean) => (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    startTour(resume);
  };
  const startOnKeyboardClick = (resume: boolean) => (e: React.MouseEvent) => {
    if (e.detail !== 0) return; // a real tap already started on pointerdown
    startTour(resume);
  };


  // ---------------------------------------------------------- background render
  // (Dec 10, 2026) The episode poller + piece waiter: while a
  // server episode renders, the manifest card shows progress
  // and the runner's queue resolves pieces as they land. The
  // poller stops at a terminal state; locking the phone simply
  // suspends it — the server keeps rendering and push (or the
  // next open) carries the news.
  //
  // Episode-path telemetry (Dec 13, 2026): the Dec 13 field
  // failure was unreconstructable because this whole path
  // filed nothing. Every door now files: create, notify tap,
  // subscribe outcome, load attempt/outcome (transient vs
  // definitive), pre-load start/finish, forget with reason,
  // recovery lookup outcome. Payload keys episode_id /
  // outcome / source / state / pieces / done / failed /
  // total need
  // adding to the analytics_recent_events view allowlist
  // (supabase/migrations) to be visible there; the events
  // land in analytics_events regardless.
  const emitEpisodeEvent = (type: string, payload: Record<string, unknown>) => {
    const pos = positionRef.current;
    void emitEvent(routeSessionRef.current || 'route-episode', type, payload, {
      lat: pos?.lat ?? null,
      lng: pos?.lng ?? null,
      movementMode: tourMode,
    });
  };

  /** Notify tap, either door: file the tap, then the subscribe verdict. */
  const requestRoutePush = (source: 'episode-card' | 'manifest') => {
    emitEpisodeEvent('route_episode_notify_tap', { source });
    void enableRoutePush(deviceKey()).then(outcome => {
      setPushUi(pushState());
      emitEpisodeEvent('route_episode_subscribe', {
        source,
        outcome: outcome.ok ? 'subscribed' : 'failed',
        reason: outcome.stage,
      });
      if (outcome.ok) setRouteStatus('');
    });
  };

  const noteEpisode = (episode: RouteEpisode) => {
    episodeRef.current = episode;
    setEpisodeProgress({
      episodeId: episode.id,
      destinationName: episode.destinationName,
      state: episode.state,
      readyPieces: episode.pieces.filter(p => p.state === 'ready').length,
      totalPieces: episode.pieces.length,
    });
    for (const [itemId, waiters] of [...episodeWaitersRef.current]) {
      const piece = episode.pieces.find(p => p.id === itemId);
      if (piece?.state === 'ready' && piece.path) {
        episodeWaitersRef.current.delete(itemId);
        for (const resolve of waiters) resolve(bucketUrl(piece.path));
      } else if (piece?.state === 'failed' || episode.state === 'failed') {
        episodeWaitersRef.current.delete(itemId);
        for (const resolve of waiters) resolve(null);
      }
    }
    if (episode.state !== 'rendering' && episodePollRef.current !== null) {
      window.clearInterval(episodePollRef.current);
      episodePollRef.current = null;
    }
  };

  const ensureEpisodePoller = (episodeId: string) => {
    if (episodePollRef.current !== null) return;
    episodePollRef.current = window.setInterval(() => {
      void fetchRouteEpisode(episodeId).then(ep => {
        if (ep) noteEpisode(ep);
      });
    }, 2500);
  };

  /** Runner dep: wait (bounded) for one server piece; null = synth on device. */
  const awaitEpisodePiece = (itemId: string): Promise<string | null> => {
    const episode = episodeRef.current;
    if (!episode) return Promise.resolve(null);
    const piece = episode.pieces.find(p => p.id === itemId);
    if (piece?.state === 'ready' && piece.path) return Promise.resolve(bucketUrl(piece.path));
    if (piece?.state === 'failed' || episode.state === 'failed') return Promise.resolve(null);
    if (!piece && episode.state === 'ready') return Promise.resolve(null);
    // Pieces the server never owed (re-bridge commissions,
    // seam fallbacks) must not wait: only color pieces can
    // legitimately arrive after the episode was posted.
    if (!piece && !itemId.startsWith('color:')) return Promise.resolve(null);
    ensureEpisodePoller(episode.id);
    return new Promise(resolve => {
      const waiters = episodeWaitersRef.current.get(itemId) ?? [];
      waiters.push(resolve);
      episodeWaitersRef.current.set(itemId, waiters);
      window.setTimeout(() => resolve(null), 240_000);
    });
  };

  const episodeBedUrls = (): string[] => [
    bucketUrl('ambience/ocean-rec-v1.m4a'),
    bucketUrl('ambience/road-rec-v1.m4a'),
    bucketUrl('ambience/city-air-rec-v1.m4a'),
    bucketUrl('ambience/quiet-street-rec-v1.m4a'),
    bucketUrl('ambience/canyon-wind-v1.m4a'),
  ];

  /**
   * Stage a background-rendered episode for departure: claim
   * the session, build the runner through the same factory as
   * a live build, hold the plan behind its manifest card. The
   * Start tour tap (beginStaged) is the car-start gesture.
   */
  const stageLoadedEpisode = async (episode: RouteEpisode) => {
    const plan = applyEpisodePieces(episode);
    const sessionId = `route-${Date.now()}`;
    routeSessionRef.current = sessionId;
    const claim = sessionAuthority.claim('route-tour', sessionId);
    routeClaimRef.current = claim;
    engineRef.current?.endTour();
    latchRideMode(tourMode);
    setAskOpen(false);
    let captureFailureFiled = false;
    const planAudience = (episode.meta?.audience as RouteAudience | undefined) ?? plan.audience;
    const planHasKidSurfaces =
      (plan.kidPoolUnitIds?.length ?? 0) > 0 ||
      plan.items.some(it => it.kidPool) ||
      plan.items.some(it => it.kind === 'preview' && it.text?.startsWith('Back seat, our adventure'));
    const runner = makeRouteRunner({
      sessionId,
      mode: tourMode,
      audience: planAudience,
      kidsInCar: planHasKidSurfaces && planAudience === 'family',
      kidsStopFilter: planHasKidSurfaces,
      getDestPlaceKey: () => null,
      narration: {
        voice: DEFAULT_NARRATION_VOICE,
        synthesize: text => synthesizeSpeech(text),
        generateStory: prompt => generateStoryText(prompt),
      },
      fileCaptureFailure: kind => {
        if (captureFailureFiled) return;
        captureFailureFiled = true;
        const pos = positionRef.current;
        void emitEvent(
          sessionId,
          'route_episode_capture_failed',
          { kind },
          { lat: pos?.lat ?? null, lng: pos?.lng ?? null, movementMode: tourMode },
        );
      },
    });
    routeRunnerRef.current = runner;
    runner.prime();
    noteEpisode(episode);
    setRouteRunner(runner);
    setRouteActive(true);
    setRouteFormOpen(false);
    setEpisodeCard(null);
    const manifest = episode.manifest as unknown as RouteManifest | null;
    setRouteManifest(
      manifest ??
        buildManifest(plan, new Set(), {
          originName: plan.items.find(it => it.kind === 'story' && it.unit)?.unit?.placeName ?? 'Here',
        }),
    );
    await runner.stage(plan);
  };

  /**
   * Surface a fetched episode as its card. A ready episode
   * stands at 'awaiting-preload' — the card renders BEFORE
   * any pre-load, and the ~12MB burst rides the driver's
   * tap (Dec 13, 2026: pre-load-on-open was a plausible half
   * of that day's "app failed", and a push tap is consent to
   * look, not to download).
   */
  const surfaceEpisodeCard = (episode: RouteEpisode) => {
    noteEpisode(episode);
    setEpisodeRetry(null);
    if (episode.state === 'failed') {
      setEpisodeCard({ episode, phase: 'failed', done: 0, total: 0 });
      return;
    }
    if (episode.state === 'rendering') {
      setEpisodeCard({ episode, phase: 'recording', done: 0, total: episode.pieces.length });
      ensureEpisodePoller(episode.id);
      return;
    }
    setEpisodeCard({ episode, phase: 'awaiting-preload', done: 0, total: 0 });
  };

  /**
   * The recovery door (Dec 13, 2026): ask the server for this
   * device's newest live episode. Silent when the deployed
   * function predates the action ('unsupported') — Erik
   * deploys function changes separately, so the client must
   * be safe before that deploy lands.
   */
  const recoverEpisodeForDevice = async (): Promise<boolean> => {
    const { episode, outcome, failure } = await latestEpisodeForDevice(deviceKey());
    emitEpisodeEvent('route_episode_recovery', {
      outcome,
      ...(episode ? { episode_id: episode.id, topic: episode.destinationName } : {}),
      ...(failure ? { reason: failureLabel(failure) } : {}),
    });
    if (!episode) return false;
    rememberEpisodeId(episode.id, episode.destinationName);
    surfaceEpisodeCard(episode);
    return true;
  };

  /**
   * Load an episode by id (push deep link, remembered id,
   * retry tap, recording landed). The pointer retires ONLY
   * on a definitive answer (404/410 — gone or expired); a
   * transient failure (timeout, network, 5xx, offline) keeps
   * the pointer, stands the retry card, and tries the
   * recovery door in case the server holds a newer episode.
   * Dec 13, 2026: the old forget-on-any-failure erased the
   * only pointer to a perfectly rendered episode.
   */
  const loadEpisodeCard = async (
    episodeId: string,
    source: 'deeplink' | 'remembered' | 'retry' | 'recording-ready',
  ) => {
    emitEpisodeEvent('route_episode_load', { episode_id: episodeId, source, outcome: 'attempt' });
    const result = await fetchRouteEpisodeDetailed(episodeId);
    if (result.episode) {
      emitEpisodeEvent('route_episode_load', {
        episode_id: episodeId,
        source,
        outcome: 'loaded',
        state: result.episode.state,
        topic: result.episode.destinationName,
      });
      rememberEpisodeId(result.episode.id, result.episode.destinationName);
      surfaceEpisodeCard(result.episode);
      return;
    }
    const verdict = classifyEpisodeFetchFailure(result.failure);
    emitEpisodeEvent('route_episode_load', {
      episode_id: episodeId,
      source,
      outcome: verdict === 'definitive' ? 'gone' : 'transient-failure',
      reason: failureLabel(result.failure),
    });
    if (verdict === 'definitive') {
      forgetEpisodeId();
      emitEpisodeEvent('route_episode_forget', {
        episode_id: episodeId,
        source,
        reason: failureLabel(result.failure),
      });
      setEpisodeCard(null);
      setEpisodeRetry(null);
      // The pointer's episode is gone; the device may still
      // hold a newer one worth surfacing.
      await recoverEpisodeForDevice();
      return;
    }
    // Transient: pointer KEPT. Retry card up, then the
    // recovery door — it may answer where the direct fetch
    // could not, or hold a newer episode entirely.
    setEpisodeRetry({
      episodeId,
      destinationName: rememberedEpisodeDestination(),
    });
    await recoverEpisodeForDevice();
  };

  /**
   * Pre-load on tap (Dec 13, 2026): the only door into the
   * cache burst. thenStage continues straight to the manifest
   * card; otherwise the card settles at 'ready' (pre-loaded)
   * for the car-start tap later.
   */
  const preloadEpisodeCard = async (episode: RouteEpisode, thenStage: boolean) => {
    emitEpisodeEvent('route_episode_preload', {
      episode_id: episode.id,
      outcome: 'start',
      pieces: episode.pieces.length,
      topic: episode.destinationName,
    });
    setEpisodeCard({ episode, phase: 'preloading', done: 0, total: 0 });
    try {
      const result = await preloadEpisode(episode, episodeBedUrls(), (done, total) => {
        setEpisodeCard({ episode, phase: 'preloading', done, total });
      });
      emitEpisodeEvent('route_episode_preload', {
        episode_id: episode.id,
        outcome: result.failed > 0 ? 'finished-with-failures' : 'finished',
        done: result.done,
        total: result.total,
        failed: result.failed,
      });
      if (thenStage) {
        await stageLoadedEpisode(episode);
      } else {
        setEpisodeCard({ episode, phase: 'ready', done: result.done, total: result.total });
      }
    } catch {
      emitEpisodeEvent('route_episode_preload', {
        episode_id: episode.id,
        outcome: 'failed',
      });
      // Pre-load is an optimization, never a toll booth: the
      // card returns to awaiting-preload and Start still
      // streams exactly as a live build does.
      setEpisodeCard({ episode, phase: 'awaiting-preload', done: 0, total: 0 });
    }
  };

  // On open: a push deep link (?episode=) or a remembered id
  // surfaces the card (pre-load on tap, deep link included —
  // see surfaceEpisodeCard); with no pointer at all, the
  // recovery door asks the server what this device holds.
  useEffect(() => {
    if (!ROUTE_MODE_ENABLED) return;
    const param = new URLSearchParams(window.location.search).get('episode');
    if (param) {
      void loadEpisodeCard(param, 'deeplink');
      return;
    }
    const remembered = rememberedEpisodeId();
    if (remembered) {
      void loadEpisodeCard(remembered, 'remembered');
      return;
    }
    void recoverEpisodeForDevice();
    // Mount-only: the episode doors are read once per open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // When a recording card's episode lands ready, re-surface it
  // at awaiting-preload (card first; pre-load still rides a tap).
  useEffect(() => {
    if (!episodeCard || episodeCard.phase !== 'recording') return;
    if (episodeProgress?.episodeId !== episodeCard.episode.id) return;
    if (episodeProgress.state === 'ready') {
      void loadEpisodeCard(episodeCard.episode.id, 'recording-ready');
    } else if (episodeProgress.state === 'failed') {
      setEpisodeCard({ ...episodeCard, phase: 'failed' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeProgress]);

  // Route runner factory (Dec 10, 2026): one construction for
  // both doors into a route episode — the live build below and
  // a background-rendered episode loaded from its durable row.
  // The deps are the gates, exactly as buildRoute wired them:
  // Q&A/suggestions by declared mode, Earl by audience.
  const makeRouteRunner = (args: {
    sessionId: string;
    mode: TourMode;
    audience: RouteAudience;
    getDestPlaceKey: () => string | null;
    fileCaptureFailure: (kind: 'plan' | 'outcome') => void;
    narration: NarrationDeps;
    /** Rider preset snapshot for this build (◆5 inference, stop appetite). */
    rider?: RiderPreset | null;
    /** Recovered-episode kid gates, derived locally from the plan (server stays preset-blind). */
    kidsInCar?: boolean;
    kidsStopFilter?: boolean;
  }): RoutePlanRunner => {
    const { sessionId, mode, audience, getDestPlaceKey, fileCaptureFailure, narration } = args;
    const rider = args.rider ?? null;
    const qaAtBuild = qaGateOpen(ROUTE_MODE_ENABLED, mode);
    const runner = new RoutePlanRunner({
      audio: createBrowserAudio(),
      synthUrl: async text => {
        const blob = await narration.synthesize(text);
        return URL.createObjectURL(blob);
      },
      // The wrap-up's seam (render-ahead pipeline, Nov 4,
      // 2026): synthesis WITH the standing audio finish — the
      // finish the wrap-up always carried when it rendered at
      // preparation time, now applied when its queue render
      // runs during the tour.
      synthFinishedUrl: async text => {
        const blob = await narration.synthesize(text);
        return URL.createObjectURL(await finishLiveRenderBlob(blob));
      },
      // Background render (Dec 10, 2026): pieces the server is
      // still rendering resolve through the episode poller;
      // null (failed/timeout/no episode) falls through to the
      // on-device synth seams above.
      awaitPreRendered: itemId => awaitEpisodePiece(itemId),
      ...(qaAtBuild
        ? {
            generateAnswer: (prompt: string) => generateAnswerText(prompt),
            answerModelLabel: LEO_QA_MODEL_ID,
          }
        : {}),
      // Solicited suggestions (v16.2 Slice 4): candidate supply
      // wired ONLY when the suggestion gate is open for this
      // ride — the dep is the runner's gate, so a Driving route
      // runner cannot answer a suggestion ask at all. Supply is
      // the Slice 2 layer's own discovery over the drive's
      // anchors; the shelf-key bonus is left unwired here (the
      // freeform Tour injects its own index on its refreshes).
      // Stop appetite (W0): a 'none' preset surfaces no stop
      // proposals this build — the supply dep is the gate.
      ...(suggestionGateOpen(ROUTE_MODE_ENABLED, mode) && rider?.stopAppetite !== 'none'
        ? {
            suggestionCandidates: async (anchors: EventAnchor[]) =>
              discoverEventCandidates(anchors, {
                kidsInCar: args.kidsStopFilter ?? rider?.occupants === 'kids',
                // Events feed opt-in (Nov 18, 2026 integration):
                // gated feed events ride the supply pool as
                // candidates; the composer's verifiably-open-now
                // pick can never select one in v1 (no hours).
                eventsFeed: combinedEventsFeed,
                // Live-spend telemetry (v16.2 Slice 8): the
                // supply's Places asks, cap-trips, and
                // degraded serves file on the same emit path
                // as every other runner event.
                onSpendEvent: (type, payload) => {
                  const pos = positionRef.current;
                  void emitEvent(sessionId, type, payload, {
                    lat: pos?.lat ?? null,
                    lng: pos?.lng ?? null,
                    movementMode: mode,
                  });
                },
              }),
            // Place-memory callbacks (v16.2 Slice 6): the
            // drive-record supply rides the SAME gate as the
            // candidate supply — wired together or not at all.
            placeMemoryRecords: () => loadDriveRecords(driveRecordStore),
          }
        : {}),
      // Duo (v16.2 Slice 9): Earl's synthesis seam, wired ONLY
      // when the duo gate is open for this build (flag on +
      // audience not Family — the duo fence is the audience,
      // not the declared mode: Earl rides Passenger and
      // Driving alike). The dep is the runner's gate: with no
      // seam wired, a duo item can never sound. Synthesis is
      // the verified Earl recipe (Algenib + brisk director's
      // notes + the duration verification gate) — a segment
      // that fails verification throws here and the runner
      // drops it, per the skip-fallback doctrine.
      ...(duoGateOpen(ROUTE_MODE_ENABLED, audience) && rider?.occupants !== 'kids' && !args.kidsStopFilter
        ? {
            synthEarlUrl: async (text: string) => {
              const blob = await synthesizeEarlSpeech(text);
              return URL.createObjectURL(blob);
            },
          }
        : {}),
      inferenceScale: inferenceScaleFor(rider),
      kidsInCar: args.kidsInCar ?? (rider?.occupants === 'kids' && audience === 'family'),
      kidsStopFilter: args.kidsStopFilter ?? rider?.occupants === 'kids',
      onStoryHeard: unit => {
        void recordHeard(sessionId, deviceKey(), unit.placeName, unit.storyText, unit.lat, unit.lng);
      },
      onDriveRecord: record => {
        saveDriveRecord(driveRecordStore, { ...record, destinationPlaceKey: getDestPlaceKey() });
      },
      // Episode capture (Nov 4, 2026): the runner files the
      // outcome row's payload at tour close; this wiring only
      // persists it. Fire-and-forget — deliverEpisodeCapture
      // never throws, and a failed insert (the table doesn't
      // exist until Erik pastes the SQL) changes nothing.
      episodeIds: { tourId: sessionId, buildId: BUILD_ID },
      onEpisodeOutcome: payload => {
        void deliverEpisodeCapture({
          insert: captureRouteEpisode,
          row: {
            tourId: sessionId,
            kind: 'outcome',
            buildId: BUILD_ID,
            payload: payload as unknown as Record<string, unknown>,
          },
          onFailure: () => fileCaptureFailure('outcome'),
        });
      },
      onEvent: (type, payload) => {
        const pos = positionRef.current;
        void emitEvent(sessionId, type, payload, { lat: pos?.lat ?? null, lng: pos?.lng ?? null, movementMode: mode });
      },
      // Ambient bed (Nov 5, 2026): route tours only — this
      // runner exists only for route mode, so freeform never
      // gets a bed in v1. Loops live in the tts-audio bucket
      // beside the story audio; the on/off state is the
      // persisted kill-switch setting (default ON).
      // v1.2 (Nov 6, 2026): ocean/road/city/street point at the
      // CC0 field recordings Erik approved (-rec-v1 keys);
      // canyon wind stays the procedural render. The procedural
      // originals remain in the bucket as unreferenced fallbacks.
      bed: {
        assets: {
          ocean: bucketUrl('ambience/ocean-rec-v1.m4a'),
          road: bucketUrl('ambience/road-rec-v1.m4a'),
          city: bucketUrl('ambience/city-air-rec-v1.m4a'),
          street: bucketUrl('ambience/quiet-street-rec-v1.m4a'),
          canyon: bucketUrl('ambience/canyon-wind-v1.m4a'),
        },
        enabled: loadAmbientEnabled(),
        declaredMode: mode,
      },
    });
    return runner;
  };

  /**
   * Route build (v16.1; composer v2, Nov 3, 2026): ONE static
   * composition pass at departure. The composition's live calls
   * are exactly three per build: one Gemini parse (local
   * fallback), one Places text search, one Routes computeRoutes
   * — each maps call walks ALL configured Google keys until one
   * answers (Nov 3, 2026: the keys' API-restriction lists differ
   * per key, so key selection is per call, never once per build).
   * The Coverage Guarantee pass after composition may add bounded
   * plan-time calls (discovery + generation + TTS + ingest, ≤2
   * generated stories) ONLY when the composed plan has a dead
   * stretch over 180 s — see fillRouteGaps. Library rows are
   * fetched HEARD-AWARE (composer v3.1): the fair candidate
   * order (round-robin across the whole path's progress
   * deciles, then topic-connected portals) is read in parallel
   * chunks until each decile holds its target of UNHEARD
   * candidates — the old ≤120 + ≤30 caps are what a fresh
   * shelf stops at; heard-saturated windows read deeper,
   * bounded by the read ceilings — never a shelf scan, and
   * no stretch of the drive is crowded out by a dense start.
   * Heard exclusion is STORY-level (composer v3.1): the ledger
   * files each telling's verbatim story text, so the build
   * matches fetched units against the filed texts and excludes
   * exactly the (place, angle) tellings heard — an unheard
   * angle of a heard place stays in play. Place-name labels
   * are still read for the subject-level consumers that speak
   * them (owed discharge, the manifest's new-to-you count).
   */
  const buildRoute = async (saved?: SavedDestination) => {
    // Episode capture (Nov 4, 2026): the build's clock starts
    // at the tap — the stage marks below are the boundaries
    // the plan row files as its latency record.
    const buildT0 = Date.now();
    const origin = positionRef.current ?? (position ? { lat: position.lat, lng: position.lng } : null);
    if (!origin) {
      setRouteStatus('Miles needs your location first — give it a moment, then try again.');
      return;
    }
    // Saved destination (Dec 13, 2026): one tap composes
    // immediately — the saved name is the destination text and
    // its coordinates ride as the resolveDestination selection,
    // so no geocode stands between the tap and the compose.
    const destText = saved ? saved.name : routeDest;
    if (destText.trim().length === 0) {
      setRouteStatus('Tell Miles where you’re headed.');
      return;
    }
    // A picker pause left by a superseded build resolves as a
    // Back — that build abandons quietly (it discards its own
    // runner on the null pick) rather than hanging forever.
    routePickResolveRef.current?.(null);
    routePickResolveRef.current = null;
    setRoutePicker(null);
    setRouteBuilding(true);
    setRouteBuildingDest(destText.trim());
    setRouteFailure(null);
    setRouteBuildStage('route');
    setRouteStatus(ROUTE_BUILD_STAGE_LABELS.route);
    // One session id for the whole build, minted up front so a
    // build-time failure (geocode / route) files its telemetry
    // under the same id the tour itself would have used.
    const sessionId = `route-${Date.now()}`;
    routeSessionRef.current = sessionId;
    // Rider preset snapshot (Dec 13, 2026): the chip state at the
    // Build tap composes this drive; later chip taps belong to
    // the next build. Paused profile ⇒ presets inert (spec §7).
    const rider: RiderPreset | null = profilePaused ? null : riderPreset;
    const kidsInCar = rider?.occupants === 'kids' && routeAudience === 'family';
    // Telemetry (◆6): anonymous preset class only — never the
    // label, never field values.
    void emitEvent(
      sessionId,
      'route_preset_class',
      { preset_class: riderPresetClass(rider) },
      { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
    );
    // Session arbitration (Nov 6, 2026 — lane A): this build
    // takes the session NOW. Any earlier build is superseded
    // from this instant — build-vs-build rivalry ends at
    // start, not at completion. A freeform tour still running
    // is NOT ended here: it yields at handover, the point of
    // no return, so a build the driver backs out of never
    // costs them their tour. This build's own standing is
    // re-checked after every await via superseded(): when a
    // newer intent (a freeform start, another build) has
    // retired it, it discards its plan and runner silently
    // and leaves the screen to its new owner — it never
    // stages, never feeds, never sounds over the session
    // that replaced it. One route_build_superseded files for
    // the record, however many checkpoints notice.
    let claim = sessionAuthority.claim('route-build', sessionId);
    routeBuildClaimRef.current = claim;
    let supersedeFiled = false;
    const superseded = (): boolean => {
      if (sessionAuthority.isCurrent(claim)) return false;
      if (!supersedeFiled) {
        supersedeFiled = true;
        const cur = sessionAuthority.current();
        void emitEvent(
          sessionId,
          'route_build_superseded',
          {
            superseded_by_kind: cur?.kind ?? 'none',
            superseded_by_id: cur?.id ?? '',
          },
          { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
        );
      }
      return true;
    };
    // The destination's library place_key (addendum 2), derived
    // once the library rows are in — the runner's drive record
    // is enriched with it at write time via this closure.
    let destPlaceKey: string | null = null;
    // The runner — and its audio element — is constructed and
    // PRIMED here, synchronously inside the Build tap, before the
    // build's first await (Nov 3, 2026 first-sound fix). Freeform
    // primes inside its START tap; the route player used to be
    // constructed only after the whole async build (parse →
    // geocode → routes → library fetches → plan-time rendering),
    // minutes past the tap, so its first play fell outside the
    // gesture window: WebKit refused it, the unlock latch never
    // earned, and the tour opened silent while claiming to speak.
    // The tap prime rides the local sample on the ROUTE element;
    // the composed plan is handed to this same runner below. A
    // build that fails discards the runner (a primed element,
    // nothing filed, no tour ran).
    // Phase-2 Q&A wiring is decided at tap time too: the runner
    // receives the answer generator ONLY when the declared-mode
    // gate is open for this ride. A driving route runner has no
    // generator dep at all — the Q&A pipeline is unreachable in
    // it, not hidden.
    // Episode capture (Nov 4, 2026): at most ONE
    // route_episode_capture_failed telemetry event per build,
    // however many rows fail to land (a missing table before
    // Erik's SQL paste is an expected state — the signal must
    // stay meaningful, not become per-build noise). The latch
    // is a plain closure: the outcome dep below can fire long
    // after this function returns, and it shares the latch.
    let captureFailureFiled = false;
    const fileCaptureFailure = (kind: 'plan' | 'outcome') => {
      if (captureFailureFiled) return;
      captureFailureFiled = true;
      const pos = positionRef.current;
      void emitEvent(
        sessionId,
        'route_episode_capture_failed',
        { kind },
        { lat: pos?.lat ?? null, lng: pos?.lng ?? null, movementMode: tourMode },
      );
    };
    // The Q&A wiring (phase 2): while the QA park stands
    // (Dec 3, 2026) qaGateOpen is closed, so no route runner
    // is ever built with an answer generator — the runner's
    // dep-absence refusal is the parked state's second door.
    // The narration seam (addendum 5): ONE deps object for
    // every piece of route-mode live narration in this build —
    // the runner's bridge/preview synthesis, the gap-fill
    // pass's gap stories, and the wrap-up (text authored
    // below; its synthesis rides the runner's render queue
    // through synthFinishedUrl) all draw from it, in Miles'
    // solo voice. A future second chair changes this wiring
    // and the narration layer, nothing else.
    const narration: NarrationDeps = {
      voice: DEFAULT_NARRATION_VOICE,
      synthesize: text => synthesizeSpeech(text),
      generateStory: prompt => generateStoryText(prompt),
    };
    const runner = makeRouteRunner({
      sessionId,
      mode: tourMode,
      audience: routeAudience,
      getDestPlaceKey: () => destPlaceKey,
      fileCaptureFailure,
      narration,
      rider,
    });
    routeRunnerRef.current = runner;
    runner.prime();
    let handedOver = false;
    const discardRunner = () => {
      if (handedOver) return;
      if (routeRunnerRef.current === runner) routeRunnerRef.current = null;
      runner.dispose();
    };
    try {
      const nowMs = Date.now();
      const parsed = await parseRouteInput(
        destText,
        nowMs,
        import.meta.env.VITE_GEMINI_API_KEY as string | undefined,
      );
      if (superseded()) {
        discardRunner();
        return;
      }
      // Erik, Nov 3, 2026: ride duration replaces Arrive-by. The
      // parser still reads a typed "by <time>" clause, but no
      // arrival time is solicited by the UI or used anywhere —
      // the Routes drive-time estimate is the composition's sole
      // budget (budgetSecFor below).
      // `let`, not `const` (tone suggestion, Nov 7, 2026): the
      // seam staging below REASSIGNS input.tone to the settled
      // final tone before the first compose, so every compose
      // and the episode capture read the settled value. Until
      // the seam, input.tone is only the parser's prose read —
      // provisional, never composed on.
      let input = {
        ...parsed,
        arrivalTimeMs: null,
        tone: parsed.tone ?? rider?.toneLean ?? null,
        // Thread menu (Nov 5, 2026 — the re-anchor amendment):
        // topics travel EMPTY from the intake. The blind picks
        // the chips provided are gone — the only place a theme
        // is chosen for a route build is the menu after the
        // cast fetch, which offers the threads this drive can
        // actually carry (the parser's own topic read of the
        // prose is no longer a pick either; the menu supersedes
        // it, exactly as the audience control superseded any
        // prose reading of the rating).
        topics: [] as string[],
        // Audience coloring (Nov 5, 2026): the rating is the
        // control's value, period — the parse never produces
        // one, and there is no prose that can talk a Standard
        // build Family or a Family build Standard.
        audience: routeAudience,
      };
      // Every configured Google key, in order (Nov 3, 2026): the
      // bundle's keys carry DIFFERENT API-restriction lists —
      // Places (New) answers on one key, Routes on another — so
      // geocodeDestination / computeRoute each walk this list
      // until a key answers, per call.
      const googleKeys = [
        import.meta.env.VITE_GOOGLE_PLACES_API_KEY as string | undefined,
        import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined,
        import.meta.env.VITE_GEMINI_API_KEY as string | undefined,
      ].filter((k): k is string => typeof k === 'string' && k.length > 0);
      // Destination resolution (Nov 4, 2026): a destination
      // that arrived WITH coordinates (a Places selection)
      // would resolve locally inside resolveDestination — no
      // geocode, immune to key restrictions. Free text still
      // geocodes, with the key rotation AND the one retry pass
      // behind it (tap 1 of Erik's first stationary test died
      // on the single-pass merged failure — see
      // routeMode.geocodeDestination). A saved destination
      // (Dec 13, 2026) is the selection this seam always
      // anticipated: its coordinates resolve locally.
      const savedSelection: GeocodedDestination | null = saved
        ? {
            name: saved.name,
            address: saved.address,
            location: { lat: saved.lat, lng: saved.lng },
          }
        : null;
      const geocodeStartMs = Date.now();
      const geo = await resolveDestination(input.destinationText, googleKeys, savedSelection);
      const geocodeEndMs = Date.now();
      if (superseded()) {
        discardRunner();
        return;
      }
      if (!geo.destination) {
        // The failure SURFACES (Nov 4, 2026): a dedicated
        // failed state with a Try again (routeBuildFailure
        // carries the Nov 3 class split as its copy), in place
        // of the status-line whisper that left tap 1's dead
        // build looking merely quiet. The class still files
        // to telemetry, so the blockage stays visible in
        // analytics rather than masked as a bad query.
        setRouteStatus('');
        setRouteFailure(routeBuildFailure('geocode', geo.failure));
        void emitEvent(
          sessionId,
          'route_build_failed',
          { stage: 'geocode', reason: geo.failure ?? 'unknown' },
          { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
        );
        discardRunner();
        return;
      }
      const geocoded = geo.destination;
      // Saved destinations (Dec 13, 2026): the resolved place
      // is saveable from here on — name + coordinates, the
      // offer renders on the route forms and the episode card.
      setLastResolvedDest({
        name: geocoded.name,
        lat: geocoded.location.lat,
        lng: geocoded.location.lng,
        address: geocoded.address,
      });
      const routed = await computeRoute(origin, geocoded.location, googleKeys);
      const routeEndMs = Date.now();
      if (superseded()) {
        discardRunner();
        return;
      }
      if (!routed.route) {
        // Same surfaced failed state as the geocode exit —
        // one failure surface for every stage of the build.
        setRouteStatus('');
        setRouteFailure(routeBuildFailure('route', routed.failure));
        void emitEvent(
          sessionId,
          'route_build_failed',
          { stage: 'route', reason: routed.failure ?? 'unknown' },
          { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
        );
        discardRunner();
        return;
      }
      // Route choice (Nov 5, 2026) — phase A ends at this
      // hand-off. The Routes call returned every road it
      // found; the fork gate (competitiveness + divergence,
      // pure local geometry) decides whether the driver is
      // asked which road the episode composes on. The offered
      // facts file to telemetry on EVERY build, fork or not —
      // the friction audit that decides whether this step
      // earns its place (picker-show rate, non-fastest pick
      // rate) reads exactly this event.
      const offeredOptions = routed.options;
      const fork = qualifyingForkAlternatives(routed.route, offeredOptions.slice(1));
      const pickerShown = fork.length > 0;
      void emitEvent(
        sessionId,
        'route_alternatives_offered',
        {
          fork: pickerShown,
          count: offeredOptions.length - 1,
          durations: offeredOptions.map(o => o.durationSec),
        },
        { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
      );
      let route: ComputedRouteOption = offeredOptions[0];
      let pickedIndex = 0;
      // The picker's human dwell, excluded from the compose
      // stage timing below: it is neither maps nor compose
      // work (the end-to-end total keeps it — the listener
      // did live through it).
      let pickerDwellMs = 0;
      // Thread menu dwell (Nov 5, 2026): the same exclusion
      // as the fork picker's — human choice time is neither
      // maps nor compose work in the stage timings.
      let threadDwellMs = 0;
      if (pickerShown) {
        // The build pauses, pre-departure — the driver's own
        // seconds, the same character as the manifest card's
        // pause after it. The picker renders in the intake
        // card's status slot; the promise resolves on the
        // confirm tap, or with null on Back, which abandons
        // the build quietly: nothing composed, nothing spent.
        // No fork → this whole block is skipped and the build
        // proceeds on the default road exactly as before.
        const choices: RoutePickChoice[] = [
          { option: offeredOptions[0], captureIndex: 0 },
          ...fork.map(option => ({ option, captureIndex: offeredOptions.indexOf(option) })),
        ];
        setRouteStatus('Two good roads — pick the one you’re driving');
        const pickShownAtMs = Date.now();
        const pick = await new Promise<RoutePickChoice | null>(resolve => {
          routePickResolveRef.current = resolve;
          setRoutePicker({ choices, selected: 0 });
        });
        routePickResolveRef.current = null;
        setRoutePicker(null);
        pickerDwellMs = Date.now() - pickShownAtMs;
        if (!pick) {
          // A null pick is a Back — or a supersession retiring
          // the build through the same resolve (a freeform
          // start / a newer build resolves stale pickers
          // null). The superseded path files its event and
          // leaves the screen to its new owner.
          if (superseded()) {
            discardRunner();
            return;
          }
          discardRunner();
          setRouteStatus('');
          return;
        }
        if (superseded()) {
          discardRunner();
          return;
        }
        route = pick.option;
        pickedIndex = pick.captureIndex;
        void emitEvent(
          sessionId,
          'route_picked',
          {
            index: pickedIndex,
            is_fastest: route.durationSec === Math.min(...offeredOptions.map(o => o.durationSec)),
          },
          { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
        );
      }
      // The choice record: every offered road, whether the
      // picker showed, and the road phase B composes on. Set
      // on the plan below (beside fetchStats) — the runner
      // files it in the decisions record, capture copies it
      // onto the plan payload.
      const routeChoice: RouteChoiceRecord = {
        offered: offeredOptions.map(o => ({
          description: o.description,
          durationSec: o.durationSec,
          distanceMeters: o.distanceMeters,
          routeLabels: [...o.routeLabels],
        })),
        pickerShown,
        pickedIndex,
      };
      // The route is known — the build enters the compose
      // phase (library fetch → compose → guarantee → seating),
      // and the status line names it. The ride estimate itself
      // rides the manifest card from here (its runtime line).
      setRouteBuildStage(s => advanceRouteBuildStage(s, 'compose'));
      setRouteStatus(ROUTE_BUILD_STAGE_LABELS.compose);
      const budget = Math.min(
        budgetSecFor(route.durationSec),
        rider?.timeBudgetMin ? rider.timeBudgetMin * 60 : Number.POSITIVE_INFINITY,
      );
      const index = await fetchLibraryIndex();
      const [heardLabelList, heardTextList] = await Promise.all([
        fetchHeardTopics(deviceKey()),
        fetchHeardStoryTexts(deviceKey()),
      ]);
      const heardLabels = new Set(heardLabelList);
      const heardTexts = new Set(heardTextList);
      // Corridor lifetime cap (Nov 4, 2026, addendum B): the
      // ledger files one row per telling with topic = the
      // place name, so counting a place's labels counts its
      // tellings across ALL angles — the input to the route
      // composer's stretch-retirement predicate. The ledger
      // read carries its standing 500-row window, the same
      // evidence window story-level heard already works from.
      // Keyed by the shared place-name normalizer the composer
      // looks up with.
      const corridorTellingCounts = new Map<string, number>();
      for (const label of heardLabelList) {
        const key = normalizePlaceName(label);
        corridorTellingCounts.set(key, (corridorTellingCounts.get(key) ?? 0) + 1);
      }
      // Heard-aware fetch (composer v3.1, commit B): walk the
      // fair candidate order in parallel chunks of 12, filing
      // each read row heard/unheard by its story text, and keep
      // reading deeper into the order until every progress
      // decile holds its unheard target — a heard-saturated
      // stretch refills instead of starving the plan. A fresh
      // shelf stops at the old caps' worth of reads; the read
      // ceilings bound the worst case (see routeMode).
      const fetchOrder = orderFetchCandidates(index, route.path, geocoded.location, (pk, ang) => tagsFor(pk, ang), {
        userTopics: input.topics,
        // Kid tranche (Dec 14, 2026): kid rows enter the fetch
        // only under the Kids preset at its Family audience.
        kidsInBack: kidGateOpen(rider?.occupants, input.audience),
      });
      const fetched = await fetchHeardAwareCandidates({
        geoOrder: fetchOrder.geo,
        portalOrder: fetchOrder.portals,
        path: route.path,
        readRow: e => fetchLibraryRow(e.place_key, e.angle),
        rowText: row => row.story_text,
        heardTexts,
      });
      // Short cuts (Nov 12, 2026): a twin row's duration is
      // its MEASURED audio length from the production
      // ledger (bundled in data/shortCuts) — the text
      // estimate would misprice every window computed for
      // it. Every bake in this build goes through the one
      // helper so the fetch lanes can never disagree about
      // a version's length.
      const bakeDurationSec = (row: {
        place_key: string;
        angle: string;
        story_text: string | null;
      }): number =>
        shortCutDurationSecFor(row.place_key, row.angle) ?? estimateDurationSec(row.story_text);
      const units: LibraryUnit[] = [];
      for (const { row } of [...fetched.geo, ...fetched.portals]) {
        const tags = tagsFor(row.place_key, row.angle);
        units.push({
          id: `${row.place_key}|${row.angle}`,
          placeKey: row.place_key,
          placeName: row.place_name,
          angle: row.angle,
          lat: row.lat,
          lng: row.lng,
          durationSec: bakeDurationSec(row),
          topics: tags.topics,
          tone: tags.tone,
          toneSecondary: tags.toneSecondary,
          audioPath: row.audio_path,
          storyText: row.story_text,
          // Woven eligibility (Nov 4, 2026): the presence
          // audit's register call for this telling, from the
          // bundled presence data — the composer consults it
          // for thread support, the seating pass for members.
          wovenEligible: wovenEligibleFor(row.place_key, row.angle),
          // Audience coloring (Nov 5, 2026): the Protected
          // register from the same presence data (the
          // composer/seating/gap code reads it on the unit),
          // and the generated-rating stamp read off the row's
          // audio key — Family classifications consult both.
          protectedRegister: presenceFor(row.place_key, row.angle)?.protected ?? false,
          // Memorial class (memorial audit, Nov 7, 2026):
          // the audited death/memorial set from the bundled
          // memorial data — the humor kill reads it on the
          // unit (memorialClassFor); an unclassified row is
          // not memorial, the safe direction.
          memorial: memorialFor(row.place_key, row.angle),
          // On This Day (Dec 5, 2026): the telling's keyed
          // date from the generated date index — the composer
          // reads it as a preference at equal fit.
          anniversary: datesFor(row.place_key, row.angle),
          generatedRating: generatedRatingForAudioPath(row.audio_path),
            generatedKid: generatedKidForAudioPath(row.audio_path),
        });
      }
      // Story-level heard (composer v3.1): a unit is excluded
      // only when the ledger holds a telling with its own
      // verbatim text — one heard angle no longer takes the
      // whole place out of the route's window.
      //
      // Short-cut expansion (Nov 12, 2026): route heard is
      // TEXT-keyed, and a short cut's text never equals its
      // base's — so text matching alone can never unify the
      // pair, and hearing the short would leave the full
      // selectable next drive. The expansion adds each heard
      // story's other version, in both directions, over the
      // bundled pair map; every consumer below (compose,
      // partition, member support, gap fill) reads this one
      // expanded set.
      const heardKeys = expandShortCutHeard(heardKeysForStories(units, heardTexts));
      // Index-level thread support (the member-fetch lever,
      // Nov 4, 2026): the county index this build already
      // fetched (bundled tags + presence data) holds seatable
      // woven depth far beyond the departure fetch's window.
      // Support is recomputed before every compose with the
      // build's GROWING fetched set — departure fetch, then
      // the climax fetch, then the member fetch — so a row
      // in hand is never also counted as index promise.
      const fetchedIdSet = new Set(
        [...fetched.geo, ...fetched.portals].map(x => `${x.entry.place_key}|${x.entry.angle}`),
      );
      const wovenSupportNow = () =>
        wovenIndexSupportByTopic(
          index,
          route.path,
          geocoded.location,
          (pk, ang) => tagsFor(pk, ang),
          (pk, ang) => wovenEligibleFor(pk, ang),
          { fetchedIds: fetchedIdSet, heardIds: heardKeys },
        );
      const hosted = await fetchHostedFillerRows();
      // Hosted-filler fence (Dec 14, 2026): bake the real
      // classification signals and heard state BEFORE any cap —
      // slicing an arbitrary DB order first could discard every
      // clean candidate and left the composer blind to somber/
      // Protected rows. Deterministic order; composer fences.
      const fillerUnits: LibraryUnit[] = hosted
        .filter(f => !heardTexts.has(f.story_text))
        .sort((a, b) => (a.place_key < b.place_key ? -1 : a.place_key > b.place_key ? 1 : 0))
        .map(f => {
          const tags = tagsFor(f.place_key, 'filler_hosted');
          return {
            id: `${f.place_key}|filler_hosted`,
            placeKey: f.place_key,
            placeName: f.place_name,
            angle: 'filler_hosted',
            lat: geocoded.location.lat,
            lng: geocoded.location.lng,
            durationSec: estimateDurationSec(f.story_text),
            topics: tags.topics,
            tone: tags.tone,
            toneSecondary: tags.toneSecondary,
            audioPath: f.audio_path,
            storyText: f.story_text,
            protectedRegister: presenceFor(f.place_key, 'filler_hosted')?.protected ?? false,
            memorial: memorialFor(f.place_key, 'filler_hosted'),
            generatedRating: generatedRatingForAudioPath(f.audio_path),
            generatedKid: generatedKidForAudioPath(f.audio_path),
          };
        });
      // Non-location kid pool (Dec 14, 2026): fetched only for
      // Kids+Family. Heard ages drive per-kind rules in the
      // composer — games short cooldown, riddles long decay,
      // wonder 45 days, calm/reaction replay.
      let kidUnits: LibraryUnit[] = [];
      let kidReactionUnits: LibraryUnit[] = [];
      const kidRecentIds = new Set<string>();
      const kidDeadIds = new Set<string>();
      if (kidsInCar) {
        const [kidRows, heardTellings] = await Promise.all([
          fetchKidPoolRows(),
          fetchHeardTellings(deviceKey()),
        ]);
        const heardAtByText = new Map<string, number | null>();
        for (const h of heardTellings) {
          if (!h.storyText) continue;
          const prev = heardAtByText.get(h.storyText);
          if (prev === undefined || (h.toldAt !== null && (prev === null || h.toldAt > prev))) {
            heardAtByText.set(h.storyText, h.toldAt);
          }
        }
        const bakedKid = kidRows.map(row => {
          const tags = tagsFor(row.place_key, row.angle);
          return {
            id: `${row.place_key}|${row.angle}`,
            placeKey: row.place_key,
            placeName: row.place_name,
            angle: row.angle,
            lat: row.lat,
            lng: row.lng,
            // Shaped kid scripts carry performed pauses; text-only
            // 150wpm understates them. Reactions stay near text rate.
            durationSec: Math.round(estimateDurationSec(row.story_text) * (row.angle === 'kids_reaction' ? 1.1 : 1.25)),
            topics: tags.topics,
            tone: tags.tone,
            toneSecondary: tags.toneSecondary,
            audioPath: row.audio_path,
            storyText: row.story_text,
            protectedRegister: presenceFor(row.place_key, row.angle)?.protected ?? false,
            memorial: memorialFor(row.place_key, row.angle),
            generatedRating: generatedRatingForAudioPath(row.audio_path),
            generatedKid: generatedKidForAudioPath(row.audio_path),
          } satisfies LibraryUnit;
        });
        kidUnits = bakedKid.filter(u => u.angle !== 'kids_reaction');
        kidReactionUnits = bakedKid.filter(u => u.angle === 'kids_reaction');
        for (const u of kidUnits) {
          if (!u.storyText || !heardTexts.has(u.storyText)) continue;
          const toldAt = heardAtByText.get(u.storyText) ?? null;
          const ageMs = toldAt === null ? 0 : Math.max(0, nowMs - toldAt);
          if (u.angle.startsWith('kids_spot_') || u.angle.startsWith('kids_counting_')) {
            if (ageMs < 48 * 60 * 60 * 1000) kidRecentIds.add(u.id);
          } else if (u.angle === 'kids_riddle') {
            if (ageMs < 180 * 24 * 60 * 60 * 1000) kidDeadIds.add(u.id);
          } else if (u.angle === 'kids_wonder') {
            if (ageMs < 45 * 24 * 60 * 60 * 1000) kidDeadIds.add(u.id);
          }
        }
      }
      // "Previously on Miles" (addendum 2): derive the
      // destination's library place_key (a fetched unit that IS
      // the destination, by name) and load the stored prior
      // drives with their owed lists discharged against THIS
      // build's heard ledger — a subject heard since that drive
      // is never presented as still owed. The composer matches
      // at most one record (destination, then thread) and feeds
      // it to the spoken preview only.
      destPlaceKey =
        units.find(u => normalizePlaceName(u.placeName) === normalizePlaceName(geocoded.name))?.placeKey ??
        null;
      const driveRecords = loadDriveRecords(driveRecordStore).map(r => ({
        ...r,
        owedSubjects: stillOwedSubjects(r, heardLabels),
      }));
      // The read phase of compose is complete (capture's
      // fetch sub-stage mark — Nov 6, 2026, lane B).
      const fetchDoneMs = Date.now();
      if (superseded()) {
        discardRunner();
        return;
      }
      // ------------------------------------------------ seam menu (thread menu Nov 5, 2026; tone section Nov 7, 2026)
      // The re-anchor amendment: with the route chosen (and
      // the fork settled above, when there was one) and the
      // cast fetched, pause at the SAME staging seam the
      // route picker uses and offer the threads this drive can
      // actually carry — the composer's own candidate set,
      // resolved from the SAME partition the composer will
      // tile (partitionRoutePools is shared verbatim), the
      // same woven support, the same index support, the same
      // drive records (the cooldown's evidence). The thread
      // section shows ONLY when at least two candidates
      // qualify: exactly one → that thread, no pause (the
      // composer resolves it itself); zero → no thread. A pick
      // settles threadChoice, which EVERY compose below
      // composes on — climax and member re-composes included —
      // and a menu pick is a user pick: cooldown-exempt, the
      // episode's thread in full. Back abandons the build
      // quietly with the form untouched, exactly like the
      // route picker's Back. The dwell is excluded from
      // compose-stage timing (the route-choice convention).
      //
      // Tone suggestion (Nov 7, 2026 — Erik's ruling): the
      // SAME card carries a tone section whenever the cast can
      // lean — the primary-tone distribution over the same geo
      // pool, a tone qualifying at ≥3 cast members, the
      // plurality qualifier pre-selected. A tone the listener
      // asked for in their own prose pre-selects instead, and
      // rides as a row even when it doesn't qualify (an
      // explicit ask outranks the ≥3 bar) — which is also why
      // the card can appear for the tone section alone: the
      // ask must be VISIBLE to be kept or changed, never a
      // silent default. The settled tone is written back onto
      // input before the first compose, so composition consumes
      // it exactly as it consumed an intake pick — soft,
      // selection-only — and "No lean" is the old no-tone
      // behavior, byte-for-byte.
      let threadChoice: ThreadChoice | undefined;
      const menuPools = partitionRoutePools(units, route.path, geocoded.location, {
        heardKeys,
        corridorTellingCounts,
        audience: input.audience,
        riderOccupants: rider?.occupants,
      });
      const threadResolution = resolveThreadCandidates({
        geoPool: menuPools.geoAll,
        wovenSupport: menuPools.portalAll.filter(u => u.wovenEligible === true),
        path: route.path,
        destination: geocoded.location,
        destinationPlaceKey: destPlaceKey,
        indexSupport: wovenSupportNow(),
        driveRecords,
        // On This Day (Dec 5, 2026): the menu's candidates
        // carry the same date term the composer applies.
        today: monthDayOf(Date.now()),
      });
      void emitEvent(
        sessionId,
        'route_thread_offered',
        {
          offered: threadResolution.candidates.map(c => ({
            kind: c.kind,
            key: c.key,
            label: c.label,
            count: c.count,
            cooled: c.cooled,
          })),
          shown: threadResolution.candidates.length >= 2,
        },
        { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
      );
      // Tone resolution over the SAME geo pool (the primary-
      // tone distribution): qualifying tones in menu order,
      // the plurality suggestion, and the prose ask's standing.
      // The menu rows are the qualifiers, plus the prose tone
      // as an added row when the ask doesn't qualify in-cast.
      const toneResolution = resolveToneSuggestion({
        geoPool: menuPools.geoAll,
        proseTone: parsed.tone,
      });
      const toneRows: ToneAlternative[] = [...toneResolution.alternatives];
      if (
        toneResolution.proseTone !== null &&
        !toneResolution.proseQualifies &&
        !toneRows.some(r => r.tone === toneResolution.proseTone)
      ) {
        toneRows.push({ tone: toneResolution.proseTone, castCount: toneResolution.proseCastCount });
      }
      // The pre-selection: the prose ask when there is one (it
      // is always a row by construction), else the cast's
      // suggestion, else — no rows at all — no tone section.
      const toneDefaultSelected =
        toneResolution.proseTone !== null
          ? toneRows.findIndex(r => r.tone === toneResolution.proseTone)
          : toneResolution.suggested !== null
            ? toneRows.findIndex(r => r.tone === toneResolution.suggested)
            : -1;
      const tonePreSource: 'detected' | 'prose' | 'none' =
        toneResolution.proseTone !== null
          ? 'prose'
          : toneResolution.suggested !== null
            ? 'detected'
            : 'none';
      const threadSectionShown = threadResolution.candidates.length >= 2;
      const toneSectionShown = toneRows.length > 0;
      void emitEvent(
        sessionId,
        'route_tone_offered',
        {
          offered: toneResolution.alternatives,
          prose: toneResolution.proseTone
            ? {
                tone: toneResolution.proseTone,
                castCount: toneResolution.proseCastCount,
                qualifies: toneResolution.proseQualifies,
              }
            : null,
          shown: toneSectionShown,
          cardShown: threadSectionShown || toneSectionShown,
        },
        { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
      );
      // The tone record every path files on the plan: no card
      // → 'none', no lean (the silent path, exactly as today).
      let toneMenu: ToneMenuRecord = {
        offered: toneResolution.alternatives,
        menuShown: false,
        source: 'none',
        pickedTone: null,
      };
      if (threadSectionShown || toneSectionShown) {
        const defaultIndex = Math.max(0, threadResolution.defaultIndex);
        setRouteStatus(
          threadSectionShown ? 'Choose the thread of this drive' : 'Choose the tone of this drive',
        );
        const menuShownAtMs = Date.now();
        const pick = await new Promise<SeamPickChoice | null>(resolve => {
          seamPickResolveRef.current = resolve;
          setSeamPicker({
            candidates: threadSectionShown ? threadResolution.candidates : [],
            selected: defaultIndex,
            defaultIndex,
            toneRows,
            toneSelected: toneDefaultSelected,
            toneDefaultSelected,
            tonePreSource,
          });
        });
        threadDwellMs += Date.now() - menuShownAtMs;
        setSeamPicker(null);
        if (!pick) {
          // Back from the menu: the build is abandoned
          // quietly, form state preserved — the mirror of the
          // route picker's Back. A supersession resolves the
          // menu null through the same path: it files its own
          // event above and must not touch the build UI its
          // successor owns (the setRouteBuilding below is the
          // genuine Back's alone).
          if (superseded()) {
            discardRunner();
            return;
          }
          discardRunner();
          setRouteStatus('');
          setRouteBuilding(false);
          return;
        }
        if (superseded()) {
          discardRunner();
          return;
        }
        if (pick.thread) {
          threadChoice = { candidate: pick.thread.candidate, menu: pick.thread.menu };
          // Inference (Nov 13, 2026): a deliberate menu pick of a
          // topic thread is a taste signal for the on-device
          // profile. A detected default the listener simply kept
          // is NOT counted — only a real pick teaches.
          if (pick.thread.menu.source === 'menu-pick' && pick.thread.candidate?.topic) {
            const inf = inferenceScaleFor(rider);
            observeThreadPick(
              pick.thread.candidate.topic,
              undefined,
              Date.now(),
              inf.scale,
              inf.provenanceSuffix,
            );
          }
          void emitEvent(
            sessionId,
            'route_thread_picked',
            {
              key: pick.thread.menu.pickedKey,
              source: pick.thread.menu.source,
            },
            { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
          );
        }
        toneMenu = pick.toneMenu;
        // The settled tone lands on the input BEFORE the
        // first compose — every compose below (climax and
        // member re-composes included) and the episode
        // capture read it from here.
        input = { ...input, tone: pick.tone };
        void emitEvent(
          sessionId,
          'route_tone_picked',
          {
            tone: pick.tone,
            source: pick.toneMenu.source,
          },
          { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
        );
      }
      const composeOpts = {
        nowMs,
        heardKeys,
        fillerUnits,
        budgetSecOverride: budget,
        driveSec: route.durationSec,
        driveRecords,
        destinationPlaceKey: destPlaceKey,
        corridorTellingCounts,
        wovenIndexSupport: wovenSupportNow(),
        // Profile rank signal (v16.2 Slice 3): this build's
        // declared + inferred story-topic affinities, resolved
        // once here (aged, pause-honoring) and shared by every
        // compose and the coverage guarantee below. Empty when
        // the profile is empty or paused — composition is then
        // exactly the pre-slice composition.
        profileTopics: mergePresetTopics(matchInputs().topics, rider),
        riderFamiliarity: rider?.familiarity,
        riderLength: rider?.lengthAppetite,
        riderAck: riderAckLine(rider),
        riderOccupants: rider?.occupants,
        kidUnits,
        kidReactionUnits,
        kidRecentIds,
        kidDeadIds,
        ...(threadChoice ? { threadChoice } : {}),
        toneMenu,
        // Situating open (Dec 30, 2026, stage A): the picked
        // road's own summary ("I-5 S") for the preview's
        // whittle. A label only; absent description drops
        // the corridor clause.
        corridorName: routeChoice.offered[routeChoice.pickedIndex]?.description ?? null,
      };
      // The day-of-year bank (Dec 6, 2026): today's bank
      // tellings (the day's biggest one or two dated
      // events, from the generated DAY_BANK) are fetched
      // by identity — at most two bounded row reads,
      // wherever in the county they stand — and join
      // every compose below stamped dayBank. The composer
      // partitions them out of the place pools: their
      // only seat is the bank's silence-filler seat, and
      // a bank telling already standing in the window
      // cast is dropped there in favour of its place
      // seat. A day with no bank (or a failed read)
      // composes exactly as before — the bank degrades
      // silently, like every date layer.
      const bankUnits: LibraryUnit[] = [];
      {
        const md = monthDayOf(nowMs);
        for (const entry of dayBankFor(md.month, md.day)) {
          const cut = entry.id.indexOf('|');
          if (cut < 0) continue;
          if (isKidAngle(entry.id.slice(cut + 1))) continue; // kid rows never bank-seat
          const row = await fetchLibraryRow(entry.id.slice(0, cut), entry.id.slice(cut + 1));
          if (
            !row ||
            (row.story_text != null && heardTexts.has(row.story_text)) ||
            heardKeys.has(`${row.place_key}|${row.angle}`)
          )
            continue;
          const tags = tagsFor(row.place_key, row.angle);
          bankUnits.push({
            id: `${row.place_key}|${row.angle}`,
            placeKey: row.place_key,
            placeName: row.place_name,
            angle: row.angle,
            lat: row.lat,
            lng: row.lng,
            durationSec: bakeDurationSec(row),
            topics: tags.topics,
            tone: tags.tone,
            toneSecondary: tags.toneSecondary,
            audioPath: row.audio_path,
            storyText: row.story_text,
            protectedRegister: presenceFor(row.place_key, row.angle)?.protected ?? false,
            memorial: memorialFor(row.place_key, row.angle),
            anniversary: datesFor(row.place_key, row.angle),
            dayBank: entry.date,
            generatedRating: generatedRatingForAudioPath(row.audio_path),
            generatedKid: generatedKidForAudioPath(row.audio_path),
          });
        }
      }
      const composeUnits = bankUnits.length > 0 ? [...units, ...bankUnits] : units;
      let plan = composeRoutePlan(composeUnits, route.path, geocoded.location, geocoded.name, input, composeOpts);
      // The off-route portal climax (consolidation §4): when the
      // composed plan left the slot open on a topic, ONE
      // additional bounded fetch may answer it — landmark-class
      // units carrying that topic from anywhere in the county
      // (off this route's corridor, away from the destination),
      // drawn from the library index this build already fetched.
      // Survivors join a SINGLE re-compose as climax-only
      // candidates: they can take the climax slot and nothing
      // else — they never tile, hop, or open chapters. No
      // survivors (or a bar still unmet) ships the first plan
      // exactly as composed; there is never a second fetch.
      let climaxOnlyUnits: LibraryUnit[] = [];
      if (plan.portalClimaxSeeking) {
        const topic = plan.portalClimaxSeeking;
        const extraRows = index
          .filter(
            e =>
              e.angle.startsWith('landmark') &&
              // Kid rows are ground material only — never the
              // off-route portal climax.
              !isKidAngle(e.angle) &&
              // Short cuts are version material, never a
              // climax candidate in their own right.
              !isShortCutAngle(e.angle) &&
              !fetchedIdSet.has(`${e.place_key}|${e.angle}`) &&
              tagsFor(e.place_key, e.angle).topics.includes(topic) &&
              distanceToPathM({ lat: e.lat, lng: e.lng }, route.path) > 1500 &&
              haversineM({ lat: e.lat, lng: e.lng }, geocoded.location) > 1500,
          )
          .slice(0, 12);
        for (const e of extraRows) {
          const row = await fetchLibraryRow(e.place_key, e.angle);
          // Story-level heard (v3.1): only this exact telling is out.
          // The expanded-id check rides beside it (short cuts,
          // Nov 12, 2026): a twin row whose BASE was heard
          // passes the text check — its text differs — and
          // must still never seat.
          if (
            !row ||
            (row.story_text != null && heardTexts.has(row.story_text)) ||
            heardKeys.has(`${row.place_key}|${row.angle}`)
          )
            continue;
          const tags = tagsFor(row.place_key, row.angle);
          climaxOnlyUnits.push({
            id: `${row.place_key}|${row.angle}`,
            placeKey: row.place_key,
            placeName: row.place_name,
            angle: row.angle,
            lat: row.lat,
            lng: row.lng,
            durationSec: bakeDurationSec(row),
            topics: tags.topics,
            tone: tags.tone,
            toneSecondary: tags.toneSecondary,
            audioPath: row.audio_path,
            storyText: row.story_text,
            // Audience coloring (Nov 5, 2026): the portal-
            // climax pool is one of the lanes the composer's
            // partition never sees — its Family exclusion
            // consults these fields on the unit directly.
            protectedRegister: presenceFor(row.place_key, row.angle)?.protected ?? false,
            memorial: memorialFor(row.place_key, row.angle),
            anniversary: datesFor(row.place_key, row.angle),
            generatedRating: generatedRatingForAudioPath(row.audio_path),
            generatedKid: generatedKidForAudioPath(row.audio_path),
          });
        }
        if (climaxOnlyUnits.length > 0) {
          for (const u of climaxOnlyUnits) fetchedIdSet.add(u.id);
          plan = composeRoutePlan(composeUnits, route.path, geocoded.location, geocoded.name, input, {
            ...composeOpts,
            wovenIndexSupport: wovenSupportNow(),
            climaxOnlyUnits,
          });
        }
      }
      // The member fetch (the member-fetch lever, Nov 4,
      // 2026): when the composed plan's thread cannot seat
      // its members from the departure fetch's candidates,
      // ONE additional bounded fetch answers it — landmark-
      // class, woven-eligible units carrying the thread's
      // topic from anywhere in the county, drawn from the
      // same library index (selectMemberFetchEntries), read
      // in the heard-aware chunk size toward the seat need's
      // survivor target and never past its read cap. The
      // need is the plan's own (wovenMemberNeed): the
      // standing 4 seats, or 8 when the composed plan's geo
      // coverage already sits below the thread-carried
      // floor — the fetch provisions for the cap the
      // post-guarantee assessment may raise (memberFetch-
      // Sizing scales both numbers off the seat count).
      // Survivors join a SINGLE re-compose as member units:
      // they can seat as thread members and nothing else —
      // they never tile, hop, or contest the climax (the
      // climax units above ride along so a settled portal
      // climax survives the re-compose). No survivors ships
      // the plan exactly as composed; there is never a
      // second member fetch.
      let memberUnits: LibraryUnit[] = [];
      let memberFetchRecord: { topic: string; reads: number; candidates: number } | null = null;
      if (plan.wovenMembersSeeking) {
        const topic = plan.wovenMembersSeeking;
        const sizing = memberFetchSizing(plan.wovenMemberNeed ?? WOVEN_MEMBER_CAP);
        const entries = selectMemberFetchEntries(index, {
          topic,
          fetchedIds: fetchedIdSet,
          path: route.path,
          destination: geocoded.location,
          tagsOf: (pk, ang) => tagsFor(pk, ang),
          eligibleOf: (pk, ang) => wovenEligibleFor(pk, ang),
          cap: sizing.readCap,
        });
        let reads = 0;
        for (let i = 0; i < entries.length && memberUnits.length < sizing.target; i += 12) {
          const chunk = entries.slice(i, i + 12);
          const rows = await Promise.all(chunk.map(e => fetchLibraryRow(e.place_key, e.angle)));
          reads += chunk.length;
          for (let j = 0; j < chunk.length; j++) {
            const row = rows[j];
            // Story-level heard (v3.1): only this exact telling is out.
            // The expanded-id check rides beside it (short
            // cuts, Nov 12, 2026): a twin of a heard base —
            // or the base of a heard twin — must never seat
            // as a member either.
            if (
              !row ||
              (row.story_text != null && heardTexts.has(row.story_text)) ||
              heardKeys.has(`${row.place_key}|${row.angle}`)
            )
              continue;
            const tags = tagsFor(row.place_key, row.angle);
            memberUnits.push({
              id: `${row.place_key}|${row.angle}`,
              placeKey: row.place_key,
              placeName: row.place_name,
              angle: row.angle,
              lat: row.lat,
              lng: row.lng,
              durationSec: bakeDurationSec(row),
              topics: tags.topics,
              tone: tags.tone,
              toneSecondary: tags.toneSecondary,
              audioPath: row.audio_path,
              storyText: row.story_text,
              wovenEligible: wovenEligibleFor(row.place_key, row.angle),
              // Audience coloring (Nov 5, 2026): member
              // candidacy consults the Protected register and
              // the rating stamp (wovenMemberCandidates).
              protectedRegister: presenceFor(row.place_key, row.angle)?.protected ?? false,
              memorial: memorialFor(row.place_key, row.angle),
              anniversary: datesFor(row.place_key, row.angle),
              generatedRating: generatedRatingForAudioPath(row.audio_path),
            generatedKid: generatedKidForAudioPath(row.audio_path),
            });
          }
        }
        memberFetchRecord = { topic, reads, candidates: memberUnits.length };
        if (memberUnits.length > 0) {
          for (const u of memberUnits) fetchedIdSet.add(u.id);
          plan = composeRoutePlan(composeUnits, route.path, geocoded.location, geocoded.name, input, {
            ...composeOpts,
            wovenIndexSupport: wovenSupportNow(),
            climaxOnlyUnits,
            memberUnits,
          });
        }
      }
      // Coverage Guarantee (Nov 3, 2026 — route differentiator 1):
      // walk the composed plan for dead stretches over 180 s and
      // fill them at plan time. Untiled units from THIS build's
      // fetched set tile first (library first, always); a stretch
      // still bare after the shelf pass gets one plan-time
      // generated story — fetch-ahead discovery over the build's
      // Google keys, the freeform live-generation path, the style
      // gate, the runner's own TTS path — capped at 2 per build,
      // promoted into story_library on success, and every step
      // timeout-guarded: any failure ships the composed plan as
      // it was. One route_gap_fill telemetry event per gap.
      //
      // Settle-path split (Nov 6, 2026 — lane B): only the
      // SHELF half runs here. It is local and synchronous —
      // the library-first tiling the guarantee promises this
      // episode. The generation half (the live chain above)
      // was the settle path's unbounded sink on a weak
      // connection, so it runs behind the opening instead —
      // see the deferred extras chain after the handover,
      // which reuses gapCtx/gapDeps with phase 'generation':
      // its stories promote into the shelf for future drives
      // and file their events marked deferred.
      const gapCtx = {
        fetchedUnits: units,
        heardKeys,
        input,
        driveSec: route.durationSec,
        profileTopics: composeOpts.profileTopics,
        kidsInCar,
      };
      const gapDeps: GapFillDeps = {
        discoverSubjects: points => discoverGapSubjects(points, googleKeys),
        generateStory: prompt => narration.generateStory(prompt),
        synthesize: text => narration.synthesize(text),
        writeText: ({ unit, text }) => {
          void writeGeneratedStoryText({
            placeKey: unit.placeKey,
            placeName: unit.placeName,
            angle: unit.angle,
            lat: unit.lat,
            lng: unit.lng,
            storyText: text,
            source: 'route-gap',
          }).catch(() => undefined);
        },
        ingest: ({ unit, audio }) =>
          ingestRouteGapStory({
            placeKey: unit.placeKey,
            placeName: unit.placeName,
            angle: unit.angle,
            lat: unit.lat,
            lng: unit.lng,
            storyText: unit.storyText ?? '',
            audio,
            // Audience coloring (Nov 5, 2026): the
            // generating rating (stamped on the unit by
            // the fill pass) becomes the promotion-key
            // marker — the row's durable rating record.
            // Binary by design: an Unfiltered-stamped unit
            // (never written — the fill pass stamps
            // 'standard' itself) would still read
            // 'standard' here (humor layer, Nov 6, 2026).
            rating: unit.generatedKid ? 'kid' : unit.generatedRating === 'family' ? 'family' : 'standard',
          }),
        onEvent: event => {
          void emitEvent(
            sessionId,
            'route_gap_fill',
            { ...event },
            { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
          );
        },
        onGenerateStart: () => setRouteStatus('Filling a quiet stretch…'),
      };
      const fillStartMs = Date.now();
      plan = await fillRouteGaps(plan, gapCtx, { ...gapDeps, phase: 'shelf' });
      const fillEndMs = Date.now();
      if (superseded()) {
        discardRunner();
        return;
      }
      plan.driveSec = route.durationSec;
      plan.budgetSec = budget;
      // Woven seated members (Nov 4, 2026): AFTER the Coverage
      // Guarantee has claimed its ground — off-route,
      // woven-eligible stories on the plan's through-line
      // thread seat into the silence that remains, up to 4,
      // as windowless members with honest ranging bridges.
      // The climax is already settled (a member is never the
      // climax), heard exclusion is the build's own story-
      // level set, and the pass is a no-op when the plan has
      // no thread or no eligible candidate fits a real gap.
      plan = seatWovenMembers(plan, [...units, ...memberUnits], { heardKeys, kidsInCar });
      // Thread-carried episodes (Nov 4, 2026): the
      // assessment runs on the guaranteed plan — geo-
      // anchored coverage (stories + guarantee fills,
      // members excluded) under half the drive, with a
      // thread to carry it, engages the mode. The record
      // rides the plan into route_plan_started; when
      // active, the seating pass runs once more in its
      // anchoring mode — members may open and anchor the
      // episode under the raised cap (8 total), the
      // strongest takes the climax position when the road
      // crowned none, and the preview is reframed around
      // the quiet road and the thread. Inactive (every
      // geo-healthy plan): nothing below changes the plan.
      const threadCarried = assessThreadCarried(plan);
      plan = { ...plan, threadCarried };
      if (threadCarried.active) {
        plan = seatWovenMembers(plan, [...units, ...memberUnits], {
          heardKeys,
          maxMembers: threadCarried.memberCap,
          threadCarried: true,
          kidsInCar,
        });
      }
      // Color Puck (audience coloring, Nov 5, 2026): the plan
      // shape is final — author the color pieces into it.
      // Standard builds gain Color Puck beats on the reaction
      // slots, as asides after uncovered stories, and as one
      // closeout line; Family builds pass through untouched
      // (the color prompt never runs there — Miles hosts
      // alone). The pieces are plan tissue whose texts exist
      // at plan-fix like every live piece's; their synthesis
      // rides the render-ahead queue and the runner's feed
      // gate kills any piece whose story drops. A generation
      // failure anywhere in the pass degrades to the composed
      // plan — color is garnish, never a build failure.
      // Settle-path split (Nov 6, 2026 — lane B): only the
      // humor bank's draws stage here. The bank stage is
      // local — no live call exists in it — so an Unfiltered
      // episode keeps its bank color in the opening, while
      // the GENERATED Color Puck stage (the pass's only live
      // work, and the Nov 6 build's multi-minute sink: the
      // cap binds pieces landed, not attempts, so a sick
      // network billed ~15 s per slot walked) runs behind
      // the opening in the deferred extras chain below and
      // adopts into the runner. composedPlan is the pre-color
      // plan the deferred stage allocates against — the same
      // plan the single pass would have read.
      const composedPlan = plan;
      const bankStaging = rider?.occupants === 'kids'
        ? { plan, takenSlotKeys: new Set<string>(), pieceCount: 0 }
        : await stageHumorBankDraws(plan, {
        generateColor: prompt => narration.generateStory(prompt),
        // Humor layer (Nov 6, 2026): the Unfiltered bank
        // draw's cooldown — line ids drawn within the last
        // 20 drives, off the same drive records the thread
        // cooldown reads.
        humorCooldownIds: humorCooldownLineIds(driveRecords),
      });
      plan = bankStaging.plan;
      if (superseded()) {
        discardRunner();
        return;
      }
      // Duo staging (v16.2 Slice 9): the plan shape is final
      // (post-guarantee, post-seating, post-bank) — the duo
      // pass seats Earl around the woven members, adds his
      // bridge beats and the standing two-host intro, and
      // stamps the per-episode duo state on the plan, so the
      // wrap-up context below, the runner's handover, and the
      // episode capture all see the duo plan. The pass is
      // async (per-member line generation through the duo
      // lane) and fully self-guarding: generation failure
      // degrades a member to a bank verdict or to solo, and
      // when nothing is eligible the plan returns UNCHANGED —
      // solo mode reproduces today's episode exactly. Family
      // builds never enter (the gate is the audience).
      if (duoGateOpen(ROUTE_MODE_ENABLED, routeAudience) && rider?.occupants !== 'kids') {
        plan = await applyDuoToPlan(plan, {
          enabled: true,
          // Earl rework R2: the intro-variant rotation rides
          // the drive-record count — consecutive episodes
          // never open with the same Earl intro line.
          introSeed: driveRecords.length,
          units: [...units, ...memberUnits],
          heardKeys,
          generateLines: prompt => generateDuoLinesText(prompt),
          silenceFor: unit => duoSilenceFor(unit.audioPath),
          onEvent: (type, payload) => {
            const pos = positionRef.current;
            void emitEvent(sessionId, type, payload, {
              lat: pos?.lat ?? null,
              lng: pos?.lng ?? null,
              movementMode: tourMode,
            });
          },
        });
        if (superseded()) {
          discardRunner();
          return;
        }
      }
      const plannedIds = new Set(plan.items.map(it => it.id));
      plan.shelfTease =
        units.find(
          u =>
            !plannedIds.has(u.id) &&
            !heardKeys.has(u.id) &&
            // The tease names a STORY: a short-cut row is its
            // base's other length, never a distinct owed
            // story — and a base whose TWIN just served is
            // not owed either (the listener heard the story,
            // at the other length) (Nov 12, 2026).
            !isShortCutAngle(u.angle) &&
            !(
              shortCutTwinIdFor(u.placeKey, u.angle) !== null &&
              plannedIds.has(shortCutTwinIdFor(u.placeKey, u.angle) as string)
            ) &&
            // The owed story the wrap-up teases must be
            // seatable under the build's rating: never tease
            // a story the Family build itself could not tell
            // (the hard class can never be owed).
            !(input.audience === 'family' && familyHardExcluded(u)) &&
            !(!kidsInCar && u.generatedKid),
        ) ?? null;
      // The fetch's read accounting rides the plan into the
      // runner's route_plan_started telemetry (v3.1, commit B) —
      // the member fetch's own record rides beside it when
      // the lever fired, never folded into the window's counts.
      plan.fetchStats = memberFetchRecord
        ? { ...fetched.stats, memberFetch: memberFetchRecord }
        : fetched.stats;
      // The route-choice record rides the same way (Nov 5,
      // 2026): the runner files it in route_plan_started's
      // decisions and the capture's plan payload reads it.
      plan.routeChoice = routeChoice;
      // The wrap-up (addendum 3): ONE closing narration for the
      // episode, written for the planned drive played to finish
      // (destination arrival beat + thread payoff as arc
      // language + sign-off; the context carries plan facts
      // only, never a played set, so it can assert no recap).
      // Its TEXT is authored NOW, at preparation — deterministic
      // from plan facts, like every live piece's text. Its
      // SYNTHESIS is a render-ahead queue item in the runner
      // (last in plan order, through the finished-audio seam):
      // the runner holds it as the plan's closing piece and
      // plays it only on arrival with the plan run out; an
      // early end or overrun never uses it. Failure here never
      // fails the build: a text-authoring failure proceeds
      // without it, and a synthesis failure degrades the same
      // way at close — arrival falls back to today's closeout
      // either way. route_wrap_up 'generated'/'failed' for the
      // SYNTHESIS now fire from the runner when the render
      // completes; the 'failed' below is text-authoring only.
      // The recording phase begins at this exact milestone:
      // the plan is about to be fixed and the runner's render
      // queue IS the recording — the opening completes behind
      // the manifest card, under the same stage label, and the
      // remaining pieces record ahead of the listener.
      const recordingStartMs = Date.now();
      setRouteBuildStage(s => advanceRouteBuildStage(s, 'recording'));
      setRouteStatus(ROUTE_BUILD_STAGE_LABELS.recording);
      try {
        const wrapReq = narrationRequest('wrapup', buildWrapUpContext(plan, { kidsInCar }));
        const wrapText = wrapUpTextFor(wrapReq.context);
        plan.wrapUp = { text: wrapText, audioUrl: null };
      } catch {
        plan.wrapUp = null;
        void emitEvent(
          sessionId,
          'route_wrap_up',
          { wrap_up: 'failed' },
          { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
        );
      }
      // Background render (Dec 10, 2026): the plan is fixed —
      // post it to the route-render function so the tissue
      // renders server-side, durably, whether or not this page
      // survives. The manifest is built here (not at handover)
      // so the episode row carries the same card the driver
      // will see on the push tap. Any failure — function not
      // deployed, tables missing, network — returns null and
      // the build proceeds exactly as the on-device build
      // always has. Generated Color authors in the second
      // phase below and joins the episode when it lands; the
      // server's color deadline finalizes readiness without it
      // if this page dies first (garnish never blocks).
      const manifestHeardKeys = new Set(
        units.filter(u => heardLabels.has(u.placeName)).map(u => u.placeKey),
      );
      const manifestOrigin = originAreaName(
        units,
        origin,
        plan.items.find(it => it.kind === 'story' && it.unit)?.unit?.placeName ?? 'Here',
      );
      // ◆3: the manifest that rides the server episode row is
      // preset-blind — no rider label, no why-lines. The local
      // card below is built separately with the rider facts.
      const episodeManifest = plan.items.some(it => it.kind === 'story')
        ? buildManifest(plan, manifestHeardKeys, { originName: manifestOrigin })
        : null;
      const localManifest = plan.items.some(it => it.kind === 'story')
        ? buildManifest(plan, manifestHeardKeys, {
            originName: manifestOrigin,
            rider: rider
              ? {
                  label: rider.label,
                  interests: rider.interests,
                  familiarity: rider.familiarity,
                  occupants: rider.occupants,
                }
              : null,
          })
        : null;
      const serverEpisode = await createRouteEpisode({
        deviceKey: deviceKey(),
        plan,
        manifest: episodeManifest as unknown as Record<string, unknown> | null,
        meta: {
          audience: input.audience,
          tone: input.tone,
          topics: input.topics,
          destinationText: input.destinationText,
          declaredMode: tourMode,
        },
        colorPending: plan.audience !== 'family' && rider?.occupants !== 'kids',
      });
      // Episode-path telemetry (Dec 13, 2026): create outcome
      // either way — a silent null here is the on-device
      // fallback, and the record must say so.
      void emitEvent(
        sessionId,
        'route_episode_create',
        serverEpisode
          ? {
              outcome: 'created',
              episode_id: serverEpisode.id,
              pieces: serverEpisode.pieces.length,
              topic: serverEpisode.destinationName,
            }
          : { outcome: 'failed', topic: plan.destinationName },
        { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
      );
      let serverColorPromise: Promise<{ pieces: PlanItem[] }> | null = null;
      if (serverEpisode) {
        noteEpisode(serverEpisode);
        ensureEpisodePoller(serverEpisode.id);
        void syncRoutePush(deviceKey()).then(outcome => {
          if (!outcome) return;
          void emitEvent(
            sessionId,
            'route_episode_subscribe',
            {
              source: 'sync',
              outcome: outcome.ok ? 'subscribed' : 'failed',
              reason: outcome.stage,
              episode_id: serverEpisode.id,
            },
            { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
          );
        });
        if (plan.audience !== 'family' && rider?.occupants !== 'kids') {
          serverColorPromise = (async () => {
            try {
              const generated = await generateColorPiecesOnly(composedPlan, {
                generateColor: prompt => narration.generateStory(prompt),
                humorCooldownIds: humorCooldownLineIds(driveRecords),
                skipSlotKeys: bankStaging.takenSlotKeys,
              });
              const merged = mergeColorPiecesIntoPlan(plan, generated.pieces);
              const updated = await addEpisodeColorPieces(serverEpisode.id, merged, generated.pieces);
              if (updated) noteEpisode(updated);
              return { pieces: generated.pieces };
            } catch {
              // Color is garnish: settle the episode's color
              // phase empty so readiness never waits on it.
              const updated = await addEpisodeColorPieces(serverEpisode.id, plan, []);
              if (updated) noteEpisode(updated);
              return { pieces: [] };
            }
          })();
        }
      }
      if (superseded()) {
        discardRunner();
        return;
      }
      // THE HANDOVER GATE (Nov 6, 2026 — lane A): the build
      // may become a tour ONLY while its claim is still the
      // device's newest intent. A superseded build discards
      // its plan here — it never stages, never feeds, never
      // sounds over the session that replaced it (the Nov 6
      // overlap: a 5-minute build landing on top of the
      // freeform tour its driver had started meanwhile).
      if (superseded()) {
        discardRunner();
        return;
      }
      // The point of no return: a freeform tour still running
      // yields to the episode now (it was never ended at build
      // start — a backed-out build costs the driver nothing),
      // and the build's claim upgrades to the tour's claim.
      engineRef.current?.endTour();
      claim = sessionAuthority.claim('route-tour', sessionId);
      routeClaimRef.current = claim;
      routeBuildClaimRef.current = null;
      // Hand the plan to the runner primed at the tap (above):
      // same runner, same element, latch already earned inside
      // the gesture window — item 1 now begins as a normal play,
      // not as a prime attempted minutes too late.
      latchRideMode(tourMode);
      setAskOpen(false);
      handedOver = true;
      setRouteRunner(runner);
      setRouteActive(true);
      setRouteFormOpen(false);
      setRouteStatus('');
      // Manifest (differentiator 3): the composed episode gets
      // its card before it gets its first sound. The manifest
      // is built from the FINAL plan (post-gap-fill) and the
      // heard ledger this build already read: place-key set for
      // the new-to-you count, nearest fetched unit for the
      // origin area's name. The runner renders the plan and
      // HOLDS it behind the card — no story window is consumed
      // while the listener reads — and the card's Start
      // listening tap begins (and re-primes) playback. An empty
      // plan has no episode to present: it takes the standing
      // overrun path immediately, exactly as before.
      const storyCount = plan.items.filter(it => it.kind === 'story').length;
      if (storyCount === 0) {
        setRouteManifest(null);
        await runner.start(plan);
      } else {
        setRouteManifest(localManifest);
        await runner.stage(plan);
      }
      // Episode capture (Nov 4, 2026; schema 2 under the
      // render-ahead pipeline): the OPENING has settled —
      // stage()/start() resolved when the runner's Start gate
      // flipped ready (behind the manifest card, or already
      // running for an empty plan) — and every live text
      // exists, since texts are authored at compose time and
      // only synthesis is pipelined. The stage timings read
      // accordingly: recording = plan-fix → opening settled,
      // total = tap → opening settled. File the plan row NOW,
      // tour or no tour: stationary builds are episodes too,
      // and the analysis needs their words. The render
      // verdicts for pieces still in flight ride the outcome
      // row. Fire-and-forget by construction.
      const settledAtMs = Date.now();
      const planCapture = runner.episodePlanCapture({
        declaredMode: tourMode,
        destinationText: input.destinationText,
        tone: input.tone,
        topics: input.topics,
        // Audience coloring (Nov 5, 2026): the build's rating
        // rides the plan row (additive; schema stays 2) —
        // alongside color_pieces, the count of Color Puck
        // beats the plan carries. The outcome row's dropped[]
        // says which pieces died with their stories.
        audience: input.audience,
        // Settle-path split (Nov 6, 2026 — lane B): the live
        // extras ran behind the opening for this build.
        extrasDeferred: true,
        stageTimingsMs: {
          geocode: geocodeEndMs - geocodeStartMs,
          routes: routeEndMs - geocodeEndMs,
          maps: routeEndMs - buildT0,
          // The fork picker's human dwell (fork builds only)
          // is excluded — it is neither maps nor compose work.
          // The thread menu's dwell (menu builds only) is
          // excluded the same way.
          compose: recordingStartMs - routeEndMs - pickerDwellMs - threadDwellMs,
          // Compose sub-stages (lane B): the read phase and
          // the shelf pass, split out so a slow settle is
          // attributable from the capture alone. (The live
          // extras that used to hide inside compose file
          // their own timings as route_extras telemetry.)
          fetch: fetchDoneMs - routeEndMs - pickerDwellMs,
          fill: fillEndMs - fillStartMs,
          recording: settledAtMs - recordingStartMs,
          total: settledAtMs - buildT0,
        },
        settledAtMs,
      });
      if (planCapture) {
        void deliverEpisodeCapture({
          insert: captureRouteEpisode,
          row: {
            tourId: sessionId,
            kind: 'plan',
            buildId: BUILD_ID,
            payload: planCapture as unknown as Record<string, unknown>,
          },
          onFailure: () => fileCaptureFailure('plan'),
        });
      }
      // Deferred extras (Nov 6, 2026 — lane B): the build's
      // remaining live work runs BEHIND the opening, fire-and-
      // forget. Gap-story generation promotes its stories into
      // the shelf for future drives (this episode already has
      // its shape — the shelf half of the guarantee ran in the
      // settle path); the generated Color Puck stage's pieces
      // adopt into the runner for stories the feed hasn't
      // passed, and die unborn for the rest. The chain is
      // claim-guarded at every step — a superseded or ended
      // session spends nothing further — and failure-proof: an
      // extras failure is a telemetry line, never a tour
      // failure. Its timings file as route_extras when it
      // settles, which is what makes the NEXT slow build
      // attributable end to end.
      void (async () => {
        const extrasT0 = Date.now();
        let gapGenerationMs: number | null = null;
        let colorMs: number | null = null;
        let generatedPieces = 0;
        let adoptedPieces = 0;
        let droppedPieces = 0;
        let outcome = 'completed';
        try {
          if (!sessionAuthority.isCurrent(claim)) {
            outcome = 'superseded';
            return;
          }
          const gapT0 = Date.now();
          await fillRouteGaps(composedPlan, gapCtx, {
            ...gapDeps,
            phase: 'generation',
            onGenerateStart: undefined,
            onEvent: event => {
              void emitEvent(
                sessionId,
                'route_gap_fill',
                { ...event, deferred: true },
                { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
              );
            },
          });
          gapGenerationMs = Date.now() - gapT0;
          if (!sessionAuthority.isCurrent(claim)) {
            outcome = 'superseded-after-generation';
            return;
          }
          const colorT0 = Date.now();
          // Background render: color already authored for the
          // server episode — adopt those same pieces here (the
          // runner's queue resolves their audio server-side via
          // the episode waiter) instead of generating twice.
          const generated = serverColorPromise
            ? await serverColorPromise
            : rider?.occupants === 'kids'
              ? { pieces: [] as PlanItem[] }
              : await generateColorPiecesOnly(composedPlan, {
                generateColor: prompt => narration.generateStory(prompt),
                humorCooldownIds: humorCooldownLineIds(driveRecords),
                skipSlotKeys: bankStaging.takenSlotKeys,
              });
          colorMs = Date.now() - colorT0;
          generatedPieces = generated.pieces.length;
          if (generatedPieces > 0) {
            if (!sessionAuthority.isCurrent(claim)) {
              outcome = 'superseded-after-color';
              return;
            }
            const res = runner.adoptLateColorPieces(generated.pieces);
            adoptedPieces = res.adopted;
            droppedPieces = res.dropped;
          }
        } catch {
          outcome = 'failed';
        } finally {
          void emitEvent(
            sessionId,
            'route_extras',
            {
              outcome,
              gap_generation_ms: gapGenerationMs,
              color_ms: colorMs,
              generated_pieces: generatedPieces,
              adopted_pieces: adoptedPieces,
              dropped_pieces: droppedPieces,
              total_ms: Date.now() - extrasT0,
            },
            { lat: origin.lat, lng: origin.lng, movementMode: tourMode },
          );
        }
      })();
    } catch {
      // A superseded build's failure is not news, and the
      // screen is no longer its to paint: dispose the runner
      // quietly (the superseded event files above) and stop.
      if (superseded()) {
        try {
          runner.dispose();
        } catch {
          /* already gone */
        }
        return;
      }
      // Any later-stage failure (compose / fetch / render)
      // surfaces in the same failed state (Nov 4, 2026). If the
      // plan had already been handed over when it threw, unwind
      // the handover first: the failed state lives on the form,
      // and a half-started route screen must not be left holding
      // a runner that will never play.
      if (handedOver) {
        handedOver = false;
        if (routeRunnerRef.current === runner) routeRunnerRef.current = null;
        try {
          runner.dispose();
        } catch {
          /* already gone */
        }
        setRouteRunner(null);
        setRouteActive(false);
        setRouteManifest(null);
        setRouteFormOpen(true);
      } else {
        discardRunner();
      }
      setRouteStatus('');
      setRouteFailure(routeBuildFailure('build', null));
    } finally {
      // The building flag belongs to the NEWEST build: a
      // superseded build's finally must not switch off its
      // successor's spinner (the orphaned-build bug's UI
      // half). Reset only while this build's claim is still
      // the latest, or nothing is claimed at all.
      const cur = sessionAuthority.current();
      if (!cur || cur.token === claim.token) setRouteBuilding(false);
    }
  };

  const endRoute = () => {
    // The runner keeps any closeout 'Miles owes you' state it
    // already set; ending from the bar is a plain user end.
    stopRouteTour();
  };

  // ---------------------------------------------------------- saved destinations
  // (Dec 13, 2026) Erik's ask: saved DESTINATIONS, not
  // episodes, to cut selection time on repeat drives. One tap
  // composes immediately through buildRoute with the saved
  // coordinates as the selection. Save offers ride the last
  // resolved destination (route forms) and the episode card;
  // rename/delete live inline on the list. One screen, both
  // route forms share this block.
  const persistSavedDests = (list: SavedDestination[]) => {
    setSavedDests(list);
    storeSavedDestinations(list);
  };

  const saveDestination = (input: SavedDestinationInput, source: 'route-form' | 'episode-card') => {
    const { list, entry, created } = addDestination(savedDests, input, Date.now());
    persistSavedDests(list);
    emitEpisodeEvent('route_saved_destination', {
      outcome: created ? 'saved' : 'already-saved',
      source,
      topic: entry.name,
    });
  };

  const useSavedDestination = (entry: SavedDestination) => {
    persistSavedDests(touchDestination(savedDests, entry.id, Date.now()));
    setRouteDest(entry.name);
    setRouteFailure(null);
    emitEpisodeEvent('route_saved_destination', { outcome: 'used', topic: entry.name });
    void buildRoute(entry);
  };

  const savedDestinationsBlock = savedDests.length > 0 && (
    <div className="mt-3">
      <p className="text-xs font-bold uppercase tracking-[0.14em] text-sagedeep">Saved places</p>
      <div className="miles-scroll mt-2 flex max-h-48 shrink-0 flex-col gap-2 pr-1">
        {savedDests.map(entry =>
          editingSavedId === entry.id ? (
            <div key={entry.id} className="flex items-center gap-2">
              <input
                value={editingSavedName}
                onChange={e => setEditingSavedName(e.target.value)}
                aria-label={`Rename ${entry.name}`}
                className="min-w-0 flex-1 rounded-full border-2 border-sage/30 bg-white px-4 py-2.5 text-sm font-bold text-ink focus:border-sagedeep focus:outline-none"
              />
              <button
                type="button"
                aria-label="Save name"
                onClick={() => {
                  persistSavedDests(renameDestination(savedDests, entry.id, editingSavedName));
                  setEditingSavedId(null);
                  emitEpisodeEvent('route_saved_destination', {
                    outcome: 'renamed',
                    topic: editingSavedName.trim() || entry.name,
                  });
                }}
                className="rounded-full bg-ink p-2.5 text-cream transition hover:bg-sagedeep"
              >
                <Check className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Cancel rename"
                onClick={() => setEditingSavedId(null)}
                className="rounded-full bg-cream2 p-2.5 text-ink transition hover:bg-sage/25"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div key={entry.id} className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => useSavedDestination(entry)}
                disabled={routeBuilding && !routePicker && !seamPicker}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-full bg-cream2 px-4 py-2.5 text-left text-sm font-bold text-ink transition hover:bg-sage/25 disabled:opacity-50"
              >
                <MapPin className="h-4 w-4 shrink-0 text-sagedeep" />
                <span className="truncate">{entry.name}</span>
              </button>
              <button
                type="button"
                aria-label={`Rename ${entry.name}`}
                onClick={() => {
                  setEditingSavedId(entry.id);
                  setEditingSavedName(entry.name);
                }}
                className="rounded-full bg-cream2 p-2.5 text-ink/60 transition hover:bg-sage/25 hover:text-ink"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label={`Delete ${entry.name}`}
                onClick={() => {
                  persistSavedDests(removeDestination(savedDests, entry.id));
                  emitEpisodeEvent('route_saved_destination', {
                    outcome: 'deleted',
                    topic: entry.name,
                  });
                }}
                className="rounded-full bg-cream2 p-2.5 text-ink/60 transition hover:bg-sage/25 hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ),
        )}
      </div>
    </div>
  );

  // The save offer for the last resolved destination, hidden
  // once that place is already saved (dedupe-aware).
  const saveDestinationOffer =
    lastResolvedDest && !findDuplicate(savedDests, lastResolvedDest) ? (
      <button
        type="button"
        onClick={() => saveDestination(lastResolvedDest, 'route-form')}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-cream2 px-4 py-2.5 text-sm font-bold text-ink transition hover:bg-sage/25"
      >
        <Bookmark className="h-4 w-4 text-sagedeep" />
        Save {lastResolvedDest.name} for next time
      </button>
    ) : null;

  /**
   * Change destination (Nov 23, 2026 — field fix). Erik set a
   * destination, the build started, and he wanted a different
   * one — the intake gave him no way to say so: the build had
   * captured the destination at its tap, editing the field was
   * inert, and the only exit was abandoning the build to a
   * freeform start (his build filed route_build_superseded and
   * the episode never played). This is that exit, in the open:
   * picker pauses resolve as a Back, the build's claim is
   * released back to the authority so its next superseded()
   * checkpoint files the event and discards plan + runner
   * silently — it never stages, never feeds, never sounds —
   * and the form resets to the destination field with its
   * text preserved for the edit. A freeform tour already
   * running is untouched: releasing the build's claim
   * installs no new intent and resurrects none, and the
   * handover that would have yielded the tour never comes.
   * Mirrors startTour's build retirement, minus the tour.
   */
  const changeRouteDestination = () => {
    routePickResolveRef.current?.(null);
    routePickResolveRef.current = null;
    setRoutePicker(null);
    seamPickResolveRef.current?.(null);
    seamPickResolveRef.current = null;
    setSeamPicker(null);
    if (routeBuildClaimRef.current) {
      sessionAuthority.release(routeBuildClaimRef.current);
      routeBuildClaimRef.current = null;
    }
    setRouteBuilding(false);
    setRouteFailure(null);
    setRouteStatus('');
  };

  // The route build's failed state (Nov 4, 2026), rendered by
  // BOTH route forms: a plain-language message and a Try again
  // that restarts the build cleanly (buildRoute mints a fresh
  // session id and a fresh primed runner per call — no wedged
  // state survives into the retry). The derivation is
  // routeBuildUiState's: the block exists only in the failed
  // kind — a retry in flight shows its stage label instead.
  const routeBuildUi = routeBuildUiState({
    building: routeBuilding,
    stage: routeBuildStage,
    failure: routeFailure,
  });
  const routeFailureBlock =
    routeBuildUi.kind === 'failed' ? (
      <div className="mt-3 rounded-[1.5rem] bg-white/80 p-4 text-center shadow-lg shadow-ink/10">
        <p className="text-sm font-bold text-ink">{routeBuildUi.failure.message}</p>
        <button
          type="button"
          onClick={() => void buildRoute()}
          className="mt-3 w-full rounded-full bg-ink px-4 py-3 text-sm font-bold text-cream shadow-lg shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99]"
        >
          Try again
        </button>
      </div>
    ) : null;

  // Change destination (Nov 23, 2026): while a build is in
  // flight — composing, or paused at the fork / seam picker —
  // both route forms show the destination the build captured
  // (the snapshot, not the editable field's text) with its
  // Change control, in the same shape as the choice step's
  // 'Riding: … Change' row. Past handover the building flag
  // is off and the route screen owns the frame: no row.
  const routeDestChangeBlock = routeBuilding ? (
    <div className="mt-3 flex items-center justify-center gap-2 text-xs font-semibold text-inksoft">
      <span>
        Headed to <span className="font-bold text-ink">{routeBuildingDest}</span>
      </span>
      <button
        type="button"
        onClick={changeRouteDestination}
        className="font-bold text-sagedeep underline underline-offset-2"
      >
        Change
      </button>
    </div>
  ) : null;

  // Route choice (Nov 5, 2026): the fork picker's taps. The
  // confirm settles the paused build's promise with the
  // selected road (the build button reads 'Build on this
  // road' while the picker is up — see the forms below); Back
  // settles it with null, which abandons the build quietly.
  // The resolver is claimed (nulled) before it fires, so a
  // double tap settles the build exactly once.
  const confirmRoutePick = () => {
    const resolve = routePickResolveRef.current;
    const picker = routePicker;
    routePickResolveRef.current = null;
    if (!resolve || !picker) return;
    resolve(picker.choices[picker.selected] ?? picker.choices[0]);
  };
  const cancelRoutePick = () => {
    const resolve = routePickResolveRef.current;
    routePickResolveRef.current = null;
    resolve?.(null);
  };

  // Seam menu (thread menu Nov 5, 2026; tone section Nov 7,
  // 2026): the card's taps — the mirror of the fork picker's.
  // The confirm (the build button, which reads 'Build with
  // this thread' while the card is up, or 'Build with this
  // tone' on a tone-only card) settles the paused build's
  // promise with BOTH sections' selections: the thread row (a
  // menu pick when it differs from the pre-selected default,
  // 'default-detected' when it is the default; the "Just the
  // road" row is candidate null — a deliberate no-thread pick,
  // still a menu pick) and the tone row (keeping the
  // pre-selection files its source — 'detected' for the cast's
  // suggestion, 'prose' for the listener's own ask; changing
  // it, "No lean" included, is a 'menu_pick'). A card with no
  // thread section settles no thread outcome at all — the
  // composer resolves the thread itself. Back settles null,
  // which abandons the build quietly with the form preserved,
  // exactly like the route picker's Back.
  const confirmSeamPick = () => {
    const resolve = seamPickResolveRef.current;
    const picker = seamPicker;
    seamPickResolveRef.current = null;
    if (!resolve || !picker) return;
    const thread: ThreadPickChoice | undefined =
      picker.candidates.length > 0
        ? (() => {
            const candidate =
              picker.selected >= 0 ? (picker.candidates[picker.selected] ?? null) : null;
            const isDefault = candidate !== null && picker.selected === picker.defaultIndex;
            return {
              candidate,
              menu: {
                offered: picker.candidates.map(c => ({
                  kind: c.kind,
                  key: c.key,
                  label: c.label,
                  count: c.count,
                })),
                menuShown: true,
                source: candidate && isDefault ? ('default-detected' as const) : ('menu-pick' as const),
                pickedKey: candidate?.key ?? null,
              },
            };
          })()
        : undefined;
    const tone = picker.toneSelected >= 0 ? (picker.toneRows[picker.toneSelected]?.tone ?? null) : null;
    const toneSource: ToneSource =
      picker.toneRows.length === 0
        ? 'none'
        : picker.toneSelected === picker.toneDefaultSelected
          ? picker.tonePreSource
          : 'menu_pick';
    resolve({
      ...(thread ? { thread } : {}),
      tone,
      toneMenu: {
        offered: picker.toneRows,
        menuShown: picker.toneRows.length > 0,
        source: toneSource,
        pickedTone: tone,
      },
    });
  };
  const cancelSeamPick = () => {
    const resolve = seamPickResolveRef.current;
    seamPickResolveRef.current = null;
    resolve?.(null);
  };

  // The seam card (thread menu Nov 5, 2026; tone section
  // Nov 7, 2026), rendered by BOTH route forms in the same
  // status slot the fork picker uses — zero added height
  // beyond its rows. The thread section (when the drive
  // carries ≥2 threads) lists them in class order, each
  // labeled with its anchor tie and honest cast count, plus
  // "Just the road — no thread"; the tone section (when the
  // cast can lean, or the listener's prose asked for a tone)
  // lists the qualifying tones with their cast counts, plus
  // "No lean — keep it mixed". Both pre-selections are set
  // when the card opens (thread: the detection default,
  // cooldown applied; tone: the prose ask, else the cast's
  // plurality suggestion); tapping a row only moves that
  // section's selection.
  const seamPickerBlock = seamPicker ? (
    <div className="mt-3 rounded-[1.5rem] bg-white/80 p-4 shadow-lg shadow-ink/10">
      {seamPicker.candidates.length > 0 && (
        <>
          <p className="text-center text-sm font-bold text-ink">This drive can carry a thread</p>
          <div className="miles-scroll mt-3 flex max-h-[38dvh] shrink-0 flex-col gap-2 pr-1">
            {seamPicker.candidates.map((candidate, i) => (
              <button
                key={candidate.key}
                type="button"
                aria-pressed={seamPicker.selected === i}
                onClick={() => setSeamPicker(p => (p ? { ...p, selected: i } : p))}
                className={`w-full rounded-full px-4 py-3 text-sm font-bold transition ${
                  seamPicker.selected === i
                    ? 'bg-ink text-cream shadow-lg shadow-ink/20'
                    : 'bg-cream2 text-ink hover:bg-sage/25'
                }`}
              >
                {threadOptionLabel(candidate)}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={seamPicker.selected === -1}
              onClick={() => setSeamPicker(p => (p ? { ...p, selected: -1 } : p))}
              className={`w-full rounded-full px-4 py-3 text-sm font-bold transition ${
                seamPicker.selected === -1
                  ? 'bg-ink text-cream shadow-lg shadow-ink/20'
                  : 'bg-cream2 text-ink hover:bg-sage/25'
              }`}
            >
              Just the road — no thread
            </button>
          </div>
        </>
      )}
      {seamPicker.toneRows.length > 0 && (
        <>
          <p
            className={`text-center text-sm font-bold text-ink ${seamPicker.candidates.length > 0 ? 'mt-4' : ''}`}
          >
            {seamPicker.candidates.length > 0 ? 'And a tone to lean on' : 'This drive has a tone'}
          </p>
          <div className="miles-scroll mt-3 flex max-h-[38dvh] shrink-0 flex-col gap-2 pr-1">
            {seamPicker.toneRows.map((row, i) => (
              <button
                key={row.tone}
                type="button"
                aria-pressed={seamPicker.toneSelected === i}
                onClick={() => setSeamPicker(p => (p ? { ...p, toneSelected: i } : p))}
                className={`w-full rounded-full px-4 py-3 text-sm font-bold transition ${
                  seamPicker.toneSelected === i
                    ? 'bg-ink text-cream shadow-lg shadow-ink/20'
                    : 'bg-cream2 text-ink hover:bg-sage/25'
                }`}
              >
                {toneOptionLabel(row)}
              </button>
            ))}
            <button
              type="button"
              aria-pressed={seamPicker.toneSelected === -1}
              onClick={() => setSeamPicker(p => (p ? { ...p, toneSelected: -1 } : p))}
              className={`w-full rounded-full px-4 py-3 text-sm font-bold transition ${
                seamPicker.toneSelected === -1
                  ? 'bg-ink text-cream shadow-lg shadow-ink/20'
                  : 'bg-cream2 text-ink hover:bg-sage/25'
              }`}
            >
              No lean — keep it mixed
            </button>
          </div>
        </>
      )}
      <button
        type="button"
        onClick={cancelSeamPick}
        className="mt-3 w-full rounded-full px-4 py-2 text-xs font-bold text-inksoft transition hover:text-ink"
      >
        Back
      </button>
    </div>
  ) : null;

  // The fork picker (Nov 5, 2026), rendered by BOTH route
  // forms in the slot the build status/failure block occupies
  // — it replaces the status area of an already-submitted
  // form, adding no page height beyond its ≤3 rows (the
  // no-scroll discipline). Tapping a row only moves the
  // selection; no build starts on a stray tap.
  const routePickerBlock = routePicker ? (
    <div className="mt-3 rounded-[1.5rem] bg-white/80 p-4 shadow-lg shadow-ink/10">
      <p className="text-center text-sm font-bold text-ink">Which road are you taking?</p>
      <div className="miles-scroll mt-3 flex max-h-[38dvh] shrink-0 flex-col gap-2 pr-1">
        {routePicker.choices.map((choice, i) => (
          <button
            key={choice.captureIndex}
            type="button"
            aria-pressed={routePicker.selected === i}
            onClick={() => setRoutePicker(p => (p ? { ...p, selected: i } : p))}
            className={`w-full rounded-full px-4 py-3 text-sm font-bold transition ${
              routePicker.selected === i
                ? 'bg-ink text-cream shadow-lg shadow-ink/20'
                : 'bg-cream2 text-ink hover:bg-sage/25'
            }`}
          >
            {routeOptionLabel(choice.option, i)}
          </button>
        ))}
      </div>
      <button
        type="button"
        onClick={cancelRoutePick}
        className="mt-3 w-full rounded-full px-4 py-2 text-xs font-bold text-inksoft transition hover:text-ink"
      >
        Back
      </button>
    </div>
  ) : null;

  const submitQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    // Phase-2 gate (Nov 3, 2026): while the declared mode is
    // Driving (or no mode was declared), this handler refuses to
    // reach the engine's question pipeline even if a question
    // surface were somehow mounted — the Nov 2 suspension's
    // discipline, scoped by the mode ruling. Since Dec 3, 2026
    // the gate also carries the QA park: while inTourQaPark
    // stands, qaOpen is false in EVERY mode and this refuses
    // always — the seat door is the only question path.
    if (!qaOpen) return;
    if (engine.submitQuestion(question)) {
      setQuestion('');
      setAskOpen(false);
    }
  };

  const submitRouteQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    // Same gate, route side: the runner additionally has no
    // generator dep at all on a driving ride, so this is the
    // second of two closed doors.
    if (!qaOpen) return;
    if (routeRunnerRef.current?.submitQuestion(question)) {
      setQuestion('');
      setAskOpen(false);
    }
  };

  // Solicited suggestions (v16.2 Slice 4): the same handler
  // discipline as the question handlers — the App gate refuses
  // first, and each engine enforces its own gate behind it
  // (the Tour's declared-mode dep; the runner's missing supply
  // dep on a driving ride). An accepted ask closes the sheet
  // so the answer lands on the tour, not under a card.
  const submitSuggestionAsk = (intent: SuggestionIntent) => {
    if (!suggestionsOpen) return;
    if (engine.submitSuggestionAsk(intent)) setAskOpen(false);
  };
  const submitRouteSuggestionAsk = (intent: SuggestionIntent) => {
    if (!suggestionsOpen) return;
    if (routeRunnerRef.current?.submitSuggestionAsk(intent)) setAskOpen(false);
  };
  const resolveSuggestion = (outcome: 'accepted' | 'dismissed') => {
    engine.resolveSuggestion(outcome);
  };
  const resolveRouteSuggestion = (outcome: 'accepted' | 'dismissed') => {
    routeRunnerRef.current?.resolveSuggestion(outcome);
  };

  // Arrival tray (v16.2 Slice 5): a stopped-state verdict on
  // a tray entry — the lifecycle ledger moves, and the
  // outcome files on the same emit path the engines use,
  // with surface 'tray'. Accepting SAVES the place; per the
  // standing ruling it never re-plans a drive (detour
  // recomposition is a separate, gated decision).
  const [trayVersion, setTrayVersion] = useState(0);
  const resolveTrayProposal = (record: ProposalRecord, outcome: 'accepted' | 'dismissed') => {
    resolveProposalRecord(localProposalStore, record.placeId, outcome);
    void emitEvent(record.sessionId ?? 'tray', 'proposal_outcome', {
      outcome,
      place_id: record.placeId,
      surface: 'tray',
      flavor: record.flavor,
    }, { lat: position?.lat ?? null, lng: position?.lng ?? null, movementMode: rideMode });
    setTrayVersion(v => v + 1);
  };

  /**
   * Tap-anywhere backup (Nov 2, 2026, face-only ruling): a tap
   * anywhere on the running tour is invisible chrome carrying the
   * functions the old banners held — the sound-blocked gesture
   * retry (bannerTap), resume after a platform interruption or an
   * OS-level pause (resumeByUser), and otherwise the audio latch's
   * gesture re-prime (noteGesture, the P2/P8 net). Since Erik's
   * amendment later the same day, the VISIBLE transport bar below
   * is the primary path for pause / resume / end; this surface
   * stays working as the backup it was built as. Media Session
   * handlers above also still cover transport from the lock
   * screen / car.
   */
  const onTourTap = () => {
    if (view.banner === 'blocked') engine.bannerTap();
    else if (view.banner === 'interrupted' || view.userPaused) engine.resumeByUser();
    else engine.noteGesture();
  };

  /**
   * Visible transport (Erik's amendment, Nov 2, 2026 ~11:55): the
   * primary toggle reads real engine state out of the view —
   * banner 'blocked' → Resume (the press IS the gesture retry,
   * bannerTap); banner 'interrupted' or userPaused → Resume
   * (resumeByUser); otherwise the tour is playing → Pause
   * (pauseByUser). End Tour (in the bar's JSX) calls the engine's
   * real endTour(): session_end telemetry files on the way out and
   * the flow returns to the landing.
   */
  const transportNeedsResume = view.banner !== null || view.userPaused;
  const onTransportPrimary = () => {
    if (view.banner === 'blocked') engine.bannerTap();
    else if (view.banner === 'interrupted' || view.userPaused) engine.resumeByUser();
    else engine.pauseByUser();
  };

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true);

  // ------------------------------------------------------------ landing (stepped, flag-on)
  // Erik's restructure (Nov 3, 2026): with route mode on, the
  // pre-tour flow is three one-viewport steps — (1) the declared
  // mode, Driving vs Passenger/Walking, as two large EQUAL
  // choices; (2) Freeform vs Route as two EQUAL choices (route is
  // no longer a collapsed "instead" tucked under the freeform
  // button); (3) the route intake. No step scrolls on mobile: the
  // shell is h-dvh with overflow hidden and a compact header. The
  // declared mode still snapshots at tour start exactly as before
  // (startTour / buildRoute read tourMode), stays immutable
  // mid-drive, and the Q&A gate consumes it unchanged. Flag off
  // never reaches here — the legacy landing below renders instead,
  // byte-for-byte the v15 landing.
  // The lookup seat (Dec 2, 2026): a full landing-shaped
  // surface of its own while open — no tour running by
  // construction (this branch is the LANDING's door, the mode
  // step below; the seat's second door, from inside a tour,
  // renders in the branch after this one), no
  // mode declared, nothing owed when it closes.
  if (ROUTE_MODE_ENABLED && lookupOpen && view.phase !== 'active' && !routeActive) {
    return (
      <div className="miles-app-bg relative h-dvh overflow-hidden bg-cream text-ink">
        <PosterBackdrop />
        <main className="miles-scroll safe-top safe-bottom relative mx-auto flex h-full min-h-0 w-full max-w-xl flex-col px-6 py-4">
          <LookupSeat
            position={position}
            accuracyM={accuracyM}
            onClose={() => setLookupOpen(false)}
            onStartTour={startTourFromLookup}
          />
        </main>
      </div>
    );
  }

  // The lookup seat from inside a tour (Dec 3, 2026): the
  // same seat, entered through the seat door — a tour is
  // paused behind it, the session is seeded with the tour's
  // carry, and the seat's back door is the return
  // (returnFromSeatToTour). Rendered ahead of both tour
  // screens: while it stands, the held tour's screen is
  // covered whole, exactly as the landing's seat covers the
  // landing.
  if (ROUTE_MODE_ENABLED && tourSeatOpen) {
    return (
      <div className="miles-app-bg relative h-dvh overflow-hidden bg-cream text-ink">
        <PosterBackdrop />
        <main className="miles-scroll safe-top safe-bottom relative mx-auto flex h-full min-h-0 w-full max-w-xl flex-col px-6 py-4">
          <LookupSeat
            position={position}
            accuracyM={accuracyM}
            onClose={returnFromSeatToTour}
            onStartTour={startTourFromLookup}
            seedCarry={seatCarry}
            fromTour
          />
        </main>
      </div>
    );
  }

  if (ROUTE_MODE_ENABLED && view.phase !== 'active' && !routeActive) {
    const equalChoiceBtn =
      'w-full rounded-full bg-ink px-6 py-5 text-lg font-extrabold tracking-wide text-cream shadow-xl shadow-ink/25 transition hover:bg-sagedeep active:scale-[0.99]';
    const choiceCaption = 'mt-0.5 block text-xs font-semibold tracking-normal text-cream/70';
    return (
      <div className="miles-app-bg relative h-dvh overflow-hidden bg-cream text-ink">
        <PosterBackdrop />
        <main className="miles-scroll safe-top safe-bottom relative mx-auto flex h-full min-h-0 w-full max-w-xl flex-col px-6 py-4">
          {landingStep !== 'route' && !(landingStep === 'choice' && resumeOffered) && (
            <PreTourHeader granted={granted} position={position} locationError={locationError} />
          )}

          {landingStep === 'mode' && (
            <>
              {owedLine && (
                <p className="mt-4 w-full rounded-[2rem] bg-white/70 p-4 text-center text-sm font-bold text-ink shadow-lg shadow-ink/10">
                  {owedLine}
                </p>
              )}
              {suggestionsOpen && (
                <SuggestionTray refreshKey={trayVersion} onResolve={resolveTrayProposal} />
              )}
              {!seedOfferGone && profilePanel === 'none' && shouldOfferSeed() && (
                <div className="mt-4 w-full rounded-[2rem] bg-white/70 p-4 text-center shadow-lg shadow-ink/10">
                  <p className="text-sm font-bold text-ink">New here? Make Miles yours in about a minute.</p>
                  <p className="mt-1 text-xs text-inksoft">
                    Tap what you like — food, drinks, getting out. It stays on this phone.
                  </p>
                  <div className="mt-3 flex gap-3">
                    <button
                      type="button"
                      onClick={() => setProfilePanel('seed')}
                      className="flex-1 rounded-full bg-ink px-4 py-3 text-sm font-bold text-cream shadow-lg shadow-ink/20 transition hover:bg-sagedeep"
                    >
                      Set up my tastes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSeedState('skipped');
                        setSeedOfferGone(true);
                      }}
                      className="flex-1 rounded-full bg-cream2 px-4 py-3 text-sm font-bold text-ink transition hover:bg-sage/25"
                    >
                      Not now
                    </button>
                  </div>
                </div>
              )}
              <div className="flex flex-1 flex-col justify-end pb-2">
                <p className="text-center text-base font-bold text-ink">How are you riding?</p>
                <div className="mt-4 flex flex-col gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setTourMode('driving');
                      setLandingStep('choice');
                    }}
                    className={equalChoiceBtn}
                  >
                    Driving
                    <span className={choiceCaption}>Hands-free. Listening only.</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTourMode('passenger');
                      setLandingStep('choice');
                    }}
                    className={equalChoiceBtn}
                  >
                    Passenger / Walking
                    <span className={choiceCaption}>You can tap, ask questions, and get stop suggestions.</span>
                  </button>
                  {/* The lookup seat's door (Dec 2, 2026): a
                      third option alongside the two modes —
                      not a mode itself, so it wears the card
                      chrome, not the mode chrome. No tour, no
                      declaration; just ask. */}
                  <button
                    type="button"
                    onClick={() => setLookupOpen(true)}
                    className="w-full rounded-full bg-white/70 px-6 py-5 text-lg font-extrabold tracking-wide text-ink shadow-xl shadow-ink/10 transition hover:bg-white active:scale-[0.99]"
                  >
                    Ask Miles
                    <span className="mt-0.5 block text-xs font-semibold tracking-normal text-inksoft">
                      No tour — just ask about what&rsquo;s around you.
                    </span>
                  </button>
                </div>
                <p className="mt-3 text-center text-[11px] text-inksoft">
                  This stays set for the whole ride — it can&rsquo;t change mid-drive.
                </p>
              </div>
            </>
          )}

          {landingStep === 'choice' && (
            <>
              <div className="mt-3 flex items-center justify-center gap-2 text-xs font-semibold text-inksoft">
                <span>Riding: {tourMode === 'driving' ? 'Driving' : 'Passenger / Walking'}</span>
                <button
                  type="button"
                  onClick={() => setLandingStep('mode')}
                  className="font-bold text-sagedeep underline underline-offset-2"
                >
                  Change
                </button>
              </div>
              {resumeOffered && view.phase === 'idle' && (
                <div className="mt-4 w-full rounded-[2rem] bg-white/70 p-5 text-center shadow-xl shadow-ink/10">
                  <p className="text-sm font-bold text-ink">Tour in progress</p>
                  <p className="mt-1 text-xs text-inksoft">
                    You stepped away recently. Pick it back up, or start fresh.
                  </p>
                  <div className="mt-4 flex gap-3">
                    <button
                      onPointerDown={startOnPointerDown(true)}
                      onClick={startOnKeyboardClick(true)}
                      className="flex-1 rounded-full bg-ink px-4 py-3.5 text-sm font-bold text-cream shadow-lg shadow-ink/20 transition hover:bg-sagedeep"
                    >
                      RESUME TOUR
                    </button>
                    <button
                      onClick={() => setResumeOffered(false)}
                      className="flex-1 rounded-full bg-cream2 px-4 py-3.5 text-sm font-bold text-ink transition hover:bg-sage/25"
                    >
                      Start Fresh
                    </button>
                  </div>
                </div>
              )}
              <div className="flex flex-1 flex-col justify-end pb-2">
                <p className="text-center text-base font-bold text-ink">How do you want to ride?</p>
                <div className="mt-4 flex flex-col gap-3">
                  <button onPointerDown={startOnPointerDown(false)} onClick={startOnKeyboardClick(false)} className={equalChoiceBtn}>
                    <span className="flex items-center justify-center gap-2">
                      <Play className="h-6 w-6" /> Freeform
                    </span>
                    <span className={choiceCaption}>No destination. Just drive; Miles narrates what you pass.</span>
                  </button>
                  <button type="button" onClick={() => setLandingStep('route')} className={equalChoiceBtn}>
                    <span className="flex items-center justify-center gap-2">
                      <MapPin className="h-6 w-6" /> Route
                    </span>
                    <span className={choiceCaption}>Headed somewhere? Miles builds an episode for that drive.</span>
                  </button>
                </div>
              </div>
            </>
          )}

          {landingStep === 'route' && (
            <div className="flex flex-1 flex-col">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setLandingStep('choice')}
                  className="rounded-full bg-cream2 px-4 py-2 text-xs font-bold text-ink transition hover:bg-sage/25"
                >
                  ‹ Back
                </button>
                <p className="text-base font-extrabold text-ink">Plan a route</p>
              </div>
              <label className="mt-4 block text-sm font-bold text-ink" htmlFor="route-dest-step">
                Where to?
              </label>
              <input
                id="route-dest-step"
                value={routeDest}
                onChange={e => {
                  setRouteDest(e.target.value);
                  setRouteFailure(null);
                }}
                placeholder="e.g. Balboa Park"
                className="mt-2 w-full rounded-full border-2 border-sage/30 bg-white px-5 py-3 text-base text-ink placeholder:text-inksoft/50 focus:border-sagedeep focus:outline-none"
              />
              {savedDestinationsBlock}
              {saveDestinationOffer}
              {/* Tone suggestion (Nov 7, 2026): the Mood
                  select is GONE from this form — tone is
                  suggested at the seam menu after the cast is
                  fetched, never picked blind here. */}
              {/* Audience coloring (Nov 5, 2026): the rating
                  selector in both route forms — a per-build
                  choice, defaulting to Standard, deliberately
                  separate from the Driving / Passenger mode
                  box. */}
              <RiderChips
                state={riderState}
                selectedId={riderPreset.id}
                disabled={profilePaused}
                onSelect={selectRiderPreset}
                onCustom={() => setRiderEditorOpen(true)}
              />
              {riderPreset.occupants === 'kids' && <KidsCoListeningNote />}
              <label className="mt-3 block text-sm font-bold text-ink" htmlFor="route-audience-step">
                Audience (optional)
              </label>
              <select
                id="route-audience-step"
                value={routeAudience}
                onChange={e => setRouteAudience(e.target.value as RouteAudience)}
                className="mt-2 w-full rounded-full border-2 border-sage/30 bg-white px-5 py-3 text-base text-ink focus:border-sagedeep focus:outline-none"
              >
                <option value="standard">Standard — the full story</option>
                <option value="family">Family — the G-rated telling</option>
                <option value="unfiltered">Unfiltered — the unfiltered telling</option>
              </select>
              {/* Thread menu (Nov 5, 2026): the blind topic
                  chips are gone from this form — the theme of
                  a drive is chosen from the menu that appears
                  after the cast is fetched, never blind. */}
              <button
                type="button"
                onClick={() =>
                  routePicker ? confirmRoutePick() : seamPicker ? confirmSeamPick() : void buildRoute()
                }
                disabled={routeBuilding && !routePicker && !seamPicker}
                className="mt-4 w-full rounded-full bg-ink px-4 py-3.5 text-sm font-bold text-cream shadow-lg shadow-ink/20 transition hover:bg-sagedeep disabled:opacity-50"
              >
                {routePicker
                  ? 'Build on this road'
                  : seamPicker
                    ? (seamPicker.candidates.length > 0 ? 'Build with this thread' : 'Build with this tone')
                    : routeBuilding
                      ? 'Building…'
                      : 'Build my route'}
              </button>
              {routeDestChangeBlock}
              {routeStatus && <p className="mt-2 text-center text-xs leading-relaxed text-inksoft">{routeStatus}</p>}
              {routePickerBlock}
              {seamPickerBlock}
              {routeFailureBlock}
              <p className="mt-2 text-center text-[11px] text-inksoft">
                One route, composed at departure from stories you haven&rsquo;t heard — no re-planning mid-drive.
              </p>
            </div>
          )}

          <SyntheticVoiceDisclosure className="pt-3 text-[11px]" />
          <SourcesAndCredits />
          <LegalLinks />
          <button
            type="button"
            onClick={() => setProfilePanel('miles')}
            className="py-1 text-center text-xs font-bold text-inksoft underline underline-offset-2"
          >
            Your Miles — what Miles knows about you
          </button>
        </main>
        {profilePanel === 'seed' && <SeedCard onDone={() => setProfilePanel('none')} />}
        {riderEditorOpen && (
          <RiderPresetEditor
            state={riderState}
            onState={next => {
              setRiderState(next);
              if (!next.presets.some(p => p.id === riderPresetId)) {
                selectRiderPreset(defaultRiderPreset(next));
              }
            }}
            onClose={() => setRiderEditorOpen(false)}
          />
        )}
        {profilePanel === 'miles' && (
          <YourMilesScreen
            onClose={() => setProfilePanel('none')}
            onHistoryCleared={() => engineRef.current?.forgetCrossDayHeard()}
          />
        )}
      </div>
    );
  }

  // ------------------------------------------------------------ landing
  // (routeActive skips the landing: the route screen below owns the
  // frame while a route tour runs, even though the freeform engine
  // is idle — route tours never construct a freeform Tour.)
  if (view.phase !== 'active' && !routeActive) {
    return (
      <div className="miles-app-bg relative min-h-full overflow-y-auto bg-cream text-ink">
        <PosterBackdrop />
        <main className="safe-top safe-bottom relative mx-auto flex min-h-full w-full max-w-xl flex-col items-center px-6 py-8">
          <MilesFigure pose="wave" large />
          <h1 className="mt-2 text-center text-5xl font-black tracking-tight text-ink sm:text-6xl">
            Miles
          </h1>
          <p className="mt-3 text-center text-sm leading-relaxed text-inksoft sm:text-base">
            A local friend riding shotgun — real stories about the streets you&rsquo;re
            driving, told as you pass them.
          </p>
          <SyntheticVoiceDisclosure className="mt-2 max-w-md" />

          <div className="mt-5 flex items-center gap-2 text-xs font-semibold text-inksoft">
            <MapPin className="h-4 w-4 text-sagedeep" />
            {granted && position ? (
              <span>
                Located — {position.lat.toFixed(3)}, {position.lng.toFixed(3)}
              </span>
            ) : locationError ? (
              <span className="text-amber-700">{locationError}</span>
            ) : (
              <span>Finding you…</span>
            )}
          </div>

          {/* Route mode (v16.1): the mode box comes FIRST in the
              pre-tour flow — Passenger/Walking vs Driving, declared
              before Start Tour and never changeable mid-drive.
              Route mode and freeform both sit behind it. When the
              flag is off, none of this renders: the v15 landing. */}
          {ROUTE_MODE_ENABLED && (
            <div className="mt-8 w-full rounded-[2rem] bg-white/70 p-5 shadow-xl shadow-ink/10">
              <p className="text-sm font-bold text-ink">How are you riding?</p>
              <div className="mt-3 flex gap-3">
                <button
                  type="button"
                  onClick={() => setTourMode('passenger')}
                  aria-pressed={tourMode === 'passenger'}
                  className={`flex-1 rounded-full px-4 py-3 text-sm font-bold transition ${
                    tourMode === 'passenger' ? 'bg-ink text-cream shadow-lg shadow-ink/20' : 'bg-cream2 text-ink hover:bg-sage/25'
                  }`}
                >
                  Passenger / Walking
                </button>
                <button
                  type="button"
                  onClick={() => setTourMode('driving')}
                  aria-pressed={tourMode === 'driving'}
                  className={`flex-1 rounded-full px-4 py-3 text-sm font-bold transition ${
                    tourMode === 'driving' ? 'bg-ink text-cream shadow-lg shadow-ink/20' : 'bg-cream2 text-ink hover:bg-sage/25'
                  }`}
                >
                  Driving
                </button>
              </div>
              <p className="mt-2 text-center text-[11px] text-inksoft">
                This stays set for the whole ride — it can’t change mid-drive.
              </p>
            </div>
          )}

          <div className="mt-4 w-full rounded-[2rem] bg-white/70 p-5 shadow-xl shadow-ink/10">
            <p className="text-sm font-bold text-ink">Sit-down podcast</p>
            <p className="mt-1 text-xs text-inksoft">No travel, no GPS — a composed episode from the library by thread, neighborhood, or city.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {SIT_DOWN_CHOICES.map(c => (
                <button key={c.kind+c.value} type="button" onClick={() => setSitDownChoice(c)} aria-pressed={sitDownChoice===c}
                  className={`rounded-full px-3 py-2 text-xs font-bold ${sitDownChoice===c?'bg-ink text-cream':'bg-cream2 text-ink'}`}>{c.label}</button>
              ))}
            </div>
            <button type="button" onClick={() => void startSitDown()} className="mt-3 w-full rounded-full bg-ink px-5 py-3 text-sm font-bold text-cream">Play episode</button>
            <button type="button" onClick={() => { sitDownQueueRef.current=[]; sitDownAudioRef.current?.pause(); setSitDownStatus('Stopped.'); }} className="mt-2 w-full rounded-full bg-cream2 px-5 py-2 text-xs font-bold text-ink">Stop</button>
            {sitDownStatus && <p className="mt-2 text-center text-xs font-semibold text-inksoft">{sitDownStatus}</p>}
          </div>

          {episodeCard && (
            <div className="mt-6 w-full rounded-[2rem] bg-white/80 p-5 text-center shadow-xl shadow-ink/15">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-sagedeep">
                {episodeCard.phase === 'failed'
                  ? 'Route recording'
                  : episodeCard.phase === 'recording'
                    ? 'Recording your route'
                    : 'Your route is ready'}
              </p>
              <h2 className="mt-1 text-xl font-black leading-tight">
                To {episodeCard.episode.destinationName}
              </h2>
              <p className="mt-2 text-sm font-semibold text-ink/70">
                {episodeCard.phase === 'recording' &&
                  `Rendering in the background (${episodeProgress?.readyPieces ?? 0} of ${episodeCard.episode.pieces.length} pieces). You can lock your phone — Miles will tell you when it’s ready.`}
                {episodeCard.phase === 'awaiting-preload' &&
                  'Recorded and ready. Pre-load it onto this phone, then start — no network needed on the drive.'}
                {episodeCard.phase === 'preloading' &&
                  `Pre-loading ${episodeCard.done} of ${episodeCard.total} pieces onto this phone…`}
                {episodeCard.phase === 'ready' &&
                  'Pre-loaded. Get in the car and start the tour — no network needed on the drive.'}
                {episodeCard.phase === 'failed' &&
                  'The recording didn’t finish. Build the route the usual way and Miles will record it on the phone.'}
              </p>
              {episodeCard.phase === 'awaiting-preload' && (
                <>
                  <button
                    type="button"
                    onClick={() => void preloadEpisodeCard(episodeCard.episode, true)}
                    className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-ink px-5 py-3.5 text-base font-bold text-cream shadow-md shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99]"
                  >
                    <Play className="h-5 w-5" /> Pre-load &amp; start tour
                  </button>
                  <button
                    type="button"
                    onClick={() => void preloadEpisodeCard(episodeCard.episode, false)}
                    className="mt-2 w-full rounded-full bg-cream2 px-5 py-2.5 text-sm font-bold text-ink transition hover:bg-sage/25"
                  >
                    Just pre-load for later
                  </button>
                  <button
                    type="button"
                    onClick={() => void stageLoadedEpisode(episodeCard.episode)}
                    className="mt-1 w-full py-1 text-center text-sm font-bold text-ink/50 transition hover:text-ink"
                  >
                    Start without pre-loading
                  </button>
                </>
              )}
              {episodeCard.phase === 'ready' && (
                <button
                  type="button"
                  onClick={() => void stageLoadedEpisode(episodeCard.episode)}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-ink px-5 py-3.5 text-base font-bold text-cream shadow-md shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99]"
                >
                  <Play className="h-5 w-5" /> Start tour
                </button>
              )}
              {episodeCard.phase === 'recording' && pushUi === 'default' && (
                <button
                  type="button"
                  onClick={() => requestRoutePush('episode-card')}
                  className="mt-4 w-full rounded-full bg-ink px-5 py-3 text-sm font-bold text-cream transition hover:bg-sagedeep"
                >
                  Notify me when it’s ready
                </button>
              )}
              {episodeCard.phase !== 'failed' &&
                !findDuplicate(savedDests, {
                  name: episodeCard.episode.destinationName,
                  lat: episodeCard.episode.plan.destination.lat,
                  lng: episodeCard.episode.plan.destination.lng,
                }) && (
                  <button
                    type="button"
                    onClick={() =>
                      saveDestination(
                        {
                          name: episodeCard.episode.destinationName,
                          lat: episodeCard.episode.plan.destination.lat,
                          lng: episodeCard.episode.plan.destination.lng,
                        },
                        'episode-card',
                      )
                    }
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-cream2 px-4 py-2.5 text-sm font-bold text-ink transition hover:bg-sage/25"
                  >
                    <Bookmark className="h-4 w-4 text-sagedeep" />
                    Save {episodeCard.episode.destinationName} for next time
                  </button>
                )}
              <button
                type="button"
                onClick={() => {
                  forgetEpisodeId();
                  emitEpisodeEvent('route_episode_forget', {
                    episode_id: episodeCard.episode.id,
                    source: 'episode-card',
                    reason: 'dismissed',
                  });
                  setEpisodeCard(null);
                }}
                className="mt-2 w-full py-1 text-center text-sm font-bold text-ink/50 transition hover:text-ink"
              >
                Dismiss
              </button>
            </div>
          )}

          {episodeRetry && !episodeCard && (
            <div className="mt-6 w-full rounded-[2rem] bg-white/80 p-5 text-center shadow-xl shadow-ink/15">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-sagedeep">
                Your route is saved
              </p>
              <h2 className="mt-1 text-xl font-black leading-tight">
                {episodeRetry.destinationName
                  ? `To ${episodeRetry.destinationName}`
                  : 'Your recorded route'}
              </h2>
              <p className="mt-2 text-sm font-semibold text-ink/70">
                Miles couldn’t reach the recording just now — it’s still saved. Try again when
                you have signal.
              </p>
              <button
                type="button"
                onClick={() => void loadEpisodeCard(episodeRetry.episodeId, 'retry')}
                className="mt-4 w-full rounded-full bg-ink px-5 py-3.5 text-base font-bold text-cream shadow-md shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99]"
              >
                Try again
              </button>
              <button
                type="button"
                onClick={() => {
                  forgetEpisodeId();
                  emitEpisodeEvent('route_episode_forget', {
                    episode_id: episodeRetry.episodeId,
                    source: 'retry-card',
                    reason: 'dismissed',
                  });
                  setEpisodeRetry(null);
                }}
                className="mt-2 w-full py-1 text-center text-sm font-bold text-ink/50 transition hover:text-ink"
              >
                Dismiss
              </button>
            </div>
          )}

          {owedLine && (
            <p className="mt-6 w-full rounded-[2rem] bg-white/70 p-4 text-center text-sm font-bold text-ink shadow-lg shadow-ink/10">
              {owedLine}
            </p>
          )}

          {suggestionsOpen && (
            <SuggestionTray refreshKey={trayVersion} onResolve={resolveTrayProposal} />
          )}

          {resumeOffered && view.phase === 'idle' ? (
            <div className="mt-8 w-full rounded-[2rem] bg-white/70 p-5 text-center shadow-xl shadow-ink/10">
              <p className="text-sm font-bold text-ink">Tour in progress</p>
              <p className="mt-1 text-xs text-inksoft">
                You stepped away recently. Pick it back up, or start fresh.
              </p>
              <div className="mt-4 flex gap-3">
                <button
                  onPointerDown={startOnPointerDown(true)}
                  onClick={startOnKeyboardClick(true)}
                  className="flex-1 rounded-full bg-ink px-4 py-3.5 text-sm font-bold text-cream shadow-lg shadow-ink/20 transition hover:bg-sagedeep"
                >
                  RESUME TOUR
                </button>
                <button
                  onClick={() => setResumeOffered(false)}
                  className="flex-1 rounded-full bg-cream2 px-4 py-3.5 text-sm font-bold text-ink transition hover:bg-sage/25"
                >
                  Start Fresh
                </button>
              </div>
            </div>
          ) : (
            <button
              onPointerDown={startOnPointerDown(false)}
              onClick={startOnKeyboardClick(false)}
              className="mt-8 flex w-full items-center justify-center gap-2 rounded-full bg-ink px-6 py-4 text-lg font-extrabold tracking-wide text-cream shadow-xl shadow-ink/25 transition hover:bg-sagedeep active:scale-[0.99]"
            >
              <Play className="h-6 w-6" /> START TOUR
            </button>
          )}

          {ROUTE_MODE_ENABLED && (
            <div className="mt-4 w-full">
              <button
                type="button"
                onClick={() => setRouteFormOpen(v => !v)}
                className="w-full rounded-full bg-cream2 px-6 py-3.5 text-sm font-bold text-ink transition hover:bg-sage/25"
              >
                {routeFormOpen ? 'Hide route planner' : 'Plan a route instead'}
              </button>
              {routeFormOpen && (
                <div className="mt-3 rounded-[2rem] bg-white/70 p-5 shadow-xl shadow-ink/10">
                  <label className="block text-sm font-bold text-ink" htmlFor="route-dest">
                    Where to?
                  </label>
                  <input
                    id="route-dest"
                    value={routeDest}
                    onChange={e => {
                      setRouteDest(e.target.value);
                      setRouteFailure(null);
                    }}
                    placeholder="e.g. Balboa Park"
                    className="mt-2 w-full rounded-full border-2 border-sage/30 bg-white px-5 py-3 text-base text-ink placeholder:text-inksoft/50 focus:border-sagedeep focus:outline-none"
                  />
                  {savedDestinationsBlock}
                  {saveDestinationOffer}
                  {/* Tone suggestion (Nov 7, 2026): the Mood
                      select is GONE from this form too — tone
                      is suggested at the seam menu after the
                      cast is fetched, never picked blind. */}
                  {/* Audience coloring (Nov 5, 2026): the same
                      rating selector as the stepped form —
                      per-build, default Standard. */}
                  <RiderChips
                    state={riderState}
                    selectedId={riderPreset.id}
                    disabled={profilePaused}
                    onSelect={selectRiderPreset}
                    onCustom={() => setRiderEditorOpen(true)}
                  />
                  {riderPreset.occupants === 'kids' && <KidsCoListeningNote />}
                  <label className="mt-4 block text-sm font-bold text-ink" htmlFor="route-audience">
                    Audience (optional)
                  </label>
                  <select
                    id="route-audience"
                    value={routeAudience}
                    onChange={e => setRouteAudience(e.target.value as RouteAudience)}
                    className="mt-2 w-full rounded-full border-2 border-sage/30 bg-white px-5 py-3 text-base text-ink focus:border-sagedeep focus:outline-none"
                  >
                    <option value="standard">Standard — the full story</option>
                    <option value="family">Family — the G-rated telling</option>
                    <option value="unfiltered">Unfiltered — the unfiltered telling</option>
                  </select>
                  {/* Thread menu (Nov 5, 2026): the blind
                      topic chips are gone from this form too —
                      the theme is chosen from the menu after
                      the cast is fetched, never blind. */}
                  <button
                    type="button"
                    onClick={() =>
                      routePicker ? confirmRoutePick() : seamPicker ? confirmSeamPick() : void buildRoute()
                    }
                    disabled={routeBuilding && !routePicker && !seamPicker}
                    className="mt-5 w-full rounded-full bg-ink px-4 py-3.5 text-sm font-bold text-cream shadow-lg shadow-ink/20 transition hover:bg-sagedeep disabled:opacity-50"
                  >
                    {routePicker
                      ? 'Build on this road'
                      : seamPicker
                        ? (seamPicker.candidates.length > 0 ? 'Build with this thread' : 'Build with this tone')
                        : routeBuilding
                          ? 'Building…'
                          : 'Build my route'}
                  </button>
                  {routeDestChangeBlock}
                  {routeStatus && <p className="mt-3 text-center text-xs leading-relaxed text-inksoft">{routeStatus}</p>}
                  {routePickerBlock}
                  {seamPickerBlock}
                  {routeFailureBlock}
                  <p className="mt-2 text-center text-[11px] text-inksoft">
                    One route, composed at departure from stories you haven’t heard — no re-planning mid-drive.
                  </p>
                </div>
              )}
            </div>
          )}

          {!isStandalone && (
            <div className="mt-6 w-full rounded-[2rem] bg-white/70 p-5 shadow-lg shadow-ink/10">
              <p className="text-sm font-bold text-ink">Add Miles to your home screen</p>
              <p className="mt-1 text-xs leading-relaxed text-inksoft">
                On iPhone: tap Share, then &ldquo;Add to Home Screen.&rdquo; On Android: use the
                browser menu&rsquo;s &ldquo;Install app.&rdquo; Best first run: stay in this
                browser tab so the location prompt behaves.
              </p>
            </div>
          )}

          <SyntheticVoiceDisclosure className="mt-auto pt-8" />
          <SourcesAndCredits />
          <LegalLinks />
          <button
            type="button"
            onClick={() => setProfilePanel('miles')}
            className="py-1 text-center text-xs font-bold text-inksoft underline underline-offset-2"
          >
            Your Miles — what Miles knows about you
          </button>
        </main>
        {profilePanel === 'seed' && <SeedCard onDone={() => setProfilePanel('none')} />}
        {riderEditorOpen && (
          <RiderPresetEditor
            state={riderState}
            onState={next => {
              setRiderState(next);
              if (!next.presets.some(p => p.id === riderPresetId)) {
                selectRiderPreset(defaultRiderPreset(next));
              }
            }}
            onClose={() => setRiderEditorOpen(false)}
          />
        )}
        {profilePanel === 'miles' && (
          <YourMilesScreen
            onClose={() => setProfilePanel('none')}
            onHistoryCleared={() => engineRef.current?.forgetCrossDayHeard()}
          />
        )}
      </div>
    );
  }

  // ------------------------------------------------------------ route tour
  // Route in-tour screen (v16.1): face-only, exactly like freeform
  // — Miles's face plus ONE minimal transport bar. No mode control
  // (the mode was declared pre-tour and never changes mid-drive),
  // no now-playing card, no route map, no summary screen. The
  // 'Miles owes you' tease lands on the landing as one line.
  // Phase 2 adds ONE thing, Passenger/Walking rides only: an Ask
  // pill in the bar opening the question sheet. Driving route
  // tours render exactly the phase-1 screen. Manifest
  // (differentiator 3): before the Start tour tap the screen
  // is the episode card instead of the bar — the face above it,
  // the card under it, nothing scrolling.
  if (routeActive && routeRunner) {
    const rView = routeView;
    // Composer v3 (commit D): the manifest card's primary
    // button is honest about preparation — disabled under the
    // recording-stage label until the runner's OPENING has
    // settled (render-ahead pipeline, Nov 4, 2026: the rest
    // of the episode records ahead of the listener), then
    // enabled 'Start tour'.
    const startBtn = routeStartButtonState(rView ?? { narrationReady: false });
    // Transport buttons (Nov 30, 2026): a guard pause the
    // listener did not choose offers Pause AND Resume as
    // distinct actions — Pause stacks a listener pause on the
    // guard, Resume is the deliberate override. A listener
    // pause offers Resume alone; a running tour, Pause alone.
    const routeTransport = routeTransportButtons({
      userPaused: Boolean(rView?.userPaused),
      guardPaused: Boolean(rView?.guardPaused),
    });
    return (
      <div
        className="miles-app-bg relative flex min-h-full flex-col bg-cream text-ink"
        onPointerDown={() => routeRunner.noteGesture()}
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="leo-float absolute -top-24 right-0 h-72 w-72 rounded-full bg-sage/25 blur-3xl" />
          <div className="leo-float-slow absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-amber-200/40 blur-3xl" />
        </div>
        <main className="safe-top safe-bottom relative flex flex-1 flex-col items-center px-5">
          <div className="flex w-full flex-1 flex-col items-center justify-end">
            <MilesFigure
              pose={rView?.qaPhase === 'generating' ? 'thinking' : rView?.nowPlaying ? 'speaking' : 'idle'}
              large
              tour
            />
          </div>
          <div className="w-full max-w-xl pb-1" onPointerDown={e => e.stopPropagation()}>
            {rView?.phase === 'ready' && routeManifest && (
              // The manifest (differentiator 3): the episode card,
              // shown before the first sound — title, runtime,
              // story count with the new-to-you count, the thread
              // line when the plan has one, and the closing story.
              // Start tour is the play gesture: it begins the
              // staged runner and re-primes its audio on the tap.
              // Until the opening has settled the button sits
              // disabled under the recording-stage label — the
              // card is up while the opening records, and says
              // which phase it's in (composer v3, commit D;
              // stage labels + opening settle Nov 4).
              <div className="mb-2 rounded-[2rem] bg-white/80 p-5 shadow-xl shadow-ink/15 backdrop-blur">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-sagedeep">Your episode</p>
                <h2 className="mt-1 text-xl font-black leading-tight">{routeManifest.title}</h2>
                <p className="mt-2 text-sm font-semibold text-ink/70">{routeManifest.runtimeLine}</p>
                <p className="text-sm font-semibold text-ink/70">
                  {routeManifest.storyCount} {routeManifest.storyCount === 1 ? 'story' : 'stories'} ·{' '}
                  {routeManifest.newCount} you’ve never heard
                </p>
                {routeManifest.threadLine && (
                  <p className="text-sm font-semibold text-ink/70">{routeManifest.threadLine}</p>
                )}
                {routeManifest.closingStoryName && (
                  <p className="text-sm font-semibold text-ink/70">Ends with {routeManifest.closingStoryName}</p>
                )}
                {routeManifest.riderLine && (
                  <p className="text-sm font-semibold text-sagedeep">{routeManifest.riderLine}</p>
                )}
                {(routeManifest.whyLines?.length ?? 0) > 0 && (
                  <div className="miles-scroll mt-1 max-h-28">
                    {routeManifest.whyLines.map((w, i) => (
                      <p key={i} className="text-xs font-semibold text-ink/60">
                        {w.storyName} — {w.why}
                      </p>
                    ))}
                  </div>
                )}
                {episodeProgress && episodeProgress.state === 'rendering' && (
                  <p className="mt-2 text-sm font-semibold text-sagedeep">
                    Recording your route in the background ({episodeProgress.readyPieces} of{' '}
                    {episodeProgress.totalPieces} pieces) — you can lock your phone. Miles will tell
                    you when it’s ready to pre-load.
                  </p>
                )}
                {episodeProgress && episodeProgress.state === 'ready' && (
                  <p className="mt-2 text-sm font-semibold text-sagedeep">
                    Recorded and ready — every piece is rendered.
                  </p>
                )}
                {episodeProgress && pushUi === 'default' && (
                  <button
                    type="button"
                    onClick={() => requestRoutePush('manifest')}
                    className="mt-3 w-full rounded-full bg-cream2 px-4 py-2.5 text-sm font-bold text-ink transition hover:bg-sage/25"
                  >
                    Notify me when my route is ready
                  </button>
                )}
                {episodeProgress && pushUi === 'needs-install' && (
                  <p className="mt-2 text-xs font-semibold text-inksoft">
                    To get the ready notification, add Miles to your Home Screen and open it from
                    there — Apple only allows notifications for the installed app.
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (episodeRef.current) void markEpisodeDriven(episodeRef.current.id);
                    routeRunner.beginStaged();
                  }}
                  disabled={startBtn.disabled}
                  aria-label={startBtn.label}
                  className="mt-4 flex w-full items-center justify-center gap-2 rounded-full bg-ink px-5 py-3.5 text-base font-bold text-cream shadow-md shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99] disabled:opacity-60"
                >
                  <Play className="h-5 w-5" />
                  {startBtn.label}
                </button>
                <button
                  type="button"
                  onClick={endRoute}
                  aria-label="End route"
                  className="mt-1 w-full py-1.5 text-center text-sm font-bold text-ink/50 transition hover:text-ink"
                >
                  Not now
                </button>
              </div>
            )}
            {rView?.awaitingGesture && (
              // Tap-to-hear (Nov 3, 2026): the first play was
              // refused and the latch is unearned — the tour is
              // HELD, not speaking, and says so. The tap is the
              // gesture retry: item 1 rides it as the prime
              // carrier. (Any tap anywhere also retries via the
              // document net; this is the labeled, findable path.)
              <button
                type="button"
                onClick={() => routeRunner.bannerTap()}
                aria-label="Tap to hear Miles"
                className="mb-2 flex w-full items-center justify-center gap-2 rounded-full bg-sagedeep px-5 py-3.5 text-base font-bold text-cream shadow-xl shadow-ink/20 transition active:scale-[0.99]"
              >
                <Volume2 className="h-5 w-5" />
                Tap to hear Miles
              </button>
            )}
            {askOpen && askPillAvailable && (
              <div className="mb-2 rounded-[2rem] bg-white/80 p-4 shadow-xl shadow-ink/15 backdrop-blur">
                {suggestionsOpen && rView && (
                  <SuggestionPanel
                    suggestion={rView.suggestion}
                    onAsk={submitRouteSuggestionAsk}
                    onResolve={resolveRouteSuggestion}
                  />
                )}
                {qaOpen && (
                  // The in-tour question form (phase 2): RETIRED
                  // behind the QA park (Dec 3, 2026) — qaGateOpen
                  // is closed while inTourQaPark stands, so this
                  // never mounts in the shipped app; the seat
                  // door (the "Ask Miles" pill) is the question
                  // surface now. Kept mounted behind the gate so
                  // un-parking is the one flag flip, nothing more.
                  <QuestionForm
                    question={question}
                    qaLocked={
                      (rView?.qaPhase ?? 'idle') !== 'idle' ||
                      (rView?.suggestion.phase ?? 'idle') !== 'idle' ||
                      !!rView?.suggestion.pending
                    }
                    qaPhase={rView?.qaPhase ?? 'idle'}
                    onQuestionChange={setQuestion}
                    onFocusChange={setQuestionFocused}
                    onSubmit={submitRouteQuestion}
                  />
                )}
              </div>
            )}
            {rView?.phase !== 'ready' && (
            // Transport cluster (lane C, Nov 6, 2026): the row
            // WRAPS at phone widths. Four labeled pills
            // (Pause + Ask + Ambience + End route ≈ 450 px of
            // intrinsic width) cannot fit a ~300 px bar, and
            // the old single row overflowed — controls were
            // cut off mid-tour. Now the cluster takes a second
            // row instead (Pause grows on row one; the rest
            // follow in order), labels never break mid-word,
            // and the radius softens from full pill to match
            // the two-row shape. Same controls, same actions.
            <div className="flex flex-wrap items-center gap-2 rounded-[1.75rem] bg-white/75 p-2 shadow-xl shadow-ink/15 backdrop-blur">
              {routeTransport.map(action =>
                action === 'pause' ? (
                  <button
                    key="pause"
                    type="button"
                    onClick={() => routeRunner.pauseByUser()}
                    aria-label="Pause route"
                    className="flex min-w-[7rem] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-ink px-4 py-3.5 text-base font-bold text-cream shadow-md shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99]"
                  >
                    <Pause className="h-5 w-5" />
                    Pause
                  </button>
                ) : (
                  <button
                    key="resume"
                    type="button"
                    onClick={() => routeRunner.resumeByUser()}
                    aria-label="Resume route"
                    className="flex min-w-[7rem] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-ink px-4 py-3.5 text-base font-bold text-cream shadow-md shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99]"
                  >
                    <Play className="h-5 w-5" />
                    Resume
                  </button>
                ),
              )}
              {askPillAvailable && (
                <button
                  type="button"
                  onClick={() => setAskOpen(v => !v)}
                  aria-label="Ask Miles a question"
                  aria-expanded={askOpen}
                  className="flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-sage/25 px-4 py-3.5 text-base font-bold text-ink transition hover:bg-sage/40 active:scale-[0.99]"
                >
                  <MessageCircle className="h-5 w-5" />
                  Ask
                </button>
              )}
              {seatDoorAvailable && (
                // The seat door (Dec 3, 2026): the tour pauses
                // and the Ask Miles seat opens over it. This
                // pill — not the retired in-tour form — is how
                // a Passenger/Walking ride asks questions now.
                <button
                  type="button"
                  onClick={openSeatFromRoute}
                  aria-label="Ask Miles — open the Ask Miles seat"
                  className="flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-sage/25 px-4 py-3.5 text-base font-bold text-ink transition hover:bg-sage/40 active:scale-[0.99]"
                >
                  <MessageCircle className="h-5 w-5" />
                  Ask Miles
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const next = !(rView?.bedOn ?? false);
                  routeRunner?.setBedEnabled(next);
                  saveAmbientEnabled(next);
                }}
                aria-label={rView?.bedOn ? 'Turn ambient sound off' : 'Turn ambient sound on'}
                aria-pressed={rView?.bedOn ?? false}
                className={`flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 py-3.5 text-base font-bold transition active:scale-[0.99] ${
                  rView?.bedOn
                    ? 'bg-sage/25 text-ink hover:bg-sage/40'
                    : 'bg-cream2 text-ink/50 hover:bg-sage/25'
                }`}
              >
                <Waves className="h-5 w-5" />
                Ambience
              </button>
              <button
                type="button"
                onClick={endRoute}
                aria-label="End route"
                className="flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-cream2 px-4 py-3.5 text-base font-bold text-ink transition hover:bg-sage/25 active:scale-[0.99]"
              >
                <Square className="h-4 w-4" />
                End route
              </button>
            </div>
            )}
          </div>
        </main>
      </div>
    );
  }

  // ------------------------------------------------------------ tour
  // In-tour screen (Erik, Nov 2, 2026 — liability ruling, amended
  // by Erik ~11:55 the same day): while a tour is RUNNING the
  // screen is Miles's face plus ONE minimal visible transport bar
  // docked at the bottom — a Pause/Resume toggle and an End Tour
  // button, labels and all. Nothing else from the old chrome
  // returns: no header, clock, now-playing, Up next, cards, or
  // diagnostics. Every background system (GPS, selection and
  // playback, the filler / bridge / hosted lanes, wake lock,
  // telemetry and diagnostics state) keeps running exactly as
  // before. The pre-tour landing above is untouched, the audio
  // unlock still rides the START tap, the tap-anywhere surface
  // (onTourTap) still works as a backup, and OS Media Session
  // controls still work. Phase 2 (Nov 3, 2026): Passenger/Walking
  // rides add an Ask pill in the bar + the question sheet (the
  // mode gate above); Driving rides render exactly this screen
  // as it stood under the suspension — face + transport bar.
  return (
    <div
      className="miles-app-bg relative flex min-h-full flex-col bg-cream text-ink"
      onPointerDown={onTourTap}
    >
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="leo-float absolute -top-24 right-0 h-72 w-72 rounded-full bg-sage/25 blur-3xl" />
        <div className="leo-float-slow absolute -bottom-24 -left-24 h-72 w-72 rounded-full bg-amber-200/40 blur-3xl" />
      </div>

      <main className="safe-top safe-bottom relative flex flex-1 flex-col items-center px-5">
        <div className="flex w-full flex-1 flex-col items-center justify-end">
          <MilesFigure pose={pose} large tour />
        </div>

        {/* Visible transport bar. The bar swallows its own
            pointerdowns so a button press doesn't also fire the
            tap-anywhere backup behind it — the buttons are real
            gestures, and their handlers prime/resume the audio
            latch themselves, exactly as the old banners did. The
            safe-area padding lives on <main> (.safe-bottom), so
            the bar clears the home indicator. */}
        <div className="w-full max-w-xl pb-1" onPointerDown={e => e.stopPropagation()}>
          {askOpen && askPillAvailable && (
            <div className="mb-2 rounded-[2rem] bg-white/80 p-4 shadow-xl shadow-ink/15 backdrop-blur">
              {suggestionsOpen && (
                <SuggestionPanel
                  suggestion={view.suggestion}
                  onAsk={submitSuggestionAsk}
                  onResolve={resolveSuggestion}
                />
              )}
              {qaOpen && (
                // The in-tour question form: RETIRED behind the
                // QA park (Dec 3, 2026) — see the route sheet's
                // note; the seat door is the question surface.
                <QuestionForm
                  question={question}
                  qaLocked={view.qaLocked}
                  qaPhase={view.qaPhase}
                  onQuestionChange={setQuestion}
                  onFocusChange={setQuestionFocused}
                  onSubmit={submitQuestion}
                />
              )}
            </div>
          )}
          {/* Same wrapping cluster as the route bar (lane C):
              the shared pattern wraps instead of overflowing
              at phone widths, so neither tour's controls are
              ever cut off. */}
          <div className="flex flex-wrap items-center gap-2 rounded-[1.75rem] bg-white/75 p-2 shadow-xl shadow-ink/15 backdrop-blur">
            <button
              type="button"
              onClick={onTransportPrimary}
              aria-label={transportNeedsResume ? 'Resume tour' : 'Pause tour'}
              className="flex min-w-[7rem] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-ink px-4 py-3.5 text-base font-bold text-cream shadow-md shadow-ink/20 transition hover:bg-sagedeep active:scale-[0.99]"
            >
              {transportNeedsResume ? <Play className="h-5 w-5" /> : <Pause className="h-5 w-5" />}
              {transportNeedsResume ? 'Resume' : 'Pause'}
            </button>
            {askPillAvailable && (
              <button
                type="button"
                onClick={() => setAskOpen(v => !v)}
                aria-label="Ask Miles a question"
                aria-expanded={askOpen}
                className="flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-sage/25 px-4 py-3.5 text-base font-bold text-ink transition hover:bg-sage/40 active:scale-[0.99]"
              >
                <MessageCircle className="h-5 w-5" />
                Ask
              </button>
            )}
            {seatDoorAvailable && (
              // The seat door (Dec 3, 2026): the tour pauses
              // and the Ask Miles seat opens over it. This
              // pill — not the retired in-tour form — is how
              // a Passenger/Walking ride asks questions now.
              <button
                type="button"
                onClick={openSeatFromFreeform}
                aria-label="Ask Miles — open the Ask Miles seat"
                className="flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-sage/25 px-4 py-3.5 text-base font-bold text-ink transition hover:bg-sage/40 active:scale-[0.99]"
              >
                <MessageCircle className="h-5 w-5" />
                Ask Miles
              </button>
            )}
            <button
              type="button"
              onClick={endFreeform}
              aria-label="End tour"
              className="flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-cream2 px-4 py-3.5 text-base font-bold text-ink transition hover:bg-sage/25 active:scale-[0.99]"
            >
              <Square className="h-4 w-4" />
              End tour
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
