#!/usr/bin/env node
// Build src/data/storyShape.ts — the shape/stats registry for
// the anti-monotony levers (Dec 7, 2026): per shelf row, the
// telling's LENGTH CLASS (the audits' bands on the app's own
// text estimate), its NARRATIVE SHAPE CLASS (the levers
// audit's mechanical classifier, ported verbatim), and its
// PRESENCE BAND (the audits' presence measures read as a
// band). The drive-arc lever sequences by these tags; the
// register assignment that pairs with them is doctrine, and
// lives in src/core/tellingTags.ts.
//
// CLASSIFIER (the audit's, antimonotony-probe-2026-12-07/
// shape-classify.py — precedence order, mechanically
// checkable surface marks only):
//   QUESTION-LED  a '?' inside the first two sentences
//   PLAQUE        sentence 1 carries a year, or matches a
//                 definition/founding opener
//   THEN-NOW      a year anywhere plus an explicit
//                 present-day pivot (today / still stands /
//                 remains / …)
//   SCENE         a present-tense scene verb in sentence 1
//                 and no year in the first two sentences
//   CHRONICLE     everything else (past-tense default)
// In-medias-res, single-object close-up, and day-in-the-life
// have no reliable surface mark at this scale and are NOT
// guessed — they fall into CHRONICLE/SCENE, as the audit
// states. Markdown title lines are stripped first (desk
// texts carry them).
//
// PRESENCE (the retell audits' measures, as a band): beats =
// contingent address (sentences carrying second person),
// an asked question, a first-person reaction marker.
//   zero     no beats at all — the A9 fail shape
//   present  score >= 6 on the audits' 0–9 shape (question
//            2, address 2/1, reaction 2, any first person 1,
//            drumbeat share 1, non-plaque hook 1)
//   thin     anything between
//
// LENGTH: the app's own estimator (utils/geo
// estimateSpeechDurationS: clamp(chars / 13, 5, 300))
// priced on the row's text, banded short < 75 s,
// mid 75–130 s, long > 130 s.
//
// STATE GATE (Step Zero, Dec 5, 2026 — the house pattern):
// a row enters only on positive evidence of audio state —
// a non-empty audio_path. Text-state rows are the seat's,
// never the tour's, and this registry is a tour surface.
//
// DETERMINISTIC: tellings sorted by key, values
// JSON-encoded, the generated header carries only counts
// and the input's name (no timestamps). Same export in →
// byte-identical file out.
//
// Usage: node scripts/route-mode/build-story-shape.mjs
//   [export-path] [out-path]
// Defaults: ../../library-site/data/exports/
// <EXPORT_OF_RECORD> and src/data/storyShape.ts, relative
// to the repo root (the workspace layout).

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

// The custody export of record — the same snapshot
// build-story-dates.mjs names. Advance deliberately, with
// that generator, when the library program closes a wave.
const EXPORT_OF_RECORD = 'shelf-export-2026-12-06-post-paste.json';

const exportPath =
  process.argv[2] ?? join(repoRoot, '..', 'library-site', 'data', 'exports', EXPORT_OF_RECORD);
const outPath = process.argv[3] ?? join(repoRoot, 'src', 'data', 'storyShape.ts');

// ── The classifier (ported from the audit's probe) ───────
const YEAR = /\b(1[5-9]\d\d|20[0-2]\d)\b/;
const PLAQUE_OPEN =
  /\b(is|was) (a|an|the) \w+|was (built|founded|established|opened|completed|dedicated)|\b(built|founded|established|opened|completed|dedicated) in \d{4}/i;
const PRESENT =
  /\b(is|are|stands|sits|rises|runs|stretches|faces|holds|begins|starts|waits|climbs|looks|meets|greets|crosses|carries|watches|keeps|takes|makes|gives|comes|goes|lies|flows|ends|opens|fills|marks|tells)\b/i;
const NOW_PIVOT =
  /\b(today|nowadays|these days|still stands|still serves|remains|to this day|a century later|decades later)\b/i;

