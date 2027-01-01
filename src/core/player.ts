// The Player — the fresh shell's only audio writer.
//
// Owns the one shared audio element (spec P1), the unlock latch and
// its proofs (P5–P10), the hold discipline (P2–P4), the audible queue
// (promised lines + the single location-story waiting slot, §3), the
// playback attempt economy (P12, E1–E3 hooks), and settle-exactly-once
// for every audible item (O5, §8 terminal records).
//
// The Player is environment-free: the element, the clock, audio
// resolution, and telemetry arrive as injected ports, so the bench
// harness drives the identical code the phone runs.

export interface Clock {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
  setInterval(fn: () => void, ms: number): unknown;
  clearInterval(id: unknown): void;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: id => clearTimeout(id as ReturnType<typeof setTimeout>),
  setInterval: (fn, ms) => setInterval(fn, ms),
  clearInterval: id => clearInterval(id as ReturnType<typeof setInterval>),
};

/** The element, abstracted. The browser adapter is at the bottom of this file. */
export interface AudioPort {
  load(src: string | null): void;
  play(): Promise<void>;
  pause(): void;
  seekBy(sec: number): void;
  /** Absolute seek (Slice 9.5): position the loaded media at sec — the offset-playback seam. */
  seekTo(sec: number): void;
  /**
   * Playback rate for the loaded media (Dec 7, 2026 — the
   * tempo lever): the browser adapter sets the element's
   * playbackRate with pitch preservation on, so a rate is a
   * pace, never a pitch. The Player calls this at every item
   * load with the item's own rate (1 for everything but a
   * tempo-assigned shelf telling, and for those only when
   * the tempo park is lifted — see core/tellingTags).
   */
  setRate(rate: number): void;
  timeSec(): number;
  setEndedHandler(cb: (() => void) | null): void;
  setErrorHandler(cb: (() => void) | null): void;
  /**
   * The element's ACTUAL state, read fresh at call time
   * (return-path reconciliation, Nov 30, 2026): whether the
   * element is paused, whether it has ended, and whether it
   * still holds a source. The player's believed state is its
   * own bookkeeping; after the platform has had the page
   * (backgrounding, screen lock, a discarded media resource)
   * the two can diverge, and this is the only honest witness.
   */
  elementState(): { paused: boolean; ended: boolean; hasSource: boolean };
}

export type ItemKind =
  | 'greeting'
  | 'opener'
  | 'story'
  | 'answer'
  | 'bridge'
  | 'filler'
  | 'commentary'
  | 'silence';

export type AudioSource =
  | { kind: 'url'; url: string }
  | { kind: 'synth'; text: string };

export interface SettleRecord {
  sounded: boolean;
  completed: boolean;
  soundedMs: number;
  failKind: 'blocked' | 'error' | 'synthesis' | 'none';
  /** True when the item ended by exhausting its attempt cap. */
  exhausted: boolean;
  /** Set when the engine drops the item before any playback (queue-level terminal). */
  dropReason: string | null;
  skipped: boolean;
}

export interface AudibleItem {
  id: string;
  kind: ItemKind;
  label: string;
  source: AudioSource;
  /** Known or estimated duration, seconds (freshness math, stall timing). */
  durationSec: number;
  attempts: number;
  settled: boolean;
  /** §8 commitment: a location story is committed when it takes the waiting slot (or the element). Only committed stories file story_played → story_playback/story_dropped. */
  committed?: boolean;
  /** Silent settle: coverage bookkeeping only, no §8 terminal events (an uncommitted item the engine withdraws, e.g. into the prefetch buffer). */
  silent?: boolean;
  onSettle: (rec: SettleRecord) => void;
  /** F3 proof items may attempt while the latch is unearned; all others hold. */
  proof?: boolean;
  /** Tier-1 story (Q4) / reserved WELCOME (O8): displacement protection (Q6). */
  tier1?: boolean;
  reserved?: boolean;
  /**
   * A mid-tour WELCOME (Nov 1): reserved against ordinary
   * displacement like any welcome, but DEFERRABLE by a Tier-1
   * newcomer — the player withdraws it silently (no drop record,
   * no §8 terminal) and the engine re-arms it as still owed via
   * onDeferred. Only the waiting slot is ever involved; the
   * playing story is never cut, deferred, or displaced.
   */
  deferrable?: boolean;
  /** Set by the player when it defers this item (see offerStory). */
  deferred?: boolean;
  /**
   * Pass-by framing (Nov 5): a converted live WELCOME (the
   * Tour's measured-exit conversion) — its telling names a
   * place the driver has already passed, in past tense, so
   * distance from its anchor no longer falsifies it. Absent
   * for every ordinary telling.
   */
  framing?: 'passby';
  /**
   * The micro-hello (Dec 8, 2026): a one-sentence templated
   * situating line (microHello.ts) serving as a WELCOME —
   * the forced first intro's bottom rung, or the floor's
   * dequeue rescue in pass-by framing. It carries no anchor
   * and no tale: the judge's welcome arms cannot stale it
   * (it repeats nothing but the greeting), and its own
   * settle never re-fires the rescue that built it.
   */
  microHello?: boolean;
  // Story-carried fields (kind === 'story'); ignored otherwise.
  subject?: string;
  angleOf?: string;
  /** Bank-time write-back row angle for generated tellings; not a shelf angle. */
  writebackAngle?: string;
  /**
   * The FULL telling's duration when this item serves a short-cut
   * version of the same story (Dec 7, 2026): judgeStory's age bound
   * prices the subject's ground window — the full telling's span —
   * never the served version's own shorter length, so a cut is not
   * killed by a bound its full telling would have survived.
   * Absent when the item IS the full telling (its own durationSec
   * is the family's).
   */
  fullDurationSec?: number;
  /**
   * This item IS a sound-start re-judgment conversion (Dec 7,
   * 2026): it was built by convertLatePointStory as the short
   * cut of a telling judgeStory turned away as materially
   * late. The late-point arm does not judge it again — the
   * re-judgment already happened, the conversion is its
   * sentence, and the arm's fixed reach is the conversion's
   * own trigger condition, so re-judging would make every
   * conversion unsoundable. Every other arm still judges it.
   */
  lateConverted?: boolean;
  /**
   * Playback rate this item sounds at (Dec 7, 2026 — the
   * tempo lever): stamped by the engine at construction from
   * the telling's assigned register (core/tellingTags) for
   * shelf tellings only; absent = natural rate. The Player
   * applies it to the element at load (pitch preserved), and
   * the engine's priced consumers divide the item's
   * durationSec by it — durationSec itself always stays the
   * file's own estimated span, so the rate is the single
   * place tempo lives. While the tempo park stands, every
   * stamp is exactly 1 and nothing in the app can hear it.
   */
  playbackRate?: number;
  storySource?: string;
  anchor?: { lat: number; lng: number } | null;
  /**
   * Entry-fix anchor (Nov 7): for a live WELCOME, the driver's
   * position at the fix where its area was resolved — the area
   * NAME is sampled at that entry moment, while `anchor` is
   * sampled at generation time. The pair (filed as entry_lat /
   * entry_lng beside subject_lat / subject_lng) makes pass-by
   * geometry directly measurable instead of reconstructed. Live
   * welcomes only; absent on every other item.
   */
  entryAnchor?: { lat: number; lng: number } | null;
  regionAnchored?: boolean;
  corridorSegmentId?: string | null;
  segmentExit?: { lat: number; lng: number } | null;
  generatedAt?: number;
  text?: string | null;
  /**
   * Tale identity (Dec 2, 2026, tale lockout): the registry tale
   * this telling carries, when it carries one — stamped from the
   * registry for shelf rows, or identified from the text for live
   * tellings. At settle (sounded) the Tour locks the tale for the
   * rest of the tour in every lane. Absent/null for singleton
   * tales and non-story items.
   */
  taleId?: string | null;
  // Engine-filled telemetry stamps (P1 salvage); the Player ignores them.
  /** Lead fact captured at live generation (P3: the thread feed). */
  signatureFact?: string | null;
  /** Live text-generation duration for this story, ms (null for shelf/cache serves). */
  fetchMs?: number | null;
  /** Synthesis duration when this item's audio was minted, ms. */
  synthMs?: number | null;
  /** True when this item's audio resolved from the on-device cache. */
  audioCacheHit?: boolean | null;
  // Opener clip identity (P1: the opener_clip settle record).
  openerClipId?: string;
  openerLengthClass?: string;
  // Intro-form identity (Nov 11, 2026): which opener FORM this item
  // serves, the greeting axis it followed, and the degrade rung that
  // produced it (null = the form served as picked). Filed on the
  // opener_clip record by the engine.
  introForm?: string;
  greetingAxis?: string;
  fallbackRung?: string | null;
  /**
   * Offset playback (v16.2 Slice 9.5, Nov 18, 2026): sound only
   * this range of the item's source file — the duo split's two
   * halves of one shelf story. startSec seeks at load; endSec
   * ends the item there (the range-end poller settles it
   * exactly as the element's own ended event would). The
   * source bytes are never altered — the same file, a chosen
   * window. Absent = the whole file, as always.
   */
  playRange?: { startSec: number; endSec?: number };
  // Planned silence (Nov 11, 2026): kind === 'silence' items carry
  // the named seam they were seated at ('post-climax',
  // 'post-memorial', 'corridor', 'post-story') for the
  // planned_silence telemetry record. The item occupies the slot
  // for durationSec and settles sounded on a timer — no audio is
  // loaded, and the stall hook never fires over it.
  silenceSeam?: string;
}

