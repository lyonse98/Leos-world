// Imagability (Erik's principle, Dec 13, 2026 — the Point Loma
// church run): small niche subjects without name recognition
// cannot be imagined from audio alone. "A house [needs seeing]
// to understand… i dont need to see a naval base maybe to
// understand a story but like small things without name
// recognition probably need to be able to imagine and i cant."
//
// That drive committed five registry houses (42% of commits,
// 41.7% of confirmed sounded time): Ada and Paul Hunt,
// Colonel Howard Tatum/Richard Requa, Alice Clark, Edward and
// Mabel Rohde, Edward and Iris Bascomb/Sim Bruce Richards —
// every one a single landmark_origin row, none a Tier-1 house
// exception, topic tags empty or near-empty. The gates that
// licensed them tested designation, proximity and angle; none
// tested recognition. This module is that test, factored pure
// so the portal gate (housePortal.ts), the serve cycle
// (tour.ts) and integrator tests all read the one rule.
//
// ONE SCORE, TWO USES. recognitionScore prices how much of the
// subject a driver can already picture before the telling
// starts, from the signals the shelf actually carries:
//   - tier standing (Tier-1 / Tier-1 house exception / audit
//     PROMOTE) — curated recognition, passes alone;
//   - angle class — people/event/cultural/legends tellings are
//     about someone or something happening (imaginable);
//     landmark_origin / landmark_building are the
//     designation-and-architecture-led classes (weak);
//   - topic richness — canonical topic tags are the shelf's own
//     record that the subject opens onto a broader story.
//     Comma-joined tag strings from newer tranches
//     ("wetlands,ocean beach,birding") are not canonical tags
//     and earn nothing; an Architecture tag alone earns
//     nothing either (it records the failure mode, not a
//     broader story);
//   - shelf breadth — a subject with several distinct angles
//     on the shelf is a place the corpus itself treats as
//     substantial; a single-row subject is the niche case;
//   - a stronger angle anywhere on the subject's shelf;
//   - presence class — 'bound' ground is ground the listener
//     is standing in; 'safe' copy assumes no co-location;
//   - name footprint class — a naval base, airport, stadium,
//     museum, monument or bridge is imaginable as a type at
//     any size; a community/tribe subject is people, not a
//     visual object; an everyday institution (a high school)
//     is the opposite — familiar as a type, unrecognized as
//     this instance, and it earns a penalty a strong shelf
//     must overcome;
//   - house-importance verdict — SOLID is a weak positive
//     (an architect the telling engages), DEAD WEIGHT none;
//     neither rescues a house on its own (two of Dec 13's five
//     were SOLID and still failed Erik's line).
// Registry designation earns NO points, deliberately: a plaque
// is not recognition. That is the whole lesson of the drive.
//
// THE BAR. recognitionScore >= IMAGABILITY_BAR (4) is
// imaginable while driving, and — the same number, by design —
// strong enough to be a portal payload (housePortal.ts adds a
// subject-link bonus: the person named in the house's own name
// transfers recognition the payload's shelf may not record).
// Calibration anchors (Dec 13 field case + controls):
//   Ada Hunt House        0.5  fail   (origin, no topics, 1 row)
//   Alice Clark House     1.5  fail   (origin, Navy Century)
//   Tatum/Requa House     1.0  fail   (origin, SOLID)
//   Bascomb/Richards      1.0  fail   (origin, SOLID)
//   Famosa Slough         3.0  fail   (place + slough, junk tag)
//   Point Loma High Schl  2.5  fail   (people angle, school)
//   Portuguese fishing    4.0  pass   (origin, Coast, community)
//   Liberty Station       5.0  pass   (origin, Navy, deep shelf)
//   Kettenburg Boat Works 4.5  pass   (2 topics, 2 angles, works)
//   Irving Gill (people)  4.0  pass   (+2 more as subject link)
//   Cabrillo / Balboa     5.0+ pass   (deep shelf, stronger angle)
//   Tier-1 exception      6.5+ pass   (curated standing)
//   Naval base (origin)   4.0+ pass   (footprint class)
//
// CONTEXT. The screen binds DRIVING only. Walking (the subject
// can be seen) and passenger (eyes free) contexts pass every
// subject: needsPortalWhileDriving is the only gate, and
// imagabilityVerdict takes the context explicitly so no caller
// can apply the driving rule to a walker by accident.
//
// RECALIBRATION (Dec 13, 2026, same day — fresh-verify): the
// first cut applied score < bar as a universal portal-or-
// nothing gate on every shelf subject, and silenced ordinary
// landmarks whose only sin was sparse metadata — a single-row
// park, plaza or ruins telling with no topic tags scores
// 2–2.5 and could seat only behind a strong payload that
// usually does not exist. Sparse metadata is not niche: the
// shelf's ordinary subjects are exactly single-row, tagless
// tellings, and a screen that silences them silences real
// places. The portal requirement is therefore scoped to the
// subjects Erik's principle actually names, with several weak
// signals required to coincide (isDesignationLedNiche):
//   - house-class subjects (the Nov 14 portal doctrine; a
//     residence needs seeing), or
//   - registry-designated, designation-led subjects: a
//     landmark_origin / landmark_building telling (or a
//     registry subject with no shelf telling picked), a
//     single-angle shelf, ZERO canonical topics, and no
//     imaginable place-type in the name — designation is the
//     subject's whole claim, with no broader story recorded.
// Everything else seats on its own while driving, however
// sparse its metadata; the register demotion + one-per-drive
// cap (tour.ts) still order designation-led subjects behind
// stronger material, and a canonical topic tag alone takes a
// registry building out of the niche class (the shelf records
// a broader story — Boom & Bust, Navy Century — even when the
// telling is origin-led). The payload strength bar is NOT
// recalibrated: a payload must still clear score >= 4, so
// Famosa Slough (3.0) still fails and Liberty Station,
// Cabrillo and a naval base still pass. The name-type
// footprint is widened in the same pass — station, castle,
// tower, memorial and kin are imaginable as place types, and
// church / chapel / library / ruins and kin join the
// landscape tier — so type recognition is priced wherever
// the name carries it.

