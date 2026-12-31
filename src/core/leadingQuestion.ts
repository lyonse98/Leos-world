// Leading-question form (Dec 30, 2026 — Erik approved; app
// half Dec 31, 2026): a telling that opens with a hook
// question, a held beat, then the reveal naming the place
// (wave-template.mjs LEADING_QUESTION_SPEC; persona THE
// LEADING QUESTION). The form is a spice, not a format:
// Erik's ration is at most TWO leading-question tellings
// per tour, never adjacent — two quiz opens back to back
// is the format failure the ration exists to prevent.
//
// THE FORM TAG: the angle itself. A leading-question
// telling rides the shelf under 'landmark_leading_question'
// (a '-2' sibling for a second one at the same place),
// exactly as the spliced-audio tellings ride under
// landmark_archival* / landmark_ambient* and the kid
// tellings under landmark_kids. The angle is the one
// identity every lane already carries — route composer
// units, freeform library-index entries, the sounded
// item's angleOf at settle — so selection sees the form
// with no DB schema change and no tags-registry join.
// Version suffixes are stripped first
// ('landmark_leading_question (short cut)' /
// 'landmark_leading_question-woven-v1' are versions OF the
// leading telling, so the ration judges them as leading
// rows — a version must never launder a third quiz open
// past the cap; the kidAngles/splicedAudio discipline,
// same reason).
//
// Adjacency is judged over the STORY sequence: bridges,
// reactions, silences, and hosted filler are tissue
// between tellings, not tellings — two leading stories
// separated only by tissue are still back to back.
//
// This module is deliberately dependency-free so every
// lane (route composer, woven members, Coverage Guarantee
// fill, freeform tour) reads the SAME predicate and the
// SAME sequence verdict instead of keeping per-file copies
// that can drift.

/** The leading-question ration: at most two per tour/route plan. */
export const LEADING_QUESTION_CAP_PER_TOUR = 2;

/** The form tag: the angle a leading-question telling rides under. */
export const LEADING_QUESTION_ANGLE = 'landmark_leading_question';

/**
 * True when an angle is leading-question form. Version
 * suffixes are stripped first; the stem then matches by
 * prefix, so '-2' siblings count without a registry edit.
 */
export function isLeadingQuestionAngle(angle: string | null | undefined): boolean {
  if (!angle) return false;
  let a = angle;
  if (a.endsWith(' (short cut)')) a = a.slice(0, -' (short cut)'.length);
  if (a.endsWith('-woven-v1')) a = a.slice(0, -'-woven-v1'.length);
  return a.startsWith(LEADING_QUESTION_ANGLE);
}

/** How many of these angles are leading-question form. */
export function countLeadingQuestionAngles(
  angles: Iterable<string | null | undefined>,
): number {
  let n = 0;
  for (const a of angles) if (isLeadingQuestionAngle(a)) n += 1;
  return n;
}

/**
 * The cap's verdict over a set of already-seated/sounded
 * angles: true when the tour's two quiz opens are spent
 * and no further leading-question telling may seat.
 */
export function leadingQuestionCapReached(
  seatedAngles: Iterable<string | null | undefined>,
): boolean {
  return countLeadingQuestionAngles(seatedAngles) >= LEADING_QUESTION_CAP_PER_TOUR;
}

/**
 * The ration's verdict over an ORDERED story sequence:
 * at most the cap, and no two leading tellings adjacent.
 * This is the gate's pass/fail shape — a sequence that
 * fails here must never be what sounds.
 */
export function leadingQuestionSequenceOk(
  orderedAngles: readonly (string | null | undefined)[],
): boolean {
  let count = 0;
  let prevLeading = false;
  for (const a of orderedAngles) {
    const leading = isLeadingQuestionAngle(a);
    if (leading) {
      count += 1;
      if (count > LEADING_QUESTION_CAP_PER_TOUR) return false;
      if (prevLeading) return false;
    }
    prevLeading = leading;
  }
  return true;
}

/**
 * May a leading-question telling seat at `insertIndex`
 * in this ordered story sequence (the angles as they
 * stand, candidate not yet in)? True only when the cap
 * has room AND neither story neighbour at the seat is
 * itself leading. Non-leading candidates are not this
 * function's business — inserting one can only separate.
 */
export function canSeatLeadingQuestionAt(
  orderedAngles: readonly (string | null | undefined)[],
  insertIndex: number,
): boolean {
  if (leadingQuestionCapReached(orderedAngles)) return false;
  if (isLeadingQuestionAngle(orderedAngles[insertIndex - 1])) return false;
  if (isLeadingQuestionAngle(orderedAngles[insertIndex])) return false;
  return true;
}
