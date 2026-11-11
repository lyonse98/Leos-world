// sweeps.mjs — scriptable Gate 1 / Gate 4 text sweeps for the library
// builders (Production Standard, Nov 10, 2026):
//
//   - quoteSpanSweep  (§12/§Q.7 Step 0 line 2 + §6 Quotes wiring):
//     every quotation-mark span in a draft must map to a brief
//     element-10 quotable item or to the term/nickname class —
//     unmapped spans flag automatically for FALSE-VERBATIM review.
//   - spokenFormSweep (P9 + §11.3 I3-T "raw route-label sweep"):
//     frozen library texts are never re-processed by the app's
//     spokenFormText at serve time, so route names must already be
//     in speakable form in the text ("U.S. 395", "Interstate 5",
//     "State Route 163") — raw labels ("US 395", "SR-163", "I-5")
//     flag before render. (The Phase 0 Balboa unit shipped "US 395"
//     frozen — the defect this sweep exists to catch.)
//   - digitLoad (§11.3 I3-T digit-token sweep): counts digit-bearing
//     tokens; heavy raw-digit loads garble a TTS read (the legacy
//     remediation audit found frozen texts carrying 32–51 digits).
//   - initialRuns (§11.3 I3-T + §3.4): consecutive sentences opening
//     with the same word — the persona's ear-candy rule, scripted
//     per PROP-I3 (SETTLED Nov 10, §11.0a: script the scriptable).
//
// All four are FLAGGERS in the style-gate tradition: they emit
// adjudication tickets, never verdicts. Judgment (Gate 2) disposes.

function normSpan(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// ------------------------------------------------------------ quotes

// Quotation spans: straight or curly double-quote pairs. Single
// quotes are not spans (contractions/possessives dominate them).
export function extractQuoteSpans(text) {
  const t = String(text || '');
  const spans = [];
  const re = /"([^"\n]{1,300})"|“([^“”\n]{1,300})”/g;
  let m;
  while ((m = re.exec(t)) !== null) {
    spans.push({ span: (m[1] ?? m[2] ?? '').trim(), index: m.index });
  }
  return spans;
}

// A span is in the term/nickname class when it is explicitly
// declared in the brief's term list, or has the nickname-gloss
// shape (a capitalized name carrying a comma gloss, e.g.
// "Fightertown, USA"), or is a single word. Everything else must
// map to a brief quotable element (§Q.2) — containment either way
// counts (a brief may record the full sentence while the text
// quotes an exact clause of it, per §Q.5 trimming rules; Gate 2
// verifies the wording, the sweep verifies the mapping exists).
function isTermClass(span, termSpans) {
  const n = normSpan(span);
  if (!n) return true;
  if (termSpans.some(ts => normSpan(ts) === n)) return true;
  if (!n.includes(' ')) return true; // single word
  if (/^[A-Z][^"]*,\s*[A-Z]/.test(span.trim())) return true; // nickname + gloss
  return false;
}

export function quoteSpanSweep(text, { quotable = [], termSpans = [] } = {}) {
  const spans = extractQuoteSpans(text);
  const quoteNorms = quotable.map(q => normSpan(typeof q === 'string' ? q : q.text || '')).filter(Boolean);
  const mapped = [];
  const unmapped = [];
  for (const s of spans) {
    const n = normSpan(s.span);
    const hit = quoteNorms.some(q => q && (q.includes(n) || n.includes(q)));
    if (hit) mapped.push(s);
    else if (isTermClass(s.span, termSpans)) mapped.push({ ...s, termClass: true });
    else unmapped.push(s);
  }
  return { spans, mapped, unmapped };
}

// ------------------------------------------------------- spoken form

// Raw route labels that must not survive into a frozen library
// text. "U.S. 395" (periods) is the spoken form and passes; "US 395"
// does not. Bare "PCF" is a label; "P C F" is the spoken form.
const ROUTE_LABEL_PATTERNS = [
  { re: /\bSR-\d+\b/g, label: 'SR-<n>' },
  { re: /\bSR\s\d+\b/g, label: 'SR <n>' },
  { re: /\bCA-\d+\b/g, label: 'CA-<n>' },
  { re: /\bI-\d+\b/g, label: 'I-<n>' },
  { re: /\bUS-\d+\b/g, label: 'US-<n>' },
  { re: /\bUS\s\d+\b/g, label: 'US <n>' },
  { re: /\bPCF\b/g, label: 'PCF' },
];

export function spokenFormSweep(text) {
  const t = String(text || '');
  const hits = [];
  for (const { re, label } of ROUTE_LABEL_PATTERNS) {
    for (const m of t.matchAll(re)) hits.push({ match: m[0], label, index: m.index });
  }
  return hits.sort((a, b) => a.index - b.index);
}

// ------------------------------------------------------------ digits

// Digit-bearing tokens (a token is a whitespace-delimited chunk).
// Years count once each like any other token; the sweep measures
// raw read-aloud load, not date density (A13 covers bare years).
export function digitLoad(text) {
  const tokens = String(text || '').split(/\s+/).filter(Boolean);
  const digitTokens = tokens.filter(tok => /\d/.test(tok));
  return { count: digitTokens.length, tokens: digitTokens };
}

// ------------------------------------------------------ initial runs

// Longest run of consecutive sentences opening with the same word.
export function initialRuns(sentences) {
  const firsts = sentences.map(s => {
    const w = String(s || '').replace(/^[^A-Za-z']+/, '').split(/\s+/)[0] || '';
    return w.toLowerCase().replace(/[^a-z']/g, '');
  });
  let best = { word: null, run: 0 };
  let cur = { word: null, run: 0 };
  for (const w of firsts) {
    if (w && w === cur.word) cur.run += 1;
    else cur = { word: w, run: w ? 1 : 0 };
    if (cur.run > best.run) best = { ...cur };
  }
  return best;
}