/**
 * Return-path reconciliation outcome (Nov 30, 2026): the
 * divergence found between the player's believed state and the
 * element's actual state, and the recovery that ran. The engine
 * files it as playback_reconciled_return telemetry.
 */
export interface ReconcileReport {
  kind: 'element-paused' | 'element-ended' | 'element-no-source';
  action: 'resumed-in-place' | 'redriven' | 'reprimed' | 'escalated';
  recovered: boolean;
}

export type LatchState = 'unearned' | 'earned' | 'lost';
export type LatchSource = 'prime' | 'playback-proof' | 'gesture-retry';

export interface PlayerHooks {
  /** Resolve an item's audio source to a playable URL. May throw (synthesis failure). */
  resolveUrl(item: AudibleItem): Promise<string>;
  /** Stall-phrase cover for a story whose audio is slow (S12); null = no cover available. */
  stallSource(): { url: string; durationSec: number } | null;
  /** Telemetry sink (spec §8): prime_attempt is emitted by the Player itself. */
  emit(type: string, payload: Record<string, unknown>): void;
  /** First latch of the tour (unlock_latched is the engine's to file, with tour timing). */
  onFirstLatch(source: LatchSource): void;
  /** A prime-carrier item's play attempt was refused; the engine runs the fallback prime (O3/P7). */
  onPrimeCarrierFailed(blocked: boolean): void;
  onLatchLost(): void;
  onLatchRestored(): void;
  /** 3 consecutive playback failures (E3): the engine enters storm economy. */
  onFailureStreak(): void;
  /** Current attempt cap: 3 normally, 1 in storm economy (E1/E3). */
  attemptCap(): number;
  /** Engine's freshness judgment at story dequeue (Q8–Q11). */
  judgeStory(item: AudibleItem): { ok: true } | { ok: false; reason: string };
  /** Engine's displacement ruling (Q4/Q6). */
  mayDisplace(waiter: AudibleItem, newcomer: AudibleItem, kind: 'priority' | 'fresher'): boolean;
  /** Engine's deferral ruling (Nov 1): may a Tier-1 newcomer defer this waiter (a deferrable WELCOME) — withdrawing it silently, still owed — instead of displacing it or queueing behind it? */
  mayDefer(waiter: AudibleItem, newcomer: AudibleItem): boolean;
  /** A deferrable waiter was withdrawn for a Tier-1 newcomer (its silent settle follows): the engine re-arms whatever the item was owed as. */
  onDeferred(item: AudibleItem): void;
  /** The waiting slot emptied and nothing is pending: a serve cycle may refill it (S2). */
  onSlotEmpty(): void;
  /**
   * Corridor-pending promotion (Nov 15, 2026): consulted at
   * every slot refill BEFORE the Tier-1 pending lane — the
   * engine's retained at-speed corridor item claims the empty
   * slot ahead of uncommitted Tier-1 pendings when its
   * perishability checks still pass (the engine drops it
   * engine-side when they don't). Returns the item to slot —
   * the player commits it as it takes the slot, exactly like a
   * pending Tier-1 — or null to fall through to the pending
   * lane. Optional: route mode never installs it, so its refill
   * order is untouched.
   */
  priorityRefillItem?: () => AudibleItem | null;
  /** A location story has been committed (§8 story_played): it took the waiting slot or the element. Fires exactly once per committed story. */
  onStoryCommitted(item: AudibleItem): void;
  /** An item's sound has actually started (its play() resolved). */
  onSoundStart(item: AudibleItem): void;
  /** A location story entered the waiting slot: the engine may presynthesize it (S11). */
  onWaiting(item: AudibleItem): void;
  /** An item has been taken as current and its playback drive has begun. */
  onCommit(item: AudibleItem): void;
  /** Any state change the UI cares about. */
  onState(): void;
  /**
   * Inter-item gap override (route runner's produced breath,
   * composer v3.1 commit D): consulted at each settle with
   * the promised FIFO's head (null when empty) for the delay
   * before the pump takes it. Absent → the standing GAP_MS.
   * Freeform never sets it, so its spacing is exactly as
   * before; the route runner returns its breath only for a
   * back-to-back sounded plan-item transition and GAP_MS
   * otherwise (pauses, window waits and the closeout boundary
   * keep the standing timing).
   */
  interItemGapMs?: (next: AudibleItem | null) => number;
}

export const GAP_MS = 600;
const RETRY_MS = 1200;
const STALL_AFTER_MS = 4000;
/**
 * A play() promise that neither resolves nor rejects within this
 * window is treated as a failed attempt (P5's hung prime): the
 * attempt loop moves on, and the generation guard makes the orphaned
 * promise's late settlement harmless. Sized well above any slow
 * start (T8a's 20 s delay) and well under the 180 s opening gate.
 */
const PLAY_WATCHDOG_MS = 45_000;
const BLOCKED_BURST_WINDOW_MS = 10_000;
const PROBE_MS = 20_000;
const HELD_BANNER_MS = 3000;
/** A synthesis/resolve that has not returned in this window counts as a failed resolve (the stall lesson: hung requests must settle). */
const RESOLVE_WATCHDOG_MS = 45_000;
/** After sound starts, an item that neither ends nor errors within its expected duration plus this slack is force-failed — a stalled stream must not wedge the player. */
const PROGRESS_SLACK_MS = 45_000;

/** The real-sample fallback prime (O3): ~200 ms of 220 Hz at ≈ −58 dB, as a blob URL. */
export function makePrimeUrl(): string {
  const sampleRate = 8000;
  const frames = Math.floor(sampleRate * 0.2);
  const pcm = new Int16Array(frames);
  for (let i = 0; i < frames; i++) {
    pcm[i] = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 40);
  }
  const buffer = new ArrayBuffer(44 + frames * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + frames * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, frames * 2, true);
  for (let i = 0; i < frames; i++) view.setInt16(44 + i * 2, pcm[i], true);
  return URL.createObjectURL(new Blob([buffer], { type: 'audio/wav' }));
}

let itemSeq = 0;
export function nextItemId(prefix: string): string {
  itemSeq += 1;
  return `${prefix}-${itemSeq}`;
}

export class Player {
  private audio: AudioPort;
  private clock: Clock;
  private hooks: PlayerHooks;

  current: AudibleItem | null = null;
  promised: AudibleItem[] = [];
  waitingStory: AudibleItem | null = null;
  private pendingPriority: AudibleItem[] = [];

  latch: LatchState = 'unearned';
  private latchedOnce = false;

  private primeInFlight: Promise<void> | null = null;
  private primeUrl: string | null = null;
  private failureStreak = 0;
  private blockedAt: number[] = [];
  private lossDeclared = false;
  private probeTimer: unknown = null;
  private gapTimer: unknown = null;
  /** True only while a settle callback runs (see settleItem / kickPump). */
  private settling = false;
  private retryTimer: unknown = null;
  private driveGen = 0;
  private stallUsedFor = new Set<string>();
  // Planned silence (Nov 11, 2026): the current silence item's
  // timer + bookkeeping. The beat is wall-clock on the injected
  // clock; a listener pause suspends it (remaining time is kept),
  // skip/teardown clear it and settle through the normal paths.
  private silenceTimer: unknown = null;
  private silenceEndsAt = 0;
  private silenceRemainingMs = 0;
  /** True while the fallback sample prime owns the element: element-level ended/error events belong to the prime, never to a resting current item. */
  private primeActive = false;
  private progressTimer: unknown = null;
  private progressFor: string | null = null;
  // Offset playback (Slice 9.5): the current item's range-end
  // poller. Media-time based (it reads the element's own
  // position), so a listener pause — which freezes media time
  // — suspends it for free; it exists only while a ranged item
  // sounds and dies with its settle.
  private rangeTimer: unknown = null;
  private rangeFor: string | null = null;
  private soundStartAt: number | null = null;
  private userPaused = false;
  private heldSince: number | null = null;
  private tornDown = false;