import { isHouseStory } from './houseClass';

export type ImagabilityContext = 'driving' | 'walking' | 'passenger';

/** The minimal signal shape recognition judgment needs. Callers enrich from shelf data they hold. */
export interface ImagabilityRef {
  placeKey?: string;
  placeName: string;
  /** The angle that would serve ('' when no shelf telling is picked, e.g. a live-only candidate). */
  angle: string;
  topics: readonly string[];
  /** Every angle on the subject's shelf (versions included; they are folded to base angles here). */
  shelfAngles?: readonly string[];
  tier1?: boolean;
  tier1HouseException?: boolean;
  presence?: 'bound' | 'mixed' | 'safe' | null;
  protectedRegister?: boolean;
  /** In the historic registry by name. Recorded for the reasons list; earns no points. */
  registryDesignated?: boolean;
  houseImportanceVerdict?: 'PROMOTE' | 'SOLID' | 'DEAD WEIGHT' | null;
  /** Places popularity, when the candidate carries it (live-lane recognition evidence). */
  userRatings?: number | null;
}

/** Recognition at or above this line is imaginable from the driver's seat — and portal-payload strength. */
export const IMAGABILITY_BAR = 4;
/** The payload form of the same bar (housePortal.ts): a payload must clear it, link bonus included. */
export const PORTAL_PAYLOAD_STRENGTH_BAR = IMAGABILITY_BAR;
/** A subject link (the house names the person the payload tells) transfers this much recognition. */
export const PORTAL_SUBJECT_LINK_BONUS = 2;

/** Angles whose subject is a person, an event or a culture — imaginable without seeing a building. */
export const STRONGER_ANGLES: ReadonlySet<string> = new Set([
  'landmark_people',
  'landmark_event',
  'landmark_cultural',
  'landmark_legends',
]);

/** Fold a version angle to its base telling (short cut / woven twin suffixes). */
export function imagabilityBaseAngle(angle: string): string {
  let a = angle;
  if (a.endsWith(' (short cut)')) a = a.slice(0, -' (short cut)'.length);
  if (a.endsWith('-woven-v1')) a = a.slice(0, -'-woven-v1'.length);
  return a;
}

/**
 * Canonical topic count: tags that record a broader story.
 * Comma-joined strings are uncanonicalized tranche data, not
 * tags; Architecture alone records the designation-led class.
 */
export function canonicalTopicCount(topics: readonly string[]): number {
  const seen = new Set<string>();
  for (const t of topics) {
    const tag = t.trim();
    if (!tag || tag.includes(',') || tag === 'Architecture') continue;
    seen.add(tag);
  }
  return seen.size;
}

/** Distinct base angles on the shelf, intro/filler rows excluded (they are not the subject's story shelf). */
export function shelfBreadth(shelfAngles: readonly string[] | undefined): number {
  if (!shelfAngles) return 0;
  const seen = new Set<string>();
  for (const a of shelfAngles) {
    const base = imagabilityBaseAngle(a);
    if (!base || base === 'filler' || base === 'filler_hosted' || base.startsWith('neighborhood_intro')) {
      continue;
    }
    seen.add(base);
  }
  return seen.size;
}

