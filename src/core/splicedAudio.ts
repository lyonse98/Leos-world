// Spliced-audio angles (Dec 30, 2026 — Erik approved): the
// landmark_archival* and landmark_ambient* tellings carry a
// spliced surprise inside the telling — a stretch of archival
// audio (a period broadcast, a recorded voice from the
// place's own past) or a bed of the place's own ambient
// sound under Miles's narration. The surprise is the point,
// and a surprise repeated is a format: Erik's ruling is ONE
// spliced-audio telling per tour, archival and ambient
// COMBINED — not one of each. A drive that sounds an
// archival clip has spent its surprise; an ambient telling
// later in the same drive stands down for a future drive,
// exactly as a second archival telling does.
//
// The class is a PREFIX class: landmark_archival,
// landmark_archival-2 (a second archival telling of the
// same place), landmark_ambient, and any later sibling the
// shelf mints under either stem all count. Version suffixes
// are stripped first ('landmark_archival (short cut)' /
// 'landmark_ambient-woven-v1' are versions OF the spliced
// telling, so the cap judges them as spliced rows — a
// version must never launder a second surprise past the
// cap; the kidAngles discipline, same reason).
//
// This module is deliberately dependency-free so every lane
// (route composer, woven members, Coverage Guarantee fill,
// freeform tour) reads the SAME predicate instead of keeping
// per-file copies that can drift.

/** The spliced-audio cap: one per tour/route plan, both stems combined. */
export const SPLICED_AUDIO_CAP_PER_TOUR = 1;

/** The spliced-audio angle stems — the whole class, by prefix. */
export const SPLICED_AUDIO_ANGLE_STEMS: readonly string[] = [
  'landmark_archival',
  'landmark_ambient',
];

/**
 * True when an angle is spliced-audio class. Version
 * suffixes are stripped first; the stems then match by
 * prefix, so '-2' siblings and any later stemmed variant
 * count without a registry edit.
 */
export function isSplicedAudioAngle(angle: string | null | undefined): boolean {
  if (!angle) return false;
  let a = angle;
  if (a.endsWith(' (short cut)')) a = a.slice(0, -' (short cut)'.length);
  if (a.endsWith('-woven-v1')) a = a.slice(0, -'-woven-v1'.length);
  return SPLICED_AUDIO_ANGLE_STEMS.some(stem => a.startsWith(stem));
}

/** How many of these angles are spliced-audio class. */
export function countSplicedAudioAngles(
  angles: Iterable<string | null | undefined>,
): number {
  let n = 0;
  for (const a of angles) if (isSplicedAudioAngle(a)) n += 1;
  return n;
}

/**
 * The cap's verdict over a set of already-seated/sounded
 * angles: true when the tour's one surprise is spent and no
 * further spliced-audio telling may seat.
 */
export function splicedAudioCapReached(
  seatedAngles: Iterable<string | null | undefined>,
): boolean {
  return countSplicedAudioAngles(seatedAngles) >= SPLICED_AUDIO_CAP_PER_TOUR;
}