  constructor(audio: AudioPort, clock: Clock, hooks: PlayerHooks) {
    this.audio = audio;
    this.clock = clock;
    this.hooks = hooks;
    this.audio.setEndedHandler(() => this.handleEnded());
    this.audio.setErrorHandler(() => this.handleElementError());
  }

  // ---------------------------------------------------------- state views

  /**
   * Hold (P3/P4, §9's one admission rule): while the latch is unearned
   * or lost, no audible item attempts, is swept, or is displaced —
   * the only exceptions are the designated prime carrier (P2) and an
   * F3 proof pair, which attempt precisely to earn the latch.
   */
  holdActive(): boolean {
    return this.latch !== 'earned';
  }

  isPlaying(): boolean {
    return this.current !== null && this.soundStartAt !== null;
  }

  hasHeldMaterial(): boolean {
    return this.current !== null || this.promised.length > 0 || this.waitingStory !== null;
  }

  heldBannerDue(): boolean {
    return (
      this.holdActive() &&
      this.hasHeldMaterial() &&
      this.heldSince !== null &&
      this.clock.now() - this.heldSince >= HELD_BANNER_MS
    );
  }

  snapshot() {
    return {
      latch: this.latch,
      hold: this.holdActive(),
      currentLabel: this.current?.label ?? null,
      currentKind: this.current?.kind ?? null,
      promisedCount: this.promised.length,
      waitingLabel: this.waitingStory?.label ?? null,
      bannerDue: this.heldBannerDue(),
      userPaused: this.userPaused,
    };
  }

  // ---------------------------------------------------------- queue intake

  /** Promised lines (greeting/opener/answer/filler pair parts) join the FIFO. */
  enqueuePromised(item: AudibleItem): void {
    if (this.tornDown) {
      // Post-teardown arrivals settle immediately and exactly once
      // (O13 completeness): nothing may lodge in a dead player.
      this.settleItem(item, {
        sounded: false,
        completed: false,
        soundedMs: 0,
        failKind: 'none',
        exhausted: false,
        dropReason: item.kind === 'story' ? 'teardown' : null,
        skipped: false,
      });
      return;
    }
    this.promised.push(item);
    this.markHeldIfNeeded();
    this.kickPump();
    this.hooks.onState();
  }

  /**
   * Head-of-FIFO insert (v16 phase 2): the item plays next, after
   * whatever is current — ahead of everything already promised.
   * Built for a route-tour Q&A answer: the plan's remaining items
   * all sit in the promised FIFO, so a tail-appended answer would
   * play only after the whole plan; the answer belongs between
   * the current item and the next plan item. Same settle
   * discipline as enqueuePromised (a dead player settles the item
   * immediately and exactly once). No existing caller changes.
   */
  enqueueNext(item: AudibleItem): void {
    if (this.tornDown) {
      this.settleItem(item, {
        sounded: false,
        completed: false,
        soundedMs: 0,
        failKind: 'none',
        exhausted: false,
        dropReason: item.kind === 'story' ? 'teardown' : null,
        skipped: false,
      });
      return;
    }
    this.promised.unshift(item);
    this.markHeldIfNeeded();
    this.kickPump();
    this.hooks.onState();
  }

  /**
   * Offer a location story. Returns where it landed:
   * 'slotted' (the one waiting slot), 'pending' (Tier-1 awaiting the
   * slot), or 'buffer' (the engine keeps it as a prefetch candidate).
   *
   * `priorityClass` (Nov 15, 2026): an at-speed corridor offer —
   * the newcomer is judged for displacement as priority-class
   * (the Q6 'priority' ruling, which itself bars reserved and
   * Tier-1 waiters), but it is NOT Tier-1: it never defers a
   * welcome, and when it cannot take the slot it lands 'buffer'
   * for the engine's own retention lane instead of joining
   * pendingPriority. Below the speed line the engine passes no
   * flag and the offer is exactly the historical one.
   */
  offerStory(
    item: AudibleItem,
    tier1: boolean,
    opts?: { priorityClass?: boolean },
  ): 'slotted' | 'pending' | 'buffer' {
    if (this.tornDown) {
      this.settleItem(item, {
        sounded: false,
        completed: false,
        soundedMs: 0,
        failKind: 'none',
        exhausted: false,
        dropReason: 'teardown',
        skipped: false,
      });
      return 'buffer';
    }
    if (!this.waitingStory) {
      this.waitingStory = item;
      this.commitStory(item);
      this.hooks.onWaiting(item);
      this.markHeldIfNeeded();
      this.pump();
      this.hooks.onState();
      return 'slotted';
    }
    if (!tier1 && opts?.priorityClass) {
      // Priority-class displacement (Nov 15, 2026): the Q6
      // 'priority' ruling against an ordinary waiter, nothing
      // more — mayDisplace itself refuses reserved (welcome)
      // and Tier-1 waiters, and the deferral branch below is a
      // Tier-1 newcomer's right, never a corridor item's. A
      // failed ruling lands 'buffer': the engine retains the
      // item in its corridor-pending slot; it does NOT join
      // pendingPriority. ('priority' subsumes 'fresher' here:
      // every bar that refuses priority refuses fresher too,
      // and against an ordinary waiter priority needs no
      // distance or recency proof.)
      if (!this.holdActive() && this.hooks.mayDisplace(this.waitingStory, item, 'priority')) {
        const waiter = this.waitingStory;
        this.waitingStory = item;
        this.commitStory(item);
        this.hooks.onWaiting(item);
        this.settleItem(waiter, this.dropRecord('displaced-priority'));
        this.hooks.onState();
        return 'slotted';
      }
      return 'buffer';
    }
    if (tier1) {
      // Deferral (Nov 1): a deferrable waiter (the mid-tour
      // WELCOME) yields the slot to a Tier-1 newcomer WITHOUT a
      // displacement settle — the welcome is not dropped, not
      // heard, and files no §8 terminal; it stays owed, and the
      // engine re-arms it from onDeferred. The settle below is
      // the silent kind (the tour marks the item's handler path
      // accordingly): coverage bookkeeping only.
      if (
        !this.holdActive() &&
        this.waitingStory.deferrable &&
        this.hooks.mayDefer(this.waitingStory, item)
      ) {
        const waiter = this.waitingStory;
        this.waitingStory = item;
        this.commitStory(item);
        this.hooks.onWaiting(item);
        waiter.deferred = true;
        waiter.silent = true;
        this.hooks.onDeferred(waiter);
        this.settleItem(waiter, {
          sounded: false,
          completed: false,
          soundedMs: 0,
          failKind: 'none',
          exhausted: false,
          dropReason: null,
          skipped: false,
        });
        this.hooks.onState();
        return 'slotted';
      }
      if (!this.holdActive() && this.hooks.mayDisplace(this.waitingStory, item, 'priority')) {
        const waiter = this.waitingStory;
        this.waitingStory = item;
        this.commitStory(item);
        this.hooks.onWaiting(item);
        this.settleItem(waiter, this.dropRecord('displaced-priority'));
        this.hooks.onState();
        return 'slotted';
      }
      // A pending Tier-1 is an unqueued serve candidate (Q4): not
      // committed until it takes the slot at refill.
      this.pendingPriority.push(item);
      this.hooks.onState();
      return 'pending';
    }
    if (!this.holdActive() && this.hooks.mayDisplace(this.waitingStory, item, 'fresher')) {
      const waiter = this.waitingStory;
      this.waitingStory = item;
      this.commitStory(item);
      this.hooks.onWaiting(item);
      this.settleItem(waiter, this.dropRecord('displaced-fresher'));
      this.hooks.onState();
      return 'slotted';
    }
    return 'buffer';
  }

  /** §8 commitment bookkeeping: file story_played's trigger exactly once per story. */
  private commitStory(item: AudibleItem): void {
    if (item.kind !== 'story' || item.committed) return;
    item.committed = true;
    this.hooks.onStoryCommitted(item);
  }

