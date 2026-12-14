// Kid-tranche angles (Dec 14, 2026 — Erik's ◆ rulings on the
// kid-friendly scope, miles-kid-friendly-scope-2026-12-13.md):
// three NEW angles, one per seat class, each its own base
// angle so heard-ness is independent of every adult telling
// of the same place (a kid telling heard never blocks the
// adult tellings, and vice versa — baseAngleOf strips only
// the version suffixes, so these names pass through whole).
//
//   landmark_kids — landmarks + schools (the kid telling)
//   welcome_kids  — neighbourhood place_keys (the kid welcome)
//   corridor_kids — corridor/junction place_keys (kid corridor)
//   kids_*        — the non-location kid pool (spot/counting/
//                   riddle/wonder/calm/reaction, kid-surfaces
//                   lane Dec 14, 2026). Pool rows seat ONLY
//                   through the composer's kid-pool seat; every
//                   other lane reads them as kid-class here so
//                   they can never leak into adult contexts.
//
// SEATING LAW (Erik, standing): kid rows seat ONLY under the
// Kids-in-back rider preset, and only while that preset's
// Family audience stands — never Standard, never Unfiltered,
// never Family-without-kids, never solo/spouse/guests. The
// gate is therefore TWO facts, not one: occupants 'kids' AND
// audience 'family'. A Kids chip whose audience select the
// driver overrode to Standard/Unfiltered closes the gate
// (the rating the driver picked is the boundary); a Family
// audience under any other occupants never opens it (Family
// is not Kids). Freeform has no preset surface until rider
// W3, so freeform excludes kid rows entirely — the safe
// default, no fence fork. Kid rows never take day-bank or
// filler seats in any mode.
//
// This module is deliberately dependency-free so every lane
// (route composer, gap fill, freeform tour, lookup, manifest,
// telling tags) reads the SAME predicate instead of keeping
// per-file copies that can drift.

/** The kid-class angles — the whole class, by name. */
export const KID_ANGLES: ReadonlySet<string> = new Set([
  'landmark_kids',
  'welcome_kids',
  'corridor_kids',
]);

/**
 * True when an angle is kid-class. Version suffixes are
 * stripped first ('landmark_kids (short cut)' /
 * 'landmark_kids-woven-v1' are versions OF the kid telling,
 * so the gate judges them as kid rows — a version must never
 * launder a kid row past the partition).
 */
export function isKidAngle(angle: string): boolean {
  let a = angle;
  if (a.endsWith(' (short cut)')) a = a.slice(0, -' (short cut)'.length);
  if (a.endsWith('-woven-v1')) a = a.slice(0, -'-woven-v1'.length);
  return KID_ANGLES.has(a) || a.startsWith('kids_');
}

/**
 * The kid gate: open only for the Kids-in-back preset
 * (occupants 'kids') composing under its Family audience.
 * Every other combination — solo/spouse/family/guests at any
 * audience, kids overridden to Standard/Unfiltered, no
 * preset at all (paused profile, freeform) — is closed.
 */
export function kidGateOpen(
  occupants: string | null | undefined,
  audience: string | null | undefined,
): boolean {
  return occupants === 'kids' && audience === 'family';
}

/**
 * Kid-vs-kid order at one ground (the one-telling-per-place
 * law means siblings under one place_key contest one seat):
 * the landmark telling first (the tranche's point), then the
 * welcome, then the corridor. Adult rows read the neutral
 * value — this term only ever orders kid rows among
 * themselves; kid-vs-adult is the kid rank term's business.
 */
export function kidAngleRank(angle: string): number {
  if (angle === 'landmark_kids') return 0;
  if (angle === 'welcome_kids') return 1;
  if (angle === 'corridor_kids') return 2;
  return 1;
}
