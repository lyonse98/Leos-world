/**
 * On This Day — the policy module (Dec 5, 2026; design note:
 * on-this-day-app-note-2026-12-05.md; the profileRank.ts
 * analog for the date layer).
 *
 * ONE HISTORICAL LAYER: anniversaries and dated happenings
 * from the record (src/data/storyDates.ts, a generated
 * registry — audio state only, §13 Step Zero gate). No live
 * events, no feed, no freshness problem, and the
 * Ticketmaster-bundled scope decision is not implicated.
 *
 * The date SELECTS among produced tellings; it generates
 * nothing. Everywhere it acts it is a preference at equal
 * fit, seated BESIDE the coverage guarantee, never
 * displacing it:
 *
 *   (a) silence-filler class — a date telling may season a
 *       plan's leftover room, once per drive (DATE_FILLER_CAP),
 *       under a strict budget fit and the composer's own
 *       doom model, and it is excluded from the coverage
 *       accounting: it never closes a coverage gap.
 *   (b) thread material — an anniversary may JOIN a thread
 *       as a member or CROWN it as its peak; the date never
 *       qualifies a topic and never overrides the thread
 *       cooldown. The date is the thread's argument, not
 *       its entitlement.
 *   (c) GPS-triggered preference — at the ground where it
 *       happened, on the date it happened, the anniversary
 *       telling outranks an undated telling of EQUAL fit
 *       (the dateRank term: the last word before raw
 *       position in the selection chain, and an argument —
 *       never an override — in the climax contest).
 *   (d) THE DAY-OF-YEAR BANK (Dec 6, 2026, Erik's
 *       direction, superseding the 12-date citywide
 *       prune): for every day of the year, the biggest
 *       one (or biggest two) dated events keyed to audio
 *       tellings (DAY_BANK in the generated registry,
 *       selected under the bigness rule stated in the
 *       generator) are eligible as SILENCE FILLER on any
 *       tour on that date, anywhere in the county —
 *       filler fills silence by definition, so the bank
 *       never displaces place content, and its serve is
 *       NAMED as the date by the carrying telling's own
 *       framing (the tellings carry their dates; nothing
 *       is generated). Precedence: a ground anniversary
 *       seated at its own ground IS the day's date beat
 *       — when one seats, the bank stands down for that
 *       tour. Place-bound dates keep their ground-only
 *       standing untouched (ON_THIS_DAY_LOUDNESS is not
 *       the bank's switch); memorial-class tellings
 *       never seat as bank filler, exactly as they never
 *       seat in shape (a).
 *
 * Standing caps are unoverridden: a date never resurrects
 * a corridor stretch at its 3×-ever cap, the tale lockout
 * is untouched (a dated telling of a told tale stays
 * locked), and the memorial register governs dated ground
 * exactly as undated — a memorial-class anniversary telling
 * is never seated as light filler seasoning.
 *
 * DEGRADATION: the registry (expanded Dec 6, 2026 from the
 * library's gated date index) keys some telling somewhere
 * in the corpus on most days of the year — but the layer
 * acts per pool, not per calendar. When no unit in a pool
 * carries today's date, every term below reads its neutral
 * value and the composition is arithmetically the
 * pre-feature composition — no "no anniversary today"
 * state, no announcement, nothing owed.
 *
 * PARITY: the signal is the unit's anniversary stamp, baked
 * in by the caller from the registry (the memorialFor
 * pattern). An unstamped unit reads null and is invisible
 * to this layer.
 */

import { STORY_DATES, dayBankOn, type DayBankEntry, type StoryDate } from '../data/storyDates';

export type { StoryDate, DayBankEntry };

/**
 * LOUDNESS — the design note's open question, built to its
 * lean as the working rule (Dec 5, 2026): the anniversary
 * is NAMED ("on this day…") ONLY at the ground — a story
 * seat, where the telling sounds at the coordinate it
 * happened on the date it happened. Quiet preference
 * everywhere else; the filler seat never carries a named
 * beat. This constant is the whole policy: one line changes
 * it. 'quiet' names nothing; 'named-beat' additionally
 * names the filler seat's serve.
 */
export type OnThisDayLoudness = 'quiet' | 'ground-only' | 'named-beat';
export const ON_THIS_DAY_LOUDNESS: OnThisDayLoudness = 'ground-only';