  /**
   * Withdraw an item the engine never committed (e.g. a story that
   * landed 'buffer' and was retained as prefetch text): settles it
   * exactly once through its own handler, silently (the tour marks
   * it `silent` first; uncommitted items file no §8 terminal event).
   */
  abandon(item: AudibleItem): void {
    this.settleItem(item, {
      sounded: false,
      completed: false,
      soundedMs: 0,
      failKind: 'none',
      exhausted: false,
      dropReason: null,
      skipped: false,
    });
  }

  /**
   * Withdraw a WAITING story by subject at the engine's direction
   * (the Q&A welcome discharge, Nov 1 follow-on): the item leaves
   * the waiting slot or the pending-priority queue and settles
   * silently — no drop record, no §8 terminal, never heard — the
   * deferral path's settle discipline, reused. The CURRENT item
   * is never touched: an item that has taken the element is
   * playing, and playing stories are never cut. Returns true
   * when an item withdrew.
   */
  withdrawWaiting(subject: string): boolean {
    const silentSettle = (item: AudibleItem) => {
      item.silent = true;
      this.settleItem(item, {
        sounded: false,
        completed: false,
        soundedMs: 0,
        failKind: 'none',
        exhausted: false,
        dropReason: null,
        skipped: false,
      });
    };
    if (this.waitingStory && this.waitingStory.subject === subject) {
      const item = this.waitingStory;
      this.waitingStory = null;
      silentSettle(item);
      // The slot frees exactly as it does after a dequeue drop:
      // the senior pending Tier-1 refills it (committing as it
      // takes the slot); an unfilled slot is the engine's cue to
      // run a serve cycle.
      this.refillSlotFromPending();
      if (!this.waitingStory) this.hooks.onSlotEmpty();
      this.hooks.onState();
      return true;
    }
    const idx = this.pendingPriority.findIndex(i => i.subject === subject);
    if (idx >= 0) {
      const [item] = this.pendingPriority.splice(idx, 1);
      silentSettle(item);
      this.hooks.onState();
      return true;
    }
    return false;
  }

  // ---------------------------------------------------------- primes & latch (P5–P10)

  /**
   * Attempt a prime carried by an audible item (the GREETING clip at
   * START, or its gesture retry). The item must already be the
   * player's current item (see beginWithItem) or at the promised head;
   * its first play attempt IS the prime attempt.
   */
  primeWithItem(item: AudibleItem, source: 'prime' | 'gesture-retry'): void {
    if (this.primeInFlight) return;
    if (this.current !== null && this.current !== item) {
      // The carrier flag must never attach to an item that is not
      // the element's current writer (P2): fall back to the sample.
      this.attemptSamplePrime(source);
      return;
    }
    const started = this.clock.now();
    const p = (async () => {
      // The item's own drive loop performs the attempt; watch for its
      // first play resolution via the latch bookkeeping below.
      this.primeCarrier = { item, source, started };
      if (this.current !== item) {
        // Pull the item to current without disturbing settle order of others.
        const idx = this.promised.indexOf(item);
        if (idx >= 0) this.promised.splice(idx, 1);
        if (this.current === null) this.current = item;
      }
      this.driveCurrent();
    })();
    this.primeInFlight = p.finally(() => {
      this.primeInFlight = null;
    });
  }

  private primeCarrier: { item: AudibleItem; source: 'prime' | 'gesture-retry'; started: number } | null =
    null;

  /** Attempt the real-sample fallback prime (O3). Coalesces with an in-flight prime (P8). */
  attemptSamplePrime(source: 'prime' | 'gesture-retry'): void {
    if (this.primeInFlight) return;
    if (this.current !== null && this.soundStartAt !== null) return; // something is sounding; latch is proven by it
    // Element isolation (P1/P2): the sample prime must never share
    // the element — or its ended/error handlers — with a resting
    // current item. Park the item unsettled first; it redrives
    // cleanly once the prime settles.
    if (this.current !== null) this.parkCurrent();
    const started = this.clock.now();
    const p = (async () => {
      this.primeActive = true;
      try {
        if (!this.primeUrl) this.primeUrl = makePrimeUrl();
        this.audio.load(this.primeUrl);
        // The prime is a raw sample, not a telling: it sounds
        // at natural rate whatever a prior item left set.
        this.audio.setRate(1);
        await this.audio.play();
        this.hooks.emit('prime_attempt', { source, result: 'resolved', ms: this.clock.now() - started });
        this.noteSoundProof(source);
      } catch (err) {
        this.hooks.emit('prime_attempt', { source, result: 'rejected', ms: this.clock.now() - started });
        if (isBlockedError(err)) this.noteBlocked();
      } finally {
        this.primeActive = false;
        if (this.current === null) this.audio.load(null);
        // Whatever was parked (or held behind the prime) drives now:
        // on a proof this flushes the opening in order (O11); on a
        // refusal the hold simply keeps it parked.
        this.retryDrive();
      }
    })();
    this.primeInFlight = p.finally(() => {
      this.primeInFlight = null;
    });
  }

  /** Every in-tour gesture is a re-prime opportunity (P8). */
  noteGesture(heldFirstSound: AudibleItem | null): void {
    if (this.tornDown) return;
    if (this.latch === 'earned') return;
    if (heldFirstSound && !heldFirstSound.settled) {
      this.primeWithItem(heldFirstSound, 'gesture-retry');
    } else {
      this.attemptSamplePrime('gesture-retry');
    }
    this.stopProbe();
    if (this.latch === 'lost') this.startProbe();
  }

  /** Begin the tour with the GREETING as current + prime carrier (O1/O2). */
  beginWithItem(item: AudibleItem): void {
    this.current = item;
    this.markHeldIfNeeded();
    this.primeWithItem(item, 'prime');
    this.hooks.onState();
  }

  private noteSoundProof(source: LatchSource): void {
    const wasLost = this.latch === 'lost';
    this.latch = 'earned';
    this.failureStreak = 0;
    this.blockedAt = [];
    if (!this.latchedOnce) {
      this.latchedOnce = true;
      this.hooks.onFirstLatch(source);
    }
    if (wasLost) {
      this.lossDeclared = false;
      this.stopProbe();
      this.hooks.onLatchRestored();
    }
    this.heldSince = null;
  }

  private noteBlocked(): void {
    // P1 salvage: every platform refusal is countable in the record,
    // in A's vocabulary (A's Oct 29 morning failure was diagnosed
    // from audio_blocked counts; B filed nothing).
    this.hooks.emit('audio_blocked', {
      source: 'blocked',
      kind: 'blocked',
      stage: 'playback',
      reason: 'blocked',
      message: 'audio blocked by the platform (autoplay/permission)',
    });
    const now = this.clock.now();
    this.blockedAt = [...this.blockedAt.filter(t => now - t <= BLOCKED_BURST_WINDOW_MS), now];
    if (this.latch === 'earned' && !this.lossDeclared && this.blockedAt.length >= 2) {
      this.lossDeclared = true;
      this.latch = 'lost';
      this.markHeldIfNeeded();
      this.hooks.onLatchLost();
      this.startProbe();
    }
  }

  private startProbe(): void {
    this.stopProbe();
    this.probeTimer = this.clock.setInterval(() => {
      if (this.latch !== 'lost') {
        this.stopProbe();
        return;
      }
      this.attemptSamplePrime('prime');
    }, PROBE_MS);
  }

  private stopProbe(): void {
    if (this.probeTimer !== null) {
      this.clock.clearInterval(this.probeTimer);
      this.probeTimer = null;
    }
  }

  // ---------------------------------------------------------- F3 filler proof path

  /**
   * Attempt a bridge+filler pair ahead of held debt to prove the
   * unlock (F3). The pair becomes current in order; debt stays
   * promised and flushes after the pair under the normal pump (O11).
   */
  proofPair(bridge: AudibleItem, filler: AudibleItem): void {
    if (this.current !== null) return;
    bridge.proof = true;
    filler.proof = true;
    this.proofChain = [bridge, filler];
    // The bridge leaves the chain as it becomes current — leaving it
    // in would re-take the settled bridge on the next pump and jam
    // the player on a finished item.
    this.current = this.proofChain.shift() as AudibleItem;
    this.driveCurrent();
    this.hooks.onState();
  }

  private proofChain: AudibleItem[] | null = null;

  // ---------------------------------------------------------- transport controls

  pauseByUser(): void {
    this.userPaused = true;
    // A sounding planned silence suspends with the tour: its timer
    // stops and the remaining beat is kept for the resume.
    if (this.current?.kind === 'silence' && this.silenceTimer !== null) {
      this.clock.clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
      this.silenceRemainingMs = Math.max(0, this.silenceEndsAt - this.clock.now());
    }
    this.audio.pause();
    this.hooks.onState();
  }

