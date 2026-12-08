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
