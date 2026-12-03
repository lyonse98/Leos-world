// Compass heading capture for the lookup seat (Dec 3, 2026).
//
// Erik's ruling: "heading now but keep stteet view in back
// pocket if it becomes useful possibly." The seat's pointing
// resolution (core/lookup.ts) may use the direction the
// walker is FACING to order its shelf candidates — a compass
// sample, not the GPS course: the position fix's heading is
// a direction of travel (the car's, on a drive), which is
// exactly what Erik's trust note warns against ("if you are
// driving the gps coordinates and heading might nkt be as
// helpfuk"). This module is the capture layer only: it keeps
// the freshest ABSOLUTE orientation sample while the seat is
// open and hands the seat one number at ask time. It never
// tracks, streams, or stores — no sample leaves the device
// except as the seat's own resolution input for that ask,
// and the seat's telemetry files scalars only.
//
// Platform shape:
// - iOS Safari: DeviceOrientationEvent.requestPermission()
//   must be called from a user gesture; until granted, no
//   events fire. The seat requests lazily inside the ask
//   submission (a gesture) and never blocks on the answer —
//   a denied or pending permission simply means this ask
//   carries no heading, which the engine treats exactly as
//   the seat behaved before heading existed. iOS events
//   carry webkitCompassHeading (degrees clockwise from
//   north, already a compass heading).
// - Android Chrome: 'deviceorientationabsolute' events carry
//   absolute alpha with no permission gate. Plain
//   'deviceorientation' events may be relative-only (alpha
//   measured from the device's arbitrary start orientation);
//   a relative alpha is NOT a compass heading and is refused
//   here — the engine's fallback (no heading) governs.
// - Desktop / no sensor: no events, no heading, same story.

/**
 * How old a compass sample may be at ask time. Orientation
 * events stream continuously while the seat is open, so a
 * live sample is normally under a second old; the bound is
 * the stale guard for a sensor that has gone quiet (device
 * asleep in a pocket, events throttled) — past it, the seat
 * asks headingless rather than trust a facing the walker may
 * no longer hold.
 */
export const HEADING_FRESH_MS = 10_000;

/** The orientation event's shape, narrowed to what the capture reads. */
export interface OrientationEventLike {
  alpha: number | null;
  absolute?: boolean;
  webkitCompassHeading?: number;
}

/** The event-target shape the sampler listens on (window in production; a fake in the harness). */
export interface OrientationTarget {
  addEventListener(type: string, listener: (e: OrientationEventLike) => void): void;
  removeEventListener(type: string, listener: (e: OrientationEventLike) => void): void;
}

const normalizeDeg = (deg: number): number => ((deg % 360) + 360) % 360;

/**
 * The compass heading an orientation event carries, or null
 * when it carries none. webkitCompassHeading is already a
 * compass heading (clockwise from north). An absolute alpha
 * runs COUNTERclockwise from north, so the heading is its
 * complement. A relative-only event (absolute false/absent,
 * no webkitCompassHeading) is refused: its alpha is measured
 * from wherever the device happened to point when the sensor
 * woke, which says nothing about north.
 */
export function headingFromOrientationEvent(e: OrientationEventLike): number | null {
  if (typeof e.webkitCompassHeading === 'number' && Number.isFinite(e.webkitCompassHeading)) {
    return normalizeDeg(e.webkitCompassHeading);
  }
  if (e.absolute === true && typeof e.alpha === 'number' && Number.isFinite(e.alpha)) {
    return normalizeDeg(360 - e.alpha);
  }
  return null;
}

/**
 * Ask the platform for orientation access where it gates it
 * (iOS). Resolves true when no gate stands — either the user
 * granted, or the platform never had one. Never throws: a
 * refusal resolves false and the seat proceeds headingless,
 * which is the pre-heading behavior, byte for byte.
 */
export async function requestDeviceHeadingPermission(): Promise<boolean> {
  const doe = (
    globalThis as {
      DeviceOrientationEvent?: { requestPermission?: () => Promise<string> };
    }
  ).DeviceOrientationEvent;
  if (doe && typeof doe.requestPermission === 'function') {
    try {
      return (await doe.requestPermission()) === 'granted';
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Keeps the freshest absolute compass sample while listening.
 * One sample, replaced as events arrive; freshHeadingDeg()
 * is the only read, and it enforces the freshness bound.
 */
export class DeviceHeadingSampler {
  private sample: { deg: number; atMs: number } | null = null;
  private listening = false;
  private readonly target: OrientationTarget | null;
  private readonly nowFn: () => number;
  private readonly listener = (e: OrientationEventLike): void => {
    const deg = headingFromOrientationEvent(e);
    if (deg !== null) this.sample = { deg, atMs: this.nowFn() };
  };

  constructor(opts: { target?: OrientationTarget | null; now?: () => number } = {}) {
    this.nowFn = opts.now ?? (() => Date.now());
    if (opts.target !== undefined) {
      this.target = opts.target;
    } else {
      this.target =
        typeof window !== 'undefined' ? (window as unknown as OrientationTarget) : null;
    }
  }

  start(): void {
    if (this.listening || !this.target) return;
    this.target.addEventListener('deviceorientationabsolute', this.listener);
    this.target.addEventListener('deviceorientation', this.listener);
    this.listening = true;
  }

  stop(): void {
    if (!this.listening || !this.target) return;
    this.target.removeEventListener('deviceorientationabsolute', this.listener);
    this.target.removeEventListener('deviceorientation', this.listener);
    this.listening = false;
  }

  get isListening(): boolean {
    return this.listening;
  }

  /** The freshest sample's heading, or null when there is none fresh enough to trust. */
  freshHeadingDeg(): number | null {
    if (!this.sample) return null;
    return this.nowFn() - this.sample.atMs <= HEADING_FRESH_MS ? this.sample.deg : null;
  }
}