  resumeByUser(): void {
    this.userPaused = false;
    if (this.current?.kind === 'silence' && this.soundStartAt !== null && !this.current.settled) {
      // Resume the suspended beat; there is no element to play.
      if (this.silenceTimer === null) {
        this.armSilenceTimer(this.current, this.driveGen, this.silenceRemainingMs);
      }
    } else if (this.current && this.soundStartAt !== null) {
      void this.audio.play().catch(() => undefined);
    } else {
      this.pump();
    }
    this.hooks.onState();
  }

  /** Listener skip: ends position 1 (Q1) and advances. */
  skipCurrent(): void {
    if (!this.current) return;
    const item = this.current;
    this.current = null;
    this.driveGen += 1;
    this.clearSilenceTimer();
    this.audio.pause();
    this.settleItem(item, {
      sounded: this.soundStartAt !== null,
      completed: false,
      soundedMs: this.soundedMs(),
      failKind: 'none',
      exhausted: false,
      dropReason: null,
      skipped: true,
    });
    this.soundStartAt = null;
    this.afterSettle();
  }

  /**
   * Colour commentary yields to a committed story (B·Miles lane,
   * Oct 29, 2026): if the current item is commentary, cut it now via
   * the skip mechanics so the story takes the element with no delay.
   * Commentary is the only cuttable kind — stories, fillers and
   * promised lines are never cut. Returns whether a cut happened.
   */
  preemptCommentary(): boolean {
    if (!this.current || this.current.kind !== 'commentary') return false;
    this.skipCurrent();
    return true;
  }

  seekBy(sec: number): void {
    this.audio.seekBy(sec);
  }

  /** Tour teardown: every unsettled item settles exactly once (O13). */
  teardown(): void {
    this.tornDown = true;
    this.driveGen += 1;
    this.stopProbe();
    this.clearSilenceTimer();
    this.clearProgressWatchdog();
    if (this.gapTimer !== null) this.clock.clearTimeout(this.gapTimer);
    if (this.retryTimer !== null) this.clock.clearTimeout(this.retryTimer);
    this.audio.pause();
    this.audio.load(null);
    const currentItem = this.current;
    const currentSoundedMs = this.soundedMs();
    const all: AudibleItem[] = [];
    if (currentItem) all.push(currentItem);
    all.push(...this.promised, ...this.pendingPriority);
    if (this.waitingStory) all.push(this.waitingStory);
    if (this.proofChain) all.push(...this.proofChain.filter(i => i !== currentItem));
    this.current = null;
    this.promised = [];
    this.pendingPriority = [];
    this.waitingStory = null;
    this.proofChain = null;
    for (const item of all) {
      const wasCurrent = item === currentItem;
      this.settleItem(item, {
        sounded: wasCurrent && this.soundStartAt !== null,
        completed: false,
        soundedMs: wasCurrent ? currentSoundedMs : 0,
        failKind: 'none',
        exhausted: false,
        dropReason: item.kind === 'story' ? 'teardown' : null,
        skipped: false,
      });
    }
    this.soundStartAt = null;
    this.hooks.onState();
  }

  // ---------------------------------------------------------- the drive loop

  private markHeldIfNeeded(): void {
    if (this.holdActive() && this.hasHeldMaterial() && this.heldSince === null) {
      this.heldSince = this.clock.now();
    }
    if (!this.holdActive()) this.heldSince = null;
  }

  /**
   * The intake paths' pump (composer v3.1, commit D): normally
   * a plain pump. While a settle callback is running AND the
   * owner installed the inter-item gap hook, the take is
   * deferred — afterSettle is about to schedule the gap-timed
   * pump, and the fallback timer armed here covers any settle
   * path that ends without one. Without the hook (freeform),
   * this is exactly the plain pump it replaces: the hook is
   * what opts a player into gap-timed takes.
   */
  private kickPump(): void {
    if (this.settling && this.hooks.interItemGapMs) {
      if (this.gapTimer === null && !this.tornDown) {
        const gap = Math.max(0, this.hooks.interItemGapMs(this.promised[0] ?? null));
        this.gapTimer = this.clock.setTimeout(() => this.pump(), gap);
      }
      return;
    }
    this.pump();
  }

  private pump(): void {
    if (this.tornDown || this.userPaused) return;
    if (this.current !== null) return;
    if (this.holdActive() && !(this.proofChain && this.proofChain.length > 0)) {
      this.markHeldIfNeeded();
      this.hooks.onState();
      return;
    }
    const next = this.takeNext();
    if (!next) {
      this.hooks.onState();
      return;
    }
    this.current = next;
    this.driveCurrent();
    this.hooks.onState();
  }

  private takeNext(): AudibleItem | null {
    // Proof chain continuation (F3): the filler follows its bridge.
    if (this.proofChain && this.proofChain.length > 0) {
      return this.proofChain.shift() as AudibleItem;
    }
    if (this.proofChain && this.proofChain.length === 0) this.proofChain = null;
    // One admission rule: nothing else is taken while the latch is
    // unearned or lost; held items wait with attempts untouched.
    if (this.latch !== 'earned') return null;
    // Dec 30, 2026: a committed waiting story preempts promised
    // filler (and its bridge) — filler never starves a real story.
    const head = this.promised[0];
    if (
      head &&
      this.waitingStory &&
      (head.kind === 'filler' ||
        (head.kind === 'bridge' && this.promised[1]?.kind === 'filler'))
    ) {
      // fall through to waiting story below
    } else {
      const promisedHead = this.promised.shift();
      if (promisedHead) return promisedHead;
    }
    // Location story: judge freshness at dequeue (Q8).
    while (this.waitingStory) {
      const item = this.waitingStory;
      const verdict = this.hooks.judgeStory(item);
      if (verdict.ok) {
        this.waitingStory = null;
        this.refillSlotFromPending();
        return item;
      }
      this.waitingStory = null;
      this.settleItem(item, this.dropRecord(verdict.reason));
      this.refillSlotFromPending();
      if (!this.waitingStory) this.hooks.onSlotEmpty();
    }
    return null;
  }

  private refillSlotFromPending(): void {
    if (this.waitingStory) return;
    // Corridor-pending promotion (Nov 15, 2026): ahead of the
    // Tier-1 pending lane, the engine's retained at-speed
    // corridor item claims the empty slot when its checks pass.
    // It displaces nobody — the slot is empty by construction —
    // and uncommitted Tier-1 pendings simply wait one story
    // longer, exactly as they would behind any refill.
    const priority = this.hooks.priorityRefillItem?.() ?? null;
    if (priority) {
      this.waitingStory = priority;
      // Taking the slot is the promoted item's commitment (§8),
      // the same edge a pending Tier-1 commits at.
      this.commitStory(priority);
      this.hooks.onWaiting(priority);
      return;
    }
    if (this.pendingPriority.length > 0) {
      this.waitingStory = this.pendingPriority.shift() as AudibleItem;
      // Taking the slot is the pending Tier-1's commitment (Q4/§8).
      this.commitStory(this.waitingStory);
      this.hooks.onWaiting(this.waitingStory);
    }
  }

  private dropRecord(reason: string): SettleRecord {
    return {
      sounded: false,
      completed: false,
      soundedMs: 0,
      failKind: 'none',
      exhausted: false,
      dropReason: reason,
      skipped: false,
    };
  }

  private soundedMs(): number {
    return this.soundStartAt !== null ? this.clock.now() - this.soundStartAt : 0;
  }

  private commitMarked = new Set<string>();

