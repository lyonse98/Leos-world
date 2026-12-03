// Hours evidence from Google Places (Dec 3, 2026 — the Ask
// Miles seat's open-now truthfulness build, idea #2 of Erik's
// "for 5, lets dk all 6").
//
// The rule this module exists to serve: a place is "open" in
// a Miles answer ONLY on evidence — the place's own weekly
// periods as Places reports them, judged by the freshness
// standard's arithmetic (freshness.ts's computeOpenNow, the
// one hours computation in the codebase). Where the source
// gives no usable hours, the evidence is UNKNOWN — a state
// the seat speaks plainly ("Google doesn't list their
// hours"), never a guess in either direction.
//
// What Places returns and what is used here:
//   - currentOpeningHours / regularOpeningHours: openNow as
//     the wire states it, plus weekly periods. Current wins —
//     it already folds in special-day exceptions.
//   - currentSecondaryOpeningHours /
//     regularSecondaryOpeningHours: secondary schedules by
//     type; the KITCHEN entry's close is the spoken nuance
//     ("the kitchen closes at 10:30") where the data carries
//     it. Only a kitchen that is open NOW with a close ahead
//     of it earns a label — a closed kitchen earns no claim.
//   - utcOffsetMinutes: the place's own offset, the only
//     honest way to read its local week.
//
// Labels are spoken forms, computed here so every surface
// (facts answer, listing supplement, nearby briefing) says
// the hour the same way: "11 PM", "10:30 PM"; a next opening
// carries its day when it isn't today ("tomorrow at 9 AM",
// "Monday at 9 AM").

import { computeOpenNow, type HoursPeriod } from './freshness';

// ------------------------------------------------------------ wire shapes (Places (New), as returned)

export interface PlacesHoursPointWire {
  day?: number;
  hour?: number;
  minute?: number;
}

export interface PlacesHoursPeriodWire {
  open?: PlacesHoursPointWire;
  close?: PlacesHoursPointWire;
}

export interface PlacesOpeningHoursWire {
  openNow?: boolean;
  periods?: PlacesHoursPeriodWire[];
  weekdayDescriptions?: string[];
}

export interface PlacesSecondaryHoursWire extends PlacesOpeningHoursWire {
  secondaryHoursType?: string;
}

// ------------------------------------------------------------ the evidence

/**
 * One place's hours evidence, in spoken form. Every field is
 * nullable by design: null is "no evidence", and consumers
 * must speak it as unknown — never upgrade it to a claim.
 */
export interface PlaceHoursEvidence {
  /** Open right now, from the place's own periods (or the wire's own openNow when no periods stand). */
  openNow: boolean | null;
  /** When open: the close's spoken label ("11 PM"). Null when open-ended or unknown. */
  closesAtLabel: string | null;
  /** When closed: the next opening's spoken label, day included when it isn't today ("tomorrow at 9 AM"). */
  opensAtLabel: string | null;
  /** The kitchen's close tonight, when Places carries KITCHEN hours and the kitchen is open now. */
  kitchenClosesAtLabel: string | null;
  /** Any hours evidence at all stands behind this place. */
  known: boolean;
}

export const UNKNOWN_HOURS_EVIDENCE: PlaceHoursEvidence = {
  openNow: null,
  closesAtLabel: null,
  opensAtLabel: null,
  kitchenClosesAtLabel: null,
  known: false,
};

// ------------------------------------------------------------ labels

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "11 PM" / "10:30 PM" — the place-local reading of an epoch instant. */
export function timeLabel(epochMs: number, utcOffsetMinutes: number): string {
  const local = new Date(epochMs + utcOffsetMinutes * 60_000);
  const h24 = local.getUTCHours();
  const minute = local.getUTCMinutes();
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return minute === 0 ? `${h} ${suffix}` : `${h}:${`${minute}`.padStart(2, '0')} ${suffix}`;
}

function localDayNumber(epochMs: number, utcOffsetMinutes: number): number {
  return Math.floor((epochMs + utcOffsetMinutes * 60_000) / 86_400_000);
}

