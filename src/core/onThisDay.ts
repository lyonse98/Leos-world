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

import { STORY_DATES, type StoryDate } from '../data/storyDates';

export type { StoryDate };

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