function anglePoints(angle: string): number {
  const base = imagabilityBaseAngle(angle);
  if (STRONGER_ANGLES.has(base)) return 3;
  if (base.startsWith('corridor') || base.startsWith('neighborhood_intro')) return 3;
  if (
    base === 'landmark_role' ||
    base === 'landmark_recent' ||
    base === 'landmark_name_origin' ||
    base === 'landmark_sports' ||
    base === 'landmark_music'
  ) {
    return 2;
  }
  if (base === 'landmark_place' || base === 'landmark_surroundings') return 1.5;
  // landmark_origin / landmark_building: the designation- and
  // architecture-led classes. A telling exists; recognition
  // must come from somewhere else.
  if (base === 'landmark_origin' || base === 'landmark_building') return 0.5;
  if (base === '') return 1; // no shelf telling picked — a live telling is not designation-led by construction
  return 1;
}

// Large / type-recognizable footprint: imaginable as a kind of
// place before any telling starts (Erik's naval-base case).
const LARGE_FOOTPRINT =
  /\b(naval base|naval air station|air station|airport|stadium|arena|university|bridge|harbor|harbour|island|mountain|monument|museum|zoo|aquarium|mission|cathedral|basilica|presidio|fort|observatory|lighthouse|shipyard|naval|station|depot|terminal|castle|tower|memorial)\b/;
// Public landscape ground: imaginable, but a small instance
// still needs topic or shelf evidence beside it.
const LANDSCAPE_GROUND =
  /\b(park|beach|canyon|lagoon|slough|lake|river|trail|garden|cemetery|pier|wharf|marina|plaza|market|theatre|theater|hotel|bay|church|chapel|library|ruins|cliff|falls|spring|pond|creek|valley|mesa|summit|shore|coast|dock|boardwalk|promenade|square)\b/;
// A people subject, not a visual object.
const PEOPLE_SUBJECT = /\b(community|tribe|tribal|nation)\b/;
// Working waterfront / industrial type: imaginable as a place type.
const WORKING_TYPE = /\b(boat works|works|factory|cannery|brewery|winery|ranch|farm|mill|mine|quarry)\b/;
// Everyday institution: familiar as a type, unrecognized as
// this instance — a payload by distance, not by strength.
const EVERYDAY_INSTITUTION = /\b(high school|middle school|elementary school)\b/;

export interface RecognitionScore {
  score: number;
  reasons: string[];
}

/** How much of this subject a driver can already picture, priced from shelf signals. See the header. */
export function recognitionScore(ref: ImagabilityRef): RecognitionScore {
  const reasons: string[] = [];
  let score = 0;
  const add = (points: number, reason: string) => {
    if (points === 0) return;
    score += points;
    reasons.push(`${reason} ${points > 0 ? '+' : ''}${points}`);
  };

  if (ref.tier1 || ref.tier1HouseException || ref.houseImportanceVerdict === 'PROMOTE') {
    add(6, 'tier-standing');
  }
  add(anglePoints(ref.angle), `angle:${imagabilityBaseAngle(ref.angle) || 'live'}`);

  const topics = canonicalTopicCount(ref.topics);
  if (topics >= 2) add(2, 'topics>=2');
  else if (topics === 1) add(1, 'topics=1');

  const breadth = shelfBreadth(ref.shelfAngles);
  if (breadth >= 4) add(2, 'shelf>=4-angles');
  else if (breadth >= 2) add(1, 'shelf>=2-angles');

  const strongerOnShelf = ref.shelfAngles
    ? ref.shelfAngles.some(a => STRONGER_ANGLES.has(imagabilityBaseAngle(a)))
    : STRONGER_ANGLES.has(imagabilityBaseAngle(ref.angle));
  if (strongerOnShelf) add(1, 'stronger-angle-on-shelf');

  if (ref.presence === 'bound') add(1, 'presence:bound');
  else if (ref.presence === 'mixed') add(0.5, 'presence:mixed');
  if (ref.protectedRegister) add(1, 'protected-register');

  const name = ref.placeName.toLowerCase();
  if (PEOPLE_SUBJECT.test(name)) add(2.5, 'people-subject-name');
  else if (LARGE_FOOTPRINT.test(name)) add(3.5, 'large-footprint-name');
  else if (LANDSCAPE_GROUND.test(name)) add(1.5, 'landscape-name');
  else if (WORKING_TYPE.test(name)) add(1, 'working-type-name');
  if (EVERYDAY_INSTITUTION.test(name)) add(-3, 'everyday-institution-name');

  if (ref.houseImportanceVerdict === 'SOLID') add(0.5, 'house-importance:solid');
  // DEAD WEIGHT and registry designation earn nothing — named
  // here so the reasons list shows they were read, not missed.
  if (ref.houseImportanceVerdict === 'DEAD WEIGHT') reasons.push('house-importance:dead-weight +0');
  if (ref.registryDesignated) reasons.push('registry-designated +0');

  const ratings = ref.userRatings ?? 0;
  if (ratings >= 2000) add(3, 'user-ratings>=2000');
  else if (ratings >= 500) add(2, 'user-ratings>=500');
  else if (ratings >= 100) add(1, 'user-ratings>=100');

  return { score, reasons };
}