/**
 * The next opening's label: the bare hour when it is today,
 * "tomorrow at …" for the next local day, the weekday
 * otherwise — the day is part of the claim, so it is never
 * left for the listener to assume.
 */
export function opensAtLabel(epochMs: number, utcOffsetMinutes: number, nowMs: number): string {
  const time = timeLabel(epochMs, utcOffsetMinutes);
  const dayDiff = localDayNumber(epochMs, utcOffsetMinutes) - localDayNumber(nowMs, utcOffsetMinutes);
  if (dayDiff <= 0) return time;
  if (dayDiff === 1) return `tomorrow at ${time}`;
  const local = new Date(epochMs + utcOffsetMinutes * 60_000);
  return `${WEEKDAY_NAMES[local.getUTCDay()]} at ${time}`;
}

// ------------------------------------------------------------ wire → evidence

/** Wire periods → the freshness standard's periods (the currentEvents.ts parse, restated for this seam). */
export function parseWirePeriods(wire: PlacesOpeningHoursWire | null | undefined): HoursPeriod[] | null {
  if (!wire?.periods) return null;
  const out: HoursPeriod[] = [];
  for (const p of wire.periods) {
    if (!p.open || p.open.day === undefined || p.open.hour === undefined) continue;
    const period: HoursPeriod = {
      open: { day: p.open.day, hour: p.open.hour, minute: p.open.minute ?? 0 },
    };
    if (p.close && p.close.day !== undefined && p.close.hour !== undefined) {
      period.close = { day: p.close.day, hour: p.close.hour, minute: p.close.minute ?? 0 };
    }
    out.push(period);
  }
  return out.length > 0 ? out : null;
}

/**
 * Judge one place's Places hours at an instant. Pure: the
 * caller supplies the wire shapes, the place's offset, and
 * the clock — production stamps the fetch instant, the
 * harness pins fixtures.
 */
export function hoursEvidenceFromWire(args: {
  regular?: PlacesOpeningHoursWire | null;
  current?: PlacesOpeningHoursWire | null;
  secondary?: readonly PlacesSecondaryHoursWire[] | null;
  utcOffsetMinutes?: number | null;
  nowMs: number;
}): PlaceHoursEvidence {
  const offset = args.utcOffsetMinutes ?? null;
  const periods = parseWirePeriods(args.current) ?? parseWirePeriods(args.regular);
  const wireOpenNow = args.current?.openNow ?? args.regular?.openNow ?? null;

  let openNow: boolean | null = wireOpenNow;
  let closesAtLabel: string | null = null;
  let opensAtLbl: string | null = null;
  let known = wireOpenNow !== null || periods !== null;

  if (periods && offset !== null) {
    const computed = computeOpenNow(periods, args.nowMs, offset);
    openNow = computed.openNow;
    known = true;
    if (computed.openNow && computed.closesAtMs !== null) {
      closesAtLabel = timeLabel(computed.closesAtMs, offset);
    }
    if (!computed.openNow && computed.opensAtMs !== null) {
      opensAtLbl = opensAtLabel(computed.opensAtMs, offset, args.nowMs);
    }
  }

  // The kitchen: the KITCHEN secondary entry — current before
  // regular, as with the main hours. A label stands only when
  // the kitchen is open now and a close stands ahead of it.
  let kitchenClosesAtLabel: string | null = null;
  if (offset !== null && args.secondary) {
    const kitchen = args.secondary.find(s => s.secondaryHoursType === 'KITCHEN');
    const kitchenPeriods = kitchen ? parseWirePeriods(kitchen) : null;
    if (kitchen && kitchenPeriods) {
      const kc = computeOpenNow(kitchenPeriods, args.nowMs, offset);
      if (kc.openNow && kc.closesAtMs !== null) {
        kitchenClosesAtLabel = timeLabel(kc.closesAtMs, offset);
      }
    }
  }

  return { openNow, closesAtLabel, opensAtLabel: opensAtLbl, kitchenClosesAtLabel, known };
}