function clean(t) {
  return String(t ?? '')
    .replace(/^#.*$/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}
function sentences(t) {
  return t.split(/(?<=[.!?])\s+/).filter(p => p.length > 2);
}
function classifyShape(s) {
  if (s.length === 0) return 'chronicle';
  const head = s.slice(0, 2).join(' ');
  if (head.includes('?')) return 'question-led';
  if (YEAR.test(head) || PLAQUE_OPEN.test(s[0])) return 'plaque';
  const whole = s.join(' ');
  if (YEAR.test(whole) && NOW_PIVOT.test(whole)) return 'then-now';
  if (PRESENT.test(s[0]) && !YEAR.test(head)) return 'scene';
  return 'chronicle';
}

// ── Presence (the audits' measures) ──────────────────────
const ADDRESS = /\byou(r|rs|rself|’re|re)?\b/i;
const REACTION =
  /\bI (still|really|always|never tire|love|admire|appreciate|find myself|can't|cannot|must admit|confess|shake my head)\b/;
function presenceBand(s, shape) {
  const addressBeats = s.filter(x => ADDRESS.test(x)).length;
  const hasQuestion = s.some(x => x.includes('?'));
  const hasReaction = s.some(x => REACTION.test(x));
  const hasFirstPerson = s.some(x => /\bI\b/.test(x));
  const shortShare = s.length ? s.filter(x => x.split(/\s+/).length <= 6).length / s.length : 0;
  const beats = (addressBeats > 0 ? 1 : 0) + (hasQuestion ? 1 : 0) + (hasReaction ? 1 : 0);
  if (beats === 0) return 'zero';
  const score =
    (hasQuestion ? 2 : 0) +
    (addressBeats >= 2 ? 2 : 1) +
    (hasReaction ? 2 : 0) +
    (hasFirstPerson ? 1 : 0) +
    (shortShare >= 0.1 ? 1 : 0) +
    (shape !== 'plaque' ? 1 : 0);
  return score >= 6 ? 'present' : 'thin';
}

// ── Length (the app's own estimator, mirrored) ───────────
function estimateSpeechDurationS(text) {
  return Math.min(300, Math.max(5, text.length / 13));
}
function lengthClassOfSec(sec) {
  if (sec < 75) return 'short';
  if (sec <= 130) return 'mid';
  return 'long';
}

// ── Build ────────────────────────────────────────────────
const corpus = JSON.parse(readFileSync(exportPath, 'utf8'));
if (!Array.isArray(corpus)) throw new Error(`story-shape: export ${exportPath} is not a row array`);

const entries = new Map();
for (const row of corpus) {
  // Step Zero state gate: audio rows only, on positive
  // evidence (a non-empty path). A text-state row never
  // enters a tour surface.
  if (typeof row.audio_path !== 'string' || row.audio_path.trim().length === 0) continue;
  const key = `${row.place_key}|${row.angle}`;
  if (entries.has(key)) throw new Error(`story-shape: duplicate row key ${key} in the export`);
  const text = clean(row.story_text);
  const s = sentences(text);
  const shape = classifyShape(s);
  entries.set(key, {
    lengthClass: lengthClassOfSec(estimateSpeechDurationS(text)),
    shapeClass: shape,
    presenceBand: presenceBand(s, shape),
  });
}

const keys = [...entries.keys()].sort();
const lines = keys.map(k => `  ${JSON.stringify(k)}: ${JSON.stringify(entries.get(k))},`);
const out = `// GENERATED — do not hand-edit. Built by
// scripts/route-mode/build-story-shape.mjs from
// ${EXPORT_OF_RECORD} (${keys.length} audio rows, the
// Dec 6, 2026 post-paste export of record). Per telling:
// its length class (the audits' bands on the app's text
// estimate), its narrative shape class (the levers audit's
// mechanical classifier), and its presence band (the
// audits' presence measures). The drive-arc lever reads
// these tags; the register doctrine that pairs with them
// lives in src/core/tellingTags.ts.

export interface StoryShapeEntry {
  lengthClass: 'short' | 'mid' | 'long';
  shapeClass: 'question-led' | 'plaque' | 'then-now' | 'scene' | 'chronicle';
  presenceBand: 'zero' | 'thin' | 'present';
}

/** place_key + '|' + angle → shape entry. */
export const STORY_SHAPE: Record<string, StoryShapeEntry> = {
${lines.join('\n')}
};

/**
 * A row absent from the registry (produced after the
 * export of record, not yet regenerated in) reads as the
 * neutral middle on every axis — mid length, chronicle
 * shape, thin presence — so the arc preference treats an
 * unknown telling as an ordinary one, never as a clash or
 * a cure. The safe direction, as everywhere in this app.
 */
export function storyShapeFor(placeKey: string, angle: string): StoryShapeEntry {
  return (
    STORY_SHAPE[\`\${placeKey}|\${angle}\`] ?? { lengthClass: 'mid', shapeClass: 'chronicle', presenceBand: 'thin' }
  );
}
`;
writeFileSync(outPath, out);
console.log(`story-shape: wrote ${keys.length} entries to ${outPath}`);