/** Shape (a)'s cap: at most one date-filler seat per drive. */
export const DATE_FILLER_CAP = 1;

/**
 * The freeform discovery boost for a place holding today's
 * anniversary telling (facts.ts). Sized under the profile
 * boost's own discipline (PROFILE_FREEFORM_BOOST_MAX = 8):
 * the smallest structural step in that score is the
 * 20-point house-importance graduation, so a capped boost
 * of 8 swaps near-tied candidates within their class and
 * can never promote one across a class boundary.
 */
export const DATE_FREEFORM_BOOST_MAX = 8;

/** A month/day pair (device-local calendar reading). */
export interface MonthDay {
  month: number; // 1–12
  day: number; // 1–31
}

/**
 * The device-local month/day for a timestamp. The composer
 * passes its own clock (ComposeOptions.nowMs), the Tour its
 * clock seam, discovery the wall clock at search time — the
 * anniversary is a local-calendar fact, read in the
 * driver's own timezone.
 */
export function monthDayOf(nowMs: number): MonthDay {
  const d = new Date(nowMs);
  return { month: d.getMonth() + 1, day: d.getDate() };
}

/** True when a keyed date falls on the given month/day. */
export function isAnniversaryOn(
  date: StoryDate | null | undefined,
  month: number,
  day: number,
): date is StoryDate {
  return date != null && date.month === month && date.day === day;
}

/**
 * The keyed date on a unit's stamp that falls on the given
 * month/day, or null. A stamp may carry ONE keyed date or
 * the telling's whole LIST of keyed dates (the registry's
 * expansion, Dec 6, 2026: a telling whose record holds
 * several dated happenings carries several dates, and each
 * is its own anniversary). Both shapes read the same way:
 * the date that matches today, else nothing.
 */
export function anniversaryOn(
  stamp: StoryDate | readonly StoryDate[] | null | undefined,
  month: number,
  day: number,
): StoryDate | null {
  if (stamp == null) return null;
  if (Array.isArray(stamp)) {
    return stamp.find(d => d.month === month && d.day === day) ?? null;
  }
  const single = stamp as StoryDate;
  return single.month === month && single.day === day ? single : null;
}

/**
 * The selection-chain term (shape (c)): 0 for a unit whose
 * anniversary is today, 1 for everything else — undated
 * units and dated units on any other day alike. When no
 * pool unit carries today's date, every unit reads 1 and
 * the chain is arithmetically the pre-feature chain.
 */
export function dateRankOf(
  unit: { anniversary?: StoryDate | readonly StoryDate[] | null },
  today: MonthDay,
): 0 | 1 {
  return anniversaryOn(unit.anniversary, today.month, today.day) !== null ? 0 : 1;
}

/**
 * Whether a serve is NAMED under the loudness policy: a
 * story seat (the telling at its own ground) is named
 * unless the policy is 'quiet'; the filler seat is named
 * only under 'named-beat'. Under the standing 'ground-only'
 * rule: story seats named, filler quiet.
 */
export function namedForServe(role: 'story' | 'filler'): boolean {
  if (ON_THIS_DAY_LOUDNESS === 'quiet') return false;
  if (ON_THIS_DAY_LOUDNESS === 'named-beat') return true;
  return role === 'story'; // ground-only
}

/** The registry ids (place_key|angle) keyed to a month/day. */
export function storyDateIdsOn(month: number, day: number): string[] {
  const out: string[] = [];
  for (const [id, dates] of Object.entries(STORY_DATES)) {
    if (dates.some(d => d.month === month && d.day === day)) out.push(id);
  }
  return out;
}

/** The place_keys holding a telling keyed to a month/day (freeform discovery's currency). */
export function placeKeysWithDateOn(month: number, day: number): Set<string> {
  const out = new Set<string>();
  for (const id of storyDateIdsOn(month, day)) out.add(id.slice(0, id.indexOf('|')));
  return out;
}

/**
 * THE DAY BANK (shape (d)): the day's bank tellings, in
 * rank order — the biggest one (or biggest two) dated
 * events keyed to audio tellings for this month/day, or
 * an empty list when the day has no bank (115 of 366
 * days at the Dec 6, 2026 build: the gap classes are the
 * desk's accounting, in the build report — an empty day
 * composes identically to a day with no dates at all).
 */
export function dayBankFor(month: number, day: number): DayBankEntry[] {
  return dayBankOn(month, day);
}