  private async driveCurrent(): Promise<void> {
    const item = this.current;
    if (!item || item.settled) return;
    const gen = ++this.driveGen;
    const stale = () => this.tornDown || gen !== this.driveGen || this.current !== item;
    if (!this.commitMarked.has(item.id)) {
      this.commitMarked.add(item.id);
      this.hooks.onCommit(item);
    }

    // Planned silence (Nov 11, 2026): a composed beat, not an audio
    // item. The slot is occupied for the item's duration and the
    // item settles sounded on the clock — no resolution, no element,
    // no stall cover (the stall hook belongs to stories waiting on
    // synthesis; this silence is deliberate, not a wait). The beat
    // counts as the item sounding from its first instant, so pause,
    // skip and teardown all meet a live item with soundStartAt set.
    if (item.kind === 'silence') {
      item.attempts = 1;
      this.soundStartAt = this.clock.now();
      this.hooks.onSoundStart(item);
      this.hooks.onState();
      this.armSilenceTimer(item, gen, Math.max(0, item.durationSec * 1000));
      return;
    }

    // Resolve audio: a synthesis failure is not a playback attempt
    // (E7) and not a playback failure either — it never feeds the
    // E3 streak (P13: penalty signals stay scoped to their path).
    // The engine runs its own stand-down economy off failKind.
    let url: string;
    if (item.source.kind === 'url' && item.kind !== 'bridge' && item.kind !== 'filler') {
      // Stored-clip fast path (O1/M1): a plain URL source resolves
      // synchronously — no await may intervene between the caller's
      // gesture and the element for the prime carrier, and no
      // machinery is needed for library/opener audio. (Bridges and
      // fillers detour through the pinned-cache lookup, F4.)
      url = item.source.url;
    } else {
      // Stall cover races the wait (S12): the 4 s timer starts at
      // commit; if it fires while resolution is still pending, the
      // phrase plays concurrently and the story proceeds the moment
      // its audio lands — the phrase never plays after the wait it
      // was meant to cover.
      let stallPromise: Promise<void> | null = null;
      let stallTimer: unknown = null;
      if (item.kind === 'story' && !this.stallUsedFor.has(item.id)) {
        stallTimer = this.clock.setTimeout(() => {
          // A paused tour's correct cover is silence (Nov 30,
          // 2026): the phrase neither sounds into the pause nor
          // spends the item's one cover — it simply never fires.
          if (stale() || this.userPaused || this.stallUsedFor.has(item.id)) return;
          const stall = this.hooks.stallSource();
          if (!stall) return;
          this.stallUsedFor.add(item.id);
          stallPromise = this.playClip(stall.url, stall.durationSec, gen);
        }, STALL_AFTER_MS);
      }
      // Resolution retries are paced and capped exactly like
      // playback attempts: an unpaced mint-fail-remint cycle
      // against a synthesis outage would spin at promise speed
      // (and burn generation quota in production). The tour's
      // synthesis stand-down economy engages off these settles.
      let resolved: string | null = null;
      let synthTries = 0;
      while (resolved === null) {
        let resolveWatchdog: unknown = null;
        try {
          resolved = await Promise.race([
            this.hooks.resolveUrl(item),
            new Promise<never>((_resolve, reject) => {
              resolveWatchdog = this.clock.setTimeout(
                () =>
                  reject(
                    Object.assign(new Error('audio resolution did not settle'), {
                      name: 'ResolveTimeout',
                    }),
                  ),
                RESOLVE_WATCHDOG_MS,
              );
            }),
          ]);
        } catch (err) {
          void err;
          synthTries += 1;
        } finally {
          if (resolveWatchdog !== null) this.clock.clearTimeout(resolveWatchdog);
        }
        if (resolved === null) {
          if (stale()) {
            if (stallTimer !== null) this.clock.clearTimeout(stallTimer);
            return;
          }
          if (synthTries >= this.hooks.attemptCap()) break;
          await this.wait(RETRY_MS);
          if (stale()) {
            if (stallTimer !== null) this.clock.clearTimeout(stallTimer);
            return;
          }
        }
      }
      if (stallTimer !== null) this.clock.clearTimeout(stallTimer);
      if (resolved === null) {
        if (stale()) return;
        this.current = null;
        this.settleItem(item, {
          sounded: false,
          completed: false,
          soundedMs: 0,
          failKind: 'synthesis',
          exhausted: true,
          // §8's closed reason vocabulary has no synthesis value;
          // an undelivered synth story files under the player's
          // terminal-unsounded bucket (documented contract gap).
          dropReason: item.kind === 'story' ? 'attempts-exhausted' : null,
          skipped: false,
        });
        this.afterSettle();
        return;
      }
      url = resolved;
      if (stale()) return;
      // The phrase yields to the story's own audio as soon as it
      // exists — but a phrase already sounding finishes its breath
      // rather than being cut mid-word (it is ≤ ~4 s, self-bounded
      // inside playClip).
      if (stallPromise) {
        await stallPromise;
        if (stale()) return;
      }
    }

    // Attempt loop (P12: attempts counted at commit to play).
    for (;;) {
      if (stale()) return;
      // Listener pause is authoritative inside the loop too: an
      // in-flight resolve or retry beat must not sound into a
      // paused tour.
      while (this.userPaused && !stale()) {
        await this.wait(200);
      }
      if (stale()) return;
      if (this.holdActive() && !this.isPrimeCarrierItem(item) && !item.proof) {
        // Hold engaged: wait unattempted (P3/P4). The prime carrier
        // and F3 proof items are the only writers allowed inside the
        // window — they attempt in order to end it (P2, F3).
        this.markHeldIfNeeded();
        this.hooks.onState();
        return;
      }
      item.attempts += 1;
      const attemptStart = this.clock.now();
      this.audio.load(url);
      // Tempo (Dec 7, 2026): the item's rate rides every load,
      // retries included — a retried attempt is the same
      // telling at the same pace. Items without a stamp (and
      // every item while the tempo park stands) read 1.
      this.audio.setRate(item.playbackRate ?? 1);
      // Offset playback (Slice 9.5): a ranged item starts at
      // its offset — the seek is issued against the freshly
      // loaded source, before play, so the element begins at
      // the split point rather than the file's head. Retries
      // re-seek with the reload, exactly as a fresh attempt
      // should.
      if (item.playRange && item.playRange.startSec > 0) {
        this.audio.seekTo(item.playRange.startSec);
      }
      let playError: unknown = null;
      let watchdog: unknown = null;
      const watchdogP = new Promise<never>((_resolve, reject) => {
        watchdog = this.clock.setTimeout(
          () =>
            reject(
              Object.assign(new Error('play() did not settle'), {
                name: 'WatchdogTimeout',
              }),
            ),
          PLAY_WATCHDOG_MS,
        );
      });
      try {
        await Promise.race([this.audio.play(), watchdogP]);
      } catch (err) {
        playError = err;
      } finally {
        this.clock.clearTimeout(watchdog);
      }
      if (stale()) return;

      if (playError === null) {
        // Sounding.
        if (this.soundStartAt === null) this.soundStartAt = this.clock.now();
        this.armProgressWatchdog(item);
        if (item.playRange?.endSec !== undefined) this.armRangeEnd(item);
        this.hooks.onSoundStart(item);
        if (this.isPrimeCarrierItem(item)) {
          const carrier = this.primeCarrier as { source: 'prime' | 'gesture-retry'; started: number };
          this.hooks.emit('prime_attempt', {
            source: carrier.source,
            result: 'resolved',
            ms: this.clock.now() - carrier.started,
          });
          this.primeCarrier = null;
          this.noteSoundProof(carrier.source);
        } else {
          this.noteSoundProof('playback-proof');
        }
        this.hooks.onState();
        return; // settle arrives via the ended handler
      }

      // Failure exits.
      const blocked = isBlockedError(playError);
      if (this.isPrimeCarrierItem(item)) {
        const carrier = this.primeCarrier as { source: 'prime' | 'gesture-retry'; started: number };
        this.hooks.emit('prime_attempt', {
          source: carrier.source,
          result: 'rejected',
          ms: this.clock.now() - carrier.started,
        });
        this.primeCarrier = null;
        if (blocked) this.noteBlocked();
        // The carrier item stays current and unattempted-in-effect: its
        // prime attempt does not consume its playback economy — reset
        // and hand control to the engine's recovery (fallback prime /
        // hold). The engine re-drives via retryDrive().
        item.attempts -= 1;
        this.audio.load(null);
        this.hooks.onState();
        this.hooks.onPrimeCarrierFailed(blocked);
        return;
      }
      void attemptStart;
      if (blocked) this.noteBlocked();
      this.failureStreak += 1;
      // E3 trips on the crossing only; failures past the trip must
      // not keep re-tripping (and re-doubling) the storm.
      if (this.failureStreak === 3) this.hooks.onFailureStreak();
      if (this.latch === 'lost') {
        // Hold re-engaged mid-item: stop attempting, keep the item (P4).
        this.markHeldIfNeeded();
        this.hooks.onState();
        return;
      }
      if (item.attempts >= this.hooks.attemptCap()) {
        if (!blocked) {
          // P1 salvage: a non-blocked playback failure that exhausts
          // its economy files audio_blocked in A's 'error' kind (a
          // blocked exhaustion already filed per refusal, above).
          this.hooks.emit('audio_blocked', {
            source: 'error',
            kind: 'error',
            stage: 'playback',
            reason: 'error',
            message: 'audio error (synthesis or playback failure)',
          });
        }
        this.current = null;
        this.audio.load(null);
        this.settleItem(item, {
          sounded: this.soundStartAt !== null,
          completed: false,
          soundedMs: this.soundedMs(),
          failKind: blocked ? 'blocked' : 'error',
          exhausted: true,
          dropReason: item.kind === 'story' ? 'attempts-exhausted' : null,
          skipped: false,
        });
        this.soundStartAt = null;
        this.afterSettle();
        return;
      }
      // Bounded retry after a beat.
      await this.wait(RETRY_MS);
    }
  }

