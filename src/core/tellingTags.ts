// Telling tags (Dec 7, 2026 — the anti-monotony levers build):
// the shared artefacts the tempo and drive-arc levers eat.
//
// (1) REGISTER ASSIGNMENT — the persona's register doctrine
// (THE REGISTERS, Dec 7, 2026) assigns a coat by SUBJECT:
// memorial/sacred ground wears the Night Watch, the working
// city wears the Newspaperman, layered ground wears the Long
// Lens, and everything else wears the Campfire, the default
// centre. Production records a register at generation; the
// STANDING shelf carries no register field, so this function
// derives the same assignment client-side from the facts the
// app already holds — the memorial registry (routeMemorial)
// and the tone/topic tags (routeTags). Every row gets a coat
// by construction: the fallback is the Campfire, exactly as
// the doctrine's own fallback test rules. No schema change,
// no paste, no per-serve fetch.
//
// (2) LENGTH CLASS — the bands the audits priced (short
// < 75 s, mid 75–130 s, long > 130 s), read off whichever
// duration estimate the consuming machine already stands on
// (the tour's text estimate, the composer's unit weight).
//
// (3) TEMPO — per-register playback rates for the player-side
// tempo lever, PARKED at ship (see tempoPark below): the
// rates exist, the plumbing exists, and nothing sounds at
// any rate but 1.0 until Erik's ear certifies the blind test.

import { memorialFor } from '../data/routeMemorial';
import { tagsFor } from '../data/routeTags';
import { isKidAngle } from './kidAngles';

export type TellingRegister = 'campfire' | 'newspaperman' | 'long-lens' | 'night-watch';

/**
 * The base angle a version family hangs from: a short cut
 * (' (short cut)', routeMode's SHORT_CUT_SUFFIX) and a woven
 * twin ('-woven-v1', WOVEN_TWIN_SUFFIX) are versions OF their
 * base telling, and the registries key the base. The suffix
 * literals are pinned to routeMode's constants by the LK-41
 * harness checks.
 */
export function baseAngleOf(angle: string): string {
  let a = angle;
  if (a.endsWith(' (short cut)')) a = a.slice(0, -' (short cut)'.length);
  if (a.endsWith('-woven-v1')) a = a.slice(0, -'-woven-v1'.length);
  return a;
}

/** The working city's topic marks (the Newspaperman's ground). */
const NEWSPAPERMAN_TOPICS = new Set(['Rail', 'Highway', 'How It Works', 'Sport']);

/**
 * The doctrine's subject rule, as a function of the shelf's
 * own facts. Precedence is the doctrine's: the Night Watch
 * is not one coat among four on its ground — it is the only
 * lawful coat there — so memorial and the standing somber
 * discipline (the tags' somber/reverent tones) read first.
 * The Newspaperman's ground is pace and appetite: corridor
 * angles (transit), sports angles (ballparks), and the
 * working-city topics. The Long Lens's ground is layered:
 * neighborhood intros (old neighborhoods accumulating) and
 * the Coast topic (the bay, crossings, water). Everything
 * else is the Campfire's — the default centre needs no
 * positive evidence.
 */
export function registerFor(placeKey: string, angle: string): TellingRegister {
  // Kid form wears the Campfire coat (Dec 14, 2026, ◆5) —
  // pinned by angle so corridor_kids does not read as
  // Newspaperman transit material and a regen's topic tags
  // (Coast, Rail) cannot re-coat a kid telling.
  if (isKidAngle(angle)) return 'campfire';
  const base = baseAngleOf(angle);
  if (memorialFor(placeKey, base)) return 'night-watch';
  const own = tagsFor(placeKey, angle);
  const tags = own.tone !== null || own.topics.length > 0 ? own : tagsFor(placeKey, base);
  if (tags.tone === 'somber' || tags.tone === 'reverent') return 'night-watch';
  if (
    base.startsWith('corridor') ||
    base.includes('sports') ||
    tags.topics.some(t => NEWSPAPERMAN_TOPICS.has(t))
  ) {
    return 'newspaperman';
  }
  if (base.startsWith('neighborhood_intro') || tags.topics.includes('Coast')) {
    return 'long-lens';
  }
  return 'campfire';
}

export type LengthClass = 'short' | 'mid' | 'long';

/** The audits' length bands, on any standing duration estimate. */
export function lengthClassOfSec(durationSec: number): LengthClass {
  if (durationSec < 75) return 'short';
  if (durationSec <= 130) return 'mid';
  return 'long';
}

/**
 * The tempo park (Dec 7, 2026 — Erik's adoption of the levers
 * audit: "build + test"). The audit's ruling shape, in the
 * house park idiom (routeMode's suggestionPark / inTourQaPark):
 * the plumbing ships, the lever stays OFF. Tempo activates
 * only when Erik's ear certifies the blind listening test —
 * a separate lane's verdict — at which point this one literal
 * flips and every priced consumer is already exact (the tour
 * divides by the item's rate at its fit/judge call sites).
 * While parked, tempoRateFor returns exactly 1 for every row,
 * so every consumer's arithmetic is the pre-lever arithmetic.
 *
 * PARK LIFTED Dec 8, 2026: Erik's ear certified the blind
 * tempo test Dec 7, 2026 ("they all sound fine" — no file
 * sounded processed at the proposed offsets or the ±6% band
 * edges), and he confirmed the finalize Dec 8. The lever is
 * LIVE: tempoRateFor returns the register's offset.
 */
export const tempoPark: { parked: boolean } = { parked: false };

export function tempoParked(): boolean {
  return tempoPark.parked;
}

/**
 * The audit's offsets: pace variety needs a home tempo to
 * vary FROM, so the Campfire — the default centre — stays at
 * natural rate. Newspaperman +6% (deadline prose, brisker),
 * Long Lens −5% (the lingering coat settles), Night Watch
 * −4% (a small settle, never a drag). All inside the probe's
 * measured-transparent ±8% band; the working band is the
 * ear's to certify, not the numbers'.
 */
export const TEMPO_RATES: Record<TellingRegister, number> = {
  campfire: 1,
  newspaperman: 1.06,
  'long-lens': 0.95,
  'night-watch': 0.96,
};

/** The playback rate a telling sounds at. Exactly 1 while parked. */
export function tempoRateFor(placeKey: string, angle: string): number {
  if (tempoParked()) return 1;
  return TEMPO_RATES[registerFor(placeKey, angle)];
}