/**
 * The bank's per-tour cap: the day's bank itself, never
 * more. The bank holds at most two tellings by
 * construction (the generator's rule), so the cap is
 * the bank's size — stated as a constant so the seat's
 * bound is a policy reading, not a data accident.
 */
export const DAY_BANK_CAP = 2;

/** True when an id (place_key|angle) is one of the day's bank tellings. */
export function isDayBankId(id: string, month: number, day: number): boolean {
  return dayBankOn(month, day).some(e => e.id === id);
}

// ---------------------------------------------------------- the bank's voice (Dec 8, 2026)
//
// The drive-fixes build (Erik's Dec 8, 2026 rulings, from
// that morning's drive): a bank serve must be DELIVERED as
// what it is. The bank seat's standing premise was that the
// tellings carry their own dates; the Dec 8 bank's first
// telling (Our Lady of Angels Rectory, dedication Dec 8,
// 1907) carries neither the day nor the year anywhere in its
// text, so it sounded as a random story about a neighborhood
// across town. Two pure tests now govern the seat:
//
//   tellingCarriesDate — does the telling's own text speak
//   its date (the month/day in either natural order, or the
//   year)? A telling that does delivers itself as the date
//   beat and may seat framed by its own words.
//
//   dayBankFrameText — the composed frame, built ONLY from
//   registry data (the date's year and label, the place's
//   name) — nothing is invented. Erik's Dec 10, 2026 ruling,
//   from that evening's drive: the frame must contextualize
//   FIRST that it is an On This Day story, naming its
//   subjects, before the telling. The Dec 8 label-verbatim
//   rule failed exactly there — Dec 10's label, "Their
//   divorce was finalised on December 10, 1927.", led with a
//   pronoun pointing at nobody and never said "on this
//   day". The audit behind the ruling: of the bank's 464
//   entries, 140 labels pass the cleanliness tests and 22 of
//   those are pronoun-led. So the frame now ALWAYS opens
//   "On this day in {year} — the story of {place}." and a
//   clean label follows as the second sentence, its
//   pronouns now standing on a named antecedent; an unclean
//   label leaves the lead standing alone. A year-less entry
//   leads "On this day — the story of {place}." The frame
//   is therefore never null and a bank serve is never
//   anonymous — the cure and the frame are one law.

const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];

/** Does this text speak the date — month/day in either natural order, or the year? */
export function tellingCarriesDate(text: string, date: StoryDate): boolean {
  if (!text) return false;
  const t = text.toLowerCase();
  const month = MONTH_NAMES[date.month - 1];
  if (month && (t.includes(`${month} ${date.day}`) || t.includes(`${date.day} ${month}`))) {
    return true;
  }
  return !!date.year && t.includes(String(date.year));
}

const FRAME_APPARATUS = /this article|this telling|the register|registry|designation/i;
const FRAME_MAX_WORDS = 28;
/** A label's own leading date stamp ("On January 1, 1915, …") — the lead sentence already spoke the date beat, so the stamp comes off before the label follows it. */
const FRAME_LABEL_DATE_STAMP =
  /^on (?:january|february|march|april|may|june|july|august|september|october|november|december) \d{1,2}, \d{4},?\s+/i;

/**
 * The composed frame for a bank serve, from registry data
 * only (Dec 10, 2026 — Erik's ruling): it always opens by
 * naming the beat and the subjects — "On this day in
 * {year} — the story of {place}." — and a clean registry
 * label follows as the second sentence. Never null: a
 * year-less entry leads without the year rather than
 * seating anonymously.
 */
export function dayBankFrameText(date: StoryDate, placeName: string): string {
  const lead = date.year
    ? `On this day in ${date.year} — the story of ${placeName}.`
    : `On this day — the story of ${placeName}.`;
  const label = (date.label ?? '').trim();
  const sentences = label.split(/(?<=[.!?])\s+/).filter(s => s.length > 0);
  const clean =
    sentences.length === 1 &&
    label.split(/\s+/).length <= FRAME_MAX_WORDS &&
    !!date.year &&
    label.includes(String(date.year)) &&
    !FRAME_APPARATUS.test(label);
  if (!clean) return lead;
  const rest = label.replace(FRAME_LABEL_DATE_STAMP, '');
  const second = rest.charAt(0).toUpperCase() + rest.slice(1);
  return `${lead} ${second}`;
}