  private isPrimeCarrierItem(item: AudibleItem): boolean {
    return this.primeCarrier !== null && this.primeCarrier.item === item;
  }

  /**
   * Return-path reconciliation (Nov 30, 2026 — Erik's field
   * correction): he does not pause; he leaves the site mid-tour
   * and comes back to a tour that is paused on paper, or claims
   * to be playing in silence. While the page was away the
   * platform may have paused the element, let it end unheard,
   * or discarded its media resource entirely — none of which
   * fires an event the player can see. On return, compare the
   * believed state (a current item that has sounded and not
   * settled) against the element's ACTUAL state and recover:
   *
   *  - element merely paused, resource intact → resume in
   *    place; the element kept its position, one play()
   *    restores the sound the app believes is already playing.
   *  - element ended or source gone → restart the current item
   *    cleanly through the normal drive.
   *  - under the interruption guard (opts.interrupted) the
   *    contract is a tap to resume, so nothing auto-plays:
   *    a discarded resource is RE-PRIMED (source reloaded,
   *    element left paused) so the promised Resume tap
   *    produces sound instead of silence.
   *
   * A deliberate listener pause is never touched: belief and
   * element agree by definition. Returns null when there is
   * nothing to reconcile — no sounding item, or the element
   * agrees with the belief.
   */
  async reconcileAfterReturn(opts: { interrupted: boolean }): Promise<ReconcileReport | null> {
    if (this.tornDown) return null;
    const item = this.current;
    if (!item || item.settled || item.kind === 'silence') return null;
    // Not sounding: the drive loop owns the item (resolving,
    // held, or resting after a carrier failure) and its own
    // machinery reconciles it. The element's state is not the
    // item's state yet.
    if (this.soundStartAt === null) return null;
    if (this.userPaused && !opts.interrupted) return null;
    const st = this.audio.elementState();
    if (!st.paused && !st.ended && st.hasSource) return null;
    const kind: ReconcileReport['kind'] = !st.hasSource
      ? 'element-no-source'
      : st.ended
        ? 'element-ended'
        : 'element-paused';
    if (this.userPaused) {
      // Interruption guard: repair only, never auto-play. A
      // merely-paused element is exactly what the banner
      // expects — the Resume tap's play() will sound it.
      if (kind === 'element-paused') return null;
      const ok = await this.reprimeCurrent(item);
      return { kind, action: ok ? 'reprimed' : 'escalated', recovered: ok };
    }
    if (kind === 'element-paused') {
      try {
        await this.audio.play();
      } catch {
        // Refused even in place: fall through to the clean
        // restart rather than leaving the tour silent.
        const ok = this.redriveCurrent(item);
        return { kind, action: ok ? 'redriven' : 'escalated', recovered: ok };
      }
      // Sound is flowing again: re-arm the wedge guards for the
      // item's remaining telling (their original windows were
      // measured against a sound start the platform interrupted).
      this.armProgressWatchdog(item);
      if (item.playRange?.endSec !== undefined) this.armRangeEnd(item);
      this.hooks.onState();
      return { kind, action: 'resumed-in-place', recovered: true };
    }
    const ok = this.redriveCurrent(item);
    return { kind, action: ok ? 'redriven' : 'escalated', recovered: ok };
  }

  /**
   * Restart the current item cleanly: free the element and run
   * the normal drive against it. The item keeps its sounded
   * bookkeeping — it DID sound; this recovers the rest of its
   * telling, it is not a new commitment (onCommit is already
   * marked, so no second story_played files). Returns whether
   * the drive was launched against the live item.
   */
  private redriveCurrent(item: AudibleItem): boolean {
    if (this.tornDown || this.current !== item || item.settled) return false;
    this.clearProgressWatchdog();
    this.clearRangeEnd();
    this.audio.pause();
    this.audio.load(null);
    this.driveCurrent();
    return this.current === item && !item.settled;
  }

  /**
   * Re-prime the current item's source onto the element WITHOUT
   * playing it (interruption-guard repair): the resource the
   * platform discarded is reloaded at the item's range start,
   * so the listener's Resume tap plays a loaded element.
   * Resolution mirrors driveCurrent's own rule (plain URL
   * sources resolve synchronously; bridges/fillers and synth
   * items go through the resolve hook).
   */
  private async reprimeCurrent(item: AudibleItem): Promise<boolean> {
    let url: string;
    try {
      if (item.source.kind === 'url' && item.kind !== 'bridge' && item.kind !== 'filler') {
        url = item.source.url;
      } else {
        url = await this.hooks.resolveUrl(item);
      }
    } catch {
      return false;
    }
    if (this.tornDown || this.current !== item || item.settled) return false;
    this.audio.load(url);
    this.audio.setRate(item.playbackRate ?? 1);
    if (item.playRange && item.playRange.startSec > 0) {
      this.audio.seekTo(item.playRange.startSec);
    }
    return true;
  }

  /** Engine recovery hook: re-drive the current item after a prime-carrier failure or a latch restore. */
  retryDrive(): void {
    if (this.current && !this.current.settled && this.soundStartAt === null) {
      this.driveCurrent();
    } else if (!this.current) {
      this.pump();
    }
    this.hooks.onState();
  }

  /**
   * Park the current item WITHOUT settling it: it returns to the head
   * of the promised queue, still owed. Used when the opening gate
   * fires on a first-sound item that never sounded (resting after a
   * carrier failure, or wedged mid-attempt): the element must free
   * up so the F3 proof pair can attempt, and the debt item then
   * flushes first once the latch earns (O10/O12, T8b). No-op when
   * the current item is actually sounding.
   */
  parkCurrent(): void {
    const item = this.current;
    if (!item || item.settled || this.soundStartAt !== null) return;
    this.driveGen += 1; // orphan any in-flight attempt loop
    this.audio.pause();
    this.audio.load(null);
    this.current = null;
    this.promised.unshift(item);
    this.hooks.onState();
  }

  private wait(ms: number): Promise<void> {
    return new Promise(resolve => {
      this.retryTimer = this.clock.setTimeout(resolve, ms);
    });
  }

