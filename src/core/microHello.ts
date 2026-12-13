// The micro-hello (Dec 8, 2026 — Erik's ruling, the
// drive-fixes build): the forced first intro's bottom rung.
// When every higher rung of the opening cascade has missed —
// live failed or timed out, the shelf fallback nulled, and
// the floor's shelf forms are absent or unservable — the
// opening still may not resolve with no situating at all.
// The hello is the smallest honest form: ONE sentence, the
// area name slotted into a templated line, synthesized live
// at the serve edge (the item is a synth item; no shelf asset
// exists and none could — a hello must exist for every start
// area, including ones whose intro material is exhausted).
//
// Heard state cannot block it: the hello repeats nothing but
// the greeting itself, so the anti-repeat doctrine has
// nothing to protect. It claims nothing but the area's name —
// the name the reverse geocoder gave for the ground the
// driver is on — so it needs no fact pack and no generation
// call, and it cannot be tale-locked, stale-judged into a
// retelling, or fitted. Earl-free, as all freeform welcome
// material is.
//
// The Dec 13, 2026 correction: the hello is templated TEXT,
// but sounding it still needed a live TTS call — and that
// day the whole live lane was dead (the Gemini key had been
// blocked as leaked; see gemini.ts), so the dequeue-rescue
// hello died attempts-exhausted and the first story was a
// house. "Cannot lose a generation race" was true of the
// text and false of the synthesis. The floor therefore has
// a pre-rendered rung beneath the synth rung: when
// synthesis is known dead (and no cached synthesis of this
// exact line is on-device), a stored greeting clip sounds
// instead — it cannot name the place, but a greeting ALWAYS
// sounds, which is the floor's invariant. A synth hello
// that dies anyway (death not known ahead) gets the same
// clip as a second chance at its settle (tour.ts). The
// named-place situating in a dead-lane opening is carried
// by the shelf welcome itself, whose opening judging no
// longer stale-drops it at centroid distance (see
// openingShelfWelcomeStale below); the clip is the last
// rung, not the plan. Asset debt, named honestly: two or
// three generic situating clips ("that was your starting
// neighbourhood going by…") under miles/intros/ would let
// this rung situate without naming; until they are
// rendered, the existing fresh-greeting clips are the
// strongest stored voice available.
//
// Two framings, matching the welcome machinery's own pair:
// arrival (the driver is in the area; the tour's first
// hello) and pass-by (the opening welcome died at dequeue
// after the driver had left the ground; the hello names the
// place as it went by — see the floor's dequeue jurisdiction
// in tour.ts).
//
// Rotation: a small set of phrasings per framing, picked by
// a stable hash of the caller's rotation key (area + day),
// so the same start does not repeat the same line on
// consecutive days and a tour never hears two forms of it.
// One template is daypart-aware ("Morning — it's Miles…").

export type MicroHelloFraming = 'arrival' | 'passby';

const ARRIVAL_TEMPLATES: readonly string[] = [
  "Hey — it's Miles, welcome to {name}; let's get started.",
  "{daypart} — it's Miles, welcome to {name}; let's roll.",
  "Hey, it's Miles — welcome to {name}, and let's see what this ground has to tell us.",
  "It's Miles — welcome to {name}, let's get going.",
];

const PASSBY_TEMPLATES: readonly string[] = [
  "Hey, it's Miles — that was {name} going by, so let's keep rolling.",
  "It's Miles — {name} just went by behind us, and there's plenty ahead.",
  "That was {name} back there — it's Miles, and let's see what's ahead.",
];

/** The daypart word for a local hour: Morning / Afternoon / Evening. */
export function daypartWordForHour(hour: number): string {
  if (hour < 12) return 'Morning';
  if (hour < 17) return 'Afternoon';
  return 'Evening';
}

function hashKey(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) {
    h ^= key.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * The hello's text for an area. `rotationKey` should carry
 * the area and the day (the caller passes both), so the pick
 * is stable within a day and rotates across days.
 */
export function microHelloText(
  name: string,
  framing: MicroHelloFraming,
  daypartWord: string,
  rotationKey: string,
): string {
  const templates = framing === 'passby' ? PASSBY_TEMPLATES : ARRIVAL_TEMPLATES;
  const template = templates[hashKey(rotationKey) % templates.length];
  return template.replace('{name}', name).replace('{daypart}', daypartWord);
}

/**
 * Which voice the hello sounds in (Dec 13, 2026). Pure.
 * A cached synthesis of the exact line outranks everything
 * (it names the place and needs no network); live synthesis
 * next, while the lane is not known dead; the pre-rendered
 * greeting clip last — the rung that cannot die with the
 * live lane.
 */
export type MicroHelloVoice = 'cached-synth' | 'synth' | 'clip';

export function microHelloVoice(input: {
  cachedSynthesisOnDevice: boolean;
  synthesisLaneDead: boolean;
}): MicroHelloVoice {
  if (input.cachedSynthesisOnDevice) return 'cached-synth';
  if (input.synthesisLaneDead) return 'clip';
  return 'synth';
}

/**
 * Is the OPENING shelf welcome stale at dequeue (Dec 13,
 * 2026)? Pure geometry, mirroring judgeStory's library arm.
 *
 * The Dec 13 shape: the fitted Midway District greet
 * (short cut) committed 11 s after the tap and
 * stale-dropped the same second at 1,756 m from its
 * centroid pin — judged on the EXITED arm (area resolved
 * onward / anchor astern) against the freeway ceiling
 * (1,500 m), even though the driver had STARTED inside
 * Midway and the boundary distance was only ~556 m. The
 * exited arm's ceiling exists for mid-tour welcomes held
 * long in a queue; the opening welcome is definitionally
 * a crossing in progress — the tour began on that ground —
 * so it is judged by the boundary law (distance past the
 * footprint edge against the telling's own reach), exactly
 * as the entry-anchored variant already is. The bound
 * still bites: the Dec 8 shape (fitted welcome held behind
 * a 207 s corridor telling, 7,605 m out, boundary distance
 * ~6,405 m) remains stale and takes the rescue hello.
 * Mid-tour shelf welcomes keep the historical law verbatim
 * (crossing → boundary, exited → ceiling-capped centroid).
 */
export function shelfWelcomeStale(input: {
  isOpeningWelcome: boolean;
  isEntryVariant: boolean;
  crossingInProgress: boolean;
  distM: number;
  footprintRadiusM: number;
  reachM: number;
  cappedReachM: number;
}): boolean {
  const boundaryDistM = Math.max(0, input.distM - input.footprintRadiusM);
  if (input.isEntryVariant || input.isOpeningWelcome || input.crossingInProgress) {
    return boundaryDistM > input.reachM;
  }
  return input.distM > input.cappedReachM;
}
