// The shareable answer card's composition (Dec 3, 2026 —
// idea #5 of Erik's "for 5, lets dk all 6": an Ask Miles
// answer as a sendable image).
//
// This module is the card's TEXT: the pure composition of
// what the card says, from the answer the walker actually
// got — never a pre-rendered recommendation (Erik's standing
// shape for QA: Places picks live, answers are composed live;
// a share card renders the answer in hand, nothing else).
// The drawing lives in lookupUi.tsx (canvas, on-device, at
// the tap); the hand-off is the system share sheet. Nothing
// here — and nothing in the drawing — makes a network call:
// the card is composed from the answer object alone.
//
// The sentence splitting below also serves the lookup
// history's lead extraction (lookup.ts): the lead of an
// answer is its first sentence, and the splitter is careful
// with the decimals a rating carries ("4.8" is not a
// sentence boundary).

/** Split prose into sentences, decimal-safe. */
export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') continue;
    const next = clean[i + 1];
    if (next !== undefined && next !== ' ') continue; // "4.8", "example.com" — not a boundary
    let j = i + 1;
    while (j < clean.length && (clean[j] === '"' || clean[j] === '”' || clean[j] === '’' || clean[j] === ')')) j++;
    const sentence = clean.slice(start, j).trim();
    if (sentence) out.push(sentence);
    start = j;
    i = j - 1;
  }
  const tail = clean.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

/** The first `count` sentences of a text, joined — an answer's lead, for cards and history. */
export function firstSentencesOf(text: string, count: number): string {
  return splitSentences(text).slice(0, count).join(' ');
}

export interface ShareCardData {
  /** The place the card is about (the answer's place, or the seat's name when none stands). */
  title: string;
  /** The answer's lead: its first two sentences, capped for the card's face. */
  lead: string;
  /** The answer's source posture, carried onto the card so a shared answer says where it came from. */
  sourceLabel: string | null;
  /** The brand line the card signs with. */
  footer: string;
}

export const SHARE_CARD_FOOTER = 'Ask Miles — Miles, your San Diego tour guide';

const SHARE_CARD_LEAD_MAX = 300;

/**
 * Compose the card's text from one answer. The lead is the
 * answer's own opening — front-loaded by the seat's
 * composition rules, so the card's face is name + verdict
 * already; this function only measures it for the card.
 */
export function composeShareCard(answer: {
  placeName: string | null;
  text: string;
  sourceLabel: 'From the library' | 'Live answer' | null;
}): ShareCardData {
  let lead = firstSentencesOf(answer.text, 2);
  if (lead.length > SHARE_CARD_LEAD_MAX) {
    lead = `${lead.slice(0, SHARE_CARD_LEAD_MAX - 1).trimEnd()}…`;
  }
  return {
    title: answer.placeName ?? 'Ask Miles',
    lead,
    sourceLabel: answer.sourceLabel,
    footer: SHARE_CARD_FOOTER,
  };
}