  private playClip(url: string, durationSec: number, gen: number): Promise<void> {
    // A short stored clip (stall phrase) on the shared element. Not an
    // item: no attempts, no settle. Resolves when it ends or fails.
    // A listener pause is authoritative here too (Nov 30, 2026):
    // checked at entry and again at the play() call, so a pause
    // landing anywhere in the setup leaves the tour silent.
    if (this.userPaused) return Promise.resolve();
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.audio.setEndedHandler(() => this.handleEnded());
        resolve();
      };
      this.audio.setEndedHandler(finish);
      this.audio.load(url);
      // A clip is not a telling: natural rate, whatever the
      // item it serves is stamped with — the item's own load
      // (which follows this clip in driveCurrent) re-sets its
      // rate before it sounds.
      this.audio.setRate(1);
      if (this.userPaused) {
        finish();
        return;
      }
      const timeout = this.clock.setTimeout(finish, (durationSec + 2) * 1000);
      void timeout;
      this.audio.play().then(
        () => this.noteSoundProof('playback-proof'),
        () => finish(),
      );
      void gen;
    });
  }

  /**
   * Playback-progress watchdog: after sound starts, an item that
   * neither ends nor errors within its expected duration + slack
   * is a stalled stream — force it through the element-error path
   * so it settles truthfully instead of wedging the player.
   */
  private armProgressWatchdog(item: AudibleItem): void {
    this.clearProgressWatchdog();
    this.progressFor = item.id;
    this.progressTimer = this.clock.setTimeout(
      () => {
        if (this.current === item && !item.settled && this.soundStartAt !== null) {
          this.handleElementError();
        }
      },
      // The expected span is the SOUNDED span (Dec 7, 2026):
      // a tempo-stamped item ends at durationSec / rate, and
      // the watchdog's yardstick is that quotient, not the
      // file's span — at rate 1 (every item, while the park
      // stands) the two are the same number.
      (Math.max(item.durationSec / (item.playbackRate ?? 1), 5) + PROGRESS_SLACK_MS / 1000) * 1000,
    );
  }

  private clearProgressWatchdog(): void {
    if (this.progressTimer !== null) this.clock.clearTimeout(this.progressTimer);
    this.progressTimer = null;
    this.progressFor = null;
  }

  /**
   * Range-end poller (Slice 9.5): a ranged item ends at its
   * endSec, not at the file's natural end. The element has no
   * event for "reached a chosen offset", so the player polls
   * media time (100 ms) and settles the item through the
   * ordinary ended path when the position crosses the end.
   * Split points are chosen inside verified silences (duo.ts),
   * so a tick's overshoot lands in quiet, never in a word. The
   * end is read FRESH from the item on every tick: lifting it
   * (liftRangeEnd — the duo rejoin) disarms the poller by
   * making the read come back undefined. Under a listener
   * pause media time freezes, so the poller simply never
   * crosses — no pause bookkeeping of its own.
   */
  private armRangeEnd(item: AudibleItem): void {
    this.clearRangeEnd();
    this.rangeFor = item.id;
    this.rangeTimer = this.clock.setInterval(() => {
      if (this.current !== item || item.settled) {
        this.clearRangeEnd();
        return;
      }
      const endSec = item.playRange?.endSec;
      if (endSec === undefined) {
        this.clearRangeEnd();
        return;
      }
      if (this.audio.timeSec() >= endSec - 0.02) {
        this.clearRangeEnd();
        // This settle is OURS, not the element's — the file
        // is mid-play by construction, so pause it, or its
        // remaining audio bleeds under the next item. (A
        // natural end needs no pause: the element already
        // stopped on its own.)
        this.audio.pause();
        this.handleEnded();
      }
    }, 100);
  }

  private clearRangeEnd(): void {
    if (this.rangeTimer !== null) this.clock.clearInterval(this.rangeTimer);
    this.rangeTimer = null;
    this.rangeFor = null;
  }

  /**
   * Lift a sounding (or promised) item's range end (Slice 9.5,
   * the duo rejoin): the item plays to its file's natural end
   * instead of stopping at the split. Called by the runner
   * when the Earl turn that was to sit at the split dies
   * before the story reaches it — the two halves rejoin into
   * the whole story. The caller first restores the item's
   * durationSec to the full story length; when the item is
   * the player's current, the progress watchdog re-arms
   * against that restored duration here. Returns false when
   * the item is not this player's current unsettled ranged
   * item — the caller then edits the (not yet sounding)
   * item's range directly.
   */
  liftRangeEnd(item: AudibleItem): boolean {
    if (this.current !== item || item.settled || !item.playRange) return false;
    delete item.playRange.endSec;
    this.clearRangeEnd();
    this.armProgressWatchdog(item);
    return true;
  }

  /**
   * Arm (or re-arm, after a listener pause) the planned-silence
   * beat. On expiry the item settles sounded + completed with its
   * full composed duration — the silence was served, in full, by
   * construction. Staleness is judged exactly like the drive loop's:
   * a superseded generation, a teardown, or a different current
   * item all make the timer a no-op.
   */
  private armSilenceTimer(item: AudibleItem, gen: number, ms: number): void {
    this.clearSilenceTimer();
    this.silenceRemainingMs = ms;
    this.silenceEndsAt = this.clock.now() + ms;
    this.silenceTimer = this.clock.setTimeout(() => {
      this.silenceTimer = null;
      if (this.tornDown || gen !== this.driveGen || this.current !== item || item.settled) return;
      this.current = null;
      this.settleItem(item, {
        sounded: true,
        completed: true,
        soundedMs: Math.round(item.durationSec * 1000),
        failKind: 'none',
        exhausted: false,
        dropReason: null,
        skipped: false,
      });
      this.soundStartAt = null;
      this.afterSettle();
    }, ms);
  }

  private clearSilenceTimer(): void {
    if (this.silenceTimer !== null) this.clock.clearTimeout(this.silenceTimer);
    this.silenceTimer = null;
  }

  private handleEnded(): void {
    if (this.primeActive) return; // the sample prime owns the element; its own promise settles it
    const item = this.current;
    if (!item || item.settled) return;
    this.current = null;
    this.settleItem(item, {
      sounded: true,
      completed: true,
      soundedMs: this.soundedMs(),
      failKind: 'none',
      exhausted: false,
      dropReason: null,
      skipped: false,
    });
    this.soundStartAt = null;
    this.afterSettle();
  }

  private handleElementError(): void {
    if (this.primeActive) return; // the sample prime owns the element right now
    // Element-level error while sounding: treat as a failed attempt —
    // settle truthfully if the item sounded, else count toward cap.
    const item = this.current;
    if (!item || item.settled || this.soundStartAt === null) return;
    this.current = null;
    this.failureStreak += 1;
    if (this.failureStreak === 3) this.hooks.onFailureStreak();
    this.settleItem(item, {
      sounded: true,
      completed: false,
      soundedMs: this.soundedMs(),
      failKind: 'error',
      exhausted: false,
      dropReason: null,
      skipped: false,
    });
    this.soundStartAt = null;
    this.afterSettle();
  }

  private afterSettle(): void {
    this.refillSlotFromPending();
    if (!this.waitingStory && this.pendingPriority.length === 0) {
      // A story slot vacancy after a settle is a serve trigger (S2);
      // the engine decides whether a cycle is due.
      this.hooks.onSlotEmpty();
    }
    if (this.gapTimer !== null) this.clock.clearTimeout(this.gapTimer);
    const gapMs = this.hooks.interItemGapMs
      ? Math.max(0, this.hooks.interItemGapMs(this.promised[0] ?? null))
      : GAP_MS;
    this.gapTimer = this.clock.setTimeout(() => this.pump(), gapMs);
    this.markHeldIfNeeded();
    this.hooks.onState();
  }

  private settleItem(item: AudibleItem, rec: SettleRecord): void {
    if (item.settled) return;
    item.settled = true;
    if (this.progressFor === item.id) this.clearProgressWatchdog();
    if (this.rangeFor === item.id) this.clearRangeEnd();
    // The settle callback runs BEFORE afterSettle: an owner
    // that feeds the successor from inside its settle handler
    // (the route runner does) must not have that successor
    // taken this instant — kickPump defers the take to the
    // gap-timed pump so the inter-item gap actually applies.
    this.settling = true;
    try {
      item.onSettle(rec);
    } finally {
      this.settling = false;
    }
  }
}

function isBlockedError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    (err as { name?: string }).name === 'NotAllowedError'
  );
}

// ------------------------------------------------------------ browser adapter

/** The real element adapter (browser only; the harness injects a fake). */
export function createBrowserAudio(): AudioPort {
  const el = new Audio();
  el.preload = 'auto';
  let objectUrl: string | null = null;
  return {
    load(src: string | null) {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
        objectUrl = null;
      }
      if (src === null) {
        el.removeAttribute('src');
        el.load();
        return;
      }
      el.src = src;
    },
    play: () => el.play(),
    pause: () => el.pause(),
    setRate(rate: number) {
      // Pitch preservation is the whole lever: the element
      // time-stretches and the voice holds (the audit's probe
      // measured the preserved-pitch path transparent to ±8%;
      // the pitch-shifting path is a back-door re-cast and is
      // never used). preservesPitch defaults true in shipping
      // browsers; set it explicitly, on every vendor spelling
      // that exists, so a default flip cannot change the
      // voice under us.
      el.playbackRate = rate;
      const anyEl = el as unknown as Record<string, unknown>;
      if ('preservesPitch' in el) anyEl.preservesPitch = true;
      if ('webkitPreservesPitch' in el) anyEl.webkitPreservesPitch = true;
      if ('mozPreservesPitch' in el) anyEl.mozPreservesPitch = true;
    },
    seekBy(sec: number) {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        el.currentTime = Math.min(Math.max(0, el.currentTime + sec), el.duration);
      } else {
        el.currentTime = Math.max(0, el.currentTime + sec);
      }
    },
    seekTo(sec: number) {
      // Issued right after load(): before metadata the seek
      // queues against the resource and lands when it can —
      // the standard offset-playback pattern.
      if (Number.isFinite(el.duration) && el.duration > 0) {
        el.currentTime = Math.min(Math.max(0, sec), el.duration);
      } else {
        el.currentTime = Math.max(0, sec);
      }
    },
    timeSec: () => el.currentTime,
    elementState: () => ({
      paused: el.paused,
      ended: el.ended,
      hasSource: !!el.currentSrc,
    }),
    setEndedHandler(cb) {
      el.onended = cb;
    },
    setErrorHandler(cb) {
      el.onerror = cb;
    },
  };
}