export interface ImagabilityVerdict {
  /** True when the subject may seat in this context without a portal payload. */
  imaginable: boolean;
  /** True only in driving context below the bar: seat only with a portal-strength payload next. */
  needsPortal: boolean;
  score: number;
  reasons: string[];
}

/**
 * The designation-led niche class (Dec 13, 2026
 * recalibration — see the header): the non-house subjects the
 * portal screen binds. Several weak signals must coincide —
 * registry designation, a designation-led telling
 * (landmark_origin / landmark_building, or no shelf telling
 * picked for a registry subject), a single-angle shelf, zero
 * canonical topics, and no imaginable place-type in the name.
 * Any one stronger signal — a topic tag recording a broader
 * story, a second angle, a park / station / museum type in
 * the name — takes the subject out of the class: it is an
 * ordinary landmark with sparse metadata, not a plaque in
 * search of a listener. Tier standing also exempts (curated
 * recognition), as does a stronger telling.
 */
export function isDesignationLedNiche(ref: ImagabilityRef): boolean {
  if (ref.tier1 || ref.tier1HouseException || ref.houseImportanceVerdict === 'PROMOTE') {
    return false;
  }
  if (!ref.registryDesignated) return false;
  const base = imagabilityBaseAngle(ref.angle);
  if (base !== 'landmark_origin' && base !== 'landmark_building' && base !== '') return false;
  if (canonicalTopicCount(ref.topics) > 0) return false;
  if (shelfBreadth(ref.shelfAngles) > 1) return false;
  const name = ref.placeName.toLowerCase();
  if (
    PEOPLE_SUBJECT.test(name) ||
    LARGE_FOOTPRINT.test(name) ||
    LANDSCAPE_GROUND.test(name) ||
    WORKING_TYPE.test(name)
  ) {
    return false;
  }
  return true;
}

/**
 * The screen itself: driving binds, walking/passenger pass
 * (eyes can do the imagining). While driving, a subject
 * needs a portal only when it is house-class or
 * designation-led niche (isDesignationLedNiche) AND below the
 * recognition bar — an ordinary landmark with sparse metadata
 * seats on its own, whatever its score (Dec 13, 2026
 * recalibration; the score still prices portal-payload
 * strength, where the bar binds every payload).
 */
export function imagabilityVerdict(ref: ImagabilityRef, context: ImagabilityContext): ImagabilityVerdict {
  const { score, reasons } = recognitionScore(ref);
  if (context !== 'driving') {
    return { imaginable: true, needsPortal: false, score, reasons: [...reasons, `context:${context}`] };
  }
  if (score >= IMAGABILITY_BAR) {
    return { imaginable: true, needsPortal: false, score, reasons };
  }
  if (isHouseStory(ref)) {
    return { imaginable: false, needsPortal: true, score, reasons: [...reasons, 'house-class'] };
  }
  if (isDesignationLedNiche(ref)) {
    return {
      imaginable: false,
      needsPortal: true,
      score,
      reasons: [...reasons, 'designation-led-niche'],
    };
  }
  return {
    imaginable: true,
    needsPortal: false,
    score,
    reasons: [...reasons, 'ordinary-subject:sparse-metadata-is-not-niche'],
  };
}

/** Driving shorthand: this subject seats only with a portal-strength payload playing next. */
export function needsPortalWhileDriving(ref: ImagabilityRef): boolean {
  return imagabilityVerdict(ref, 'driving').needsPortal;
}

/**
 * Portal-payload strength: the payload's own recognition, plus
 * the subject-link transfer when the house's name itself names
 * the person the payload tells. A neighborhood link transfers
 * nothing — proximity is not strength (the Dec 13 lesson:
 * Famosa Slough and a high school were payloads by distance).
 */
export function portalPayloadStrength(
  ref: ImagabilityRef,
  linkKind: 'subject' | 'neighborhood' | null,
): RecognitionScore {
  const base = recognitionScore(ref);
  if (linkKind !== 'subject') return base;
  return {
    score: base.score + PORTAL_SUBJECT_LINK_BONUS,
    reasons: [...base.reasons, `subject-link +${PORTAL_SUBJECT_LINK_BONUS}`],
  };
}

/** True when this payload clears the strength bar for the link that ties it to the house. */
export function isPortalStrengthPayload(
  ref: ImagabilityRef,
  linkKind: 'subject' | 'neighborhood' | null,
): boolean {
  if (linkKind === null) return false;
  if (isHouseStory(ref)) return false;
  return portalPayloadStrength(ref, linkKind).score >= PORTAL_PAYLOAD_STRENGTH_BAR;
}
