#!/usr/bin/env node
// Build src/data/storyTales.ts — the tale registry for the
// cross-lane tale lockout (Dec 2, 2026; Erik's ruling: "Fix both —
// tale lockout + data repair", on the duplicate-content diagnosis).
//
// A "tale" is one underlying story: the Chicano Park takeover is
// one tale whether the I-5 North corridor base telling, its short
// cut, the downtown-approach corridor telling, or the Barrio Logan
// neighborhood intro tells it. The diagnosis found the lanes keep
// separate books, so two lanes could tell the same tale back to
// back in one tour. The registry gives every shelf row that shares
// a tale one tale id; tour.ts locks a tale for the rest of the tour
// once it has sounded, in every lane.
//
// DERIVATION (two tiers — soft evidence never chains):
//   Tier 1, HARD CORES (exact evidence; transitive closure safe):
//     R1  byte-identical story text (md5) under any keys — the
//         diagnosis's Class-2 seat-by-copy duplicates and the
//         Class-3 identical greet/intro pairs.
//     R2  the diagnosis's same-place near-verbatim defect pairs
//         (containment >= 0.90 at similar length), from
//         clusters.json defect_pairs.
//     R3  version families: a ' (short cut)' or '-woven-v1' angle
//         joins its base angle's core (a re-cut of the same tale).
//   Tier 2, SCOPE-GATED MERGES between the ORIGINAL Tier-1 cores
//   only (centroid TF-IDF cosine + CSV topic + parse scope):
//     stretch   both cores carry corridor rows on the same stretch
//               (same road, same endpoint pair, either direction):
//               cosine >= 0.14 with a shared corridor topic, or
//               >= 0.25. (The Naval Base pair measured 0.166 with
//               the shared topic "Navy Century".)
//     endpoint  one core's corridor segment names a place the
//               other core holds rows for: >= 0.26, or >= 0.20
//               with a shared topic. (The Chicano Park pair —
//               corridor core vs the Barrio Logan intro core —
//               measured ~0.38.)
//     sameplace cores sharing a place_key: >= 0.30.
//     global    anything else: >= 0.34 AND a distinctive-term rule
//               (>= 2 shared terms with corpus DF <= 12 whose DFs
//               sum to <= 14, or >= 3 such terms).
//   Every Tier-2 decision is made against Tier-1 core profiles
//   only, so a soft match can never become a bridge for the next
//   one (an earlier union-find over row pairs chained the whole
//   waterfront into one 104-row "tale"; the two-tier shape caps
//   the largest tale at 16 rows on the current shelf).
//
// Rows in no multi-row tale are ABSENT from the map: a singleton
// row's tale is itself, already governed by the subject/place
// heard machinery; the registry only needs the shared tales.
//
// SIGNATURES: per tale, the terms that identify it in a fresh
// text (live generation): terms appearing in >= 2 member texts
// with corpus DF <= 40, plus terms with DF <= 6 in >= 1 member;
// ranked by coverage/sqrt(DF), capped at 12, each with its DF.
// The runtime matcher (src/core/taleLockout.ts) scores
// sum(1/sqrt(DF)) over signature hits. Measured against the
// generated registry on this shelf (Dec 2, 2026): at the
// REJECT bar (score >= 0.75, hits >= 2), 2,405 of 2,431 member
// rows self-identify to their own tale (98.9%), 3 to a wrong
// one (0.1%), 23 to none; at the STAMP bar (score >= 0.90,
// hits >= 3), 168 of 2,419 singleton rows match some tale
// (6.9%) — an overestimate for live texts, which are shorter
// than shelf texts, and many matches are true relations the
// clustering conservatively left separate. The matcher is
// only ever consulted against tales already told in the tour
// (rejection) or to label a telling that is sounding anyway
// (stamping), so both failure directions land on variety,
// never on the shelf-side lockout, which is exact.
// LABELS: the representative member's place name plus the
// tale's top signature terms — the CSV topics are a genre
// taxonomy (the Chicano Park tale's members all carry the
// topic "Highway"), so a shared topic never names a tale.
//
// Inputs (fail-closed — a missing or inconsistent input aborts
// the build and writes nothing):
//   ~/workspace/leos-world/story-tags.csv            (the registry's
//     row universe + topics — the tagging ledger is the universe
//     source, as for routeTags/storyRegions)
//   ~/workspace/leos-world/duplicate-content-diagnosis-2026-12-02/
//     library-texts.json                             (shelf texts)
//     clusters.json                                  (defect_pairs)
// The texts snapshot was taken at diagnosis time; the data repair
// (Dec 2, 2026) retired duplicate registrations from the ledger
// after the snapshot. Texts for rows the ledger no longer carries
// are excluded (they cannot be served); a ledger row with NO text
// in the snapshot is drift and aborts the build. Defect pairs
// touching a retired row are moot and skipped (counted below).
// The tokenizer and stopword list below MUST match
// src/core/taleLockout.ts (the runtime matcher tokenizes live
// text the same way this script tokenizes shelf text).

import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const wsRoot = join(repoRoot, '..');
const csvPath = process.argv[2] ?? join(wsRoot, 'story-tags.csv');
const diagDir = process.argv[3] ?? join(wsRoot, 'duplicate-content-diagnosis-2026-12-02');
const outPath = process.argv[4] ?? join(repoRoot, 'src', 'data', 'storyTales.ts');

function fail(message) {
  throw new Error(`build-story-tales: ${message}`);
}

// --- CSV (same minimal parser as build-story-regions.mjs) ---
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((v) => v.trim().length > 0)) rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  const header = rows[0];
  return rows.slice(1).map((parts) => {
    const o = {};
    header.forEach((h, idx) => { o[h] = parts[idx] ?? ''; });
    return o;
  });
}

let csvRows;
let texts;
let clustersData;
try {
  csvRows = parseCsv(readFileSync(csvPath, 'utf8'));
} catch {
  fail(`cannot read the story tags CSV at ${csvPath}`);
}
try {
  texts = JSON.parse(readFileSync(join(diagDir, 'library-texts.json'), 'utf8'));
  clustersData = JSON.parse(readFileSync(join(diagDir, 'clusters.json'), 'utf8'));
} catch {
  fail(`cannot read the diagnosis artifacts under ${diagDir} (library-texts.json / clusters.json)`);
}
if (!Array.isArray(texts) || texts.length === 0) fail('library-texts.json is empty or malformed');
if (!Array.isArray(clustersData?.defect_pairs)) fail('clusters.json carries no defect_pairs list');

const keyOf = (placeKey, angle) => `${placeKey}|${angle}`;
const csvKeys = new Set(csvRows.map((r) => keyOf(r.place_key, r.angle)));
const textByKey = new Map(texts.map((r) => [keyOf(r.place_key, r.angle), r]));
for (const k of csvKeys) {
  if (!textByKey.has(k)) fail(`row in story-tags.csv but not in library-texts.json: ${k}`);
}
const retiredTexts = texts.filter((r) => !csvKeys.has(keyOf(r.place_key, r.angle)));
texts = texts.filter((r) => csvKeys.has(keyOf(r.place_key, r.angle)));

// ── State gate (§13 Step Zero, Dec 5, 2026) ────────────────
// A tour surface: the registry generates from the AUDIO state
// only, fail-closed. When story-tags.csv carries an audio_path
// column, the universe narrows to the rows with positive
// evidence (a non-empty audio_path) — a text-state row forms
// no tale, joins no core, and stamps no signature. A ledger
// with no such column predates text-state rows (every row on
// it is audio by fact) and passes whole. The consistency
// checks above deliberately run over the whole ledger first:
// a text row's snapshot text is bookkeeping, not a surface.
if (csvRows.length > 0 && 'audio_path' in csvRows[0]) {
  const audioKeys = new Set(
    csvRows
      .filter((r) => (r.audio_path ?? '').trim().length > 0)
      .map((r) => keyOf(r.place_key, r.angle)),
  );
  const before = texts.length;
  texts = texts.filter((r) => audioKeys.has(keyOf(r.place_key, r.angle)));
  if (texts.length < before) {
    console.log(`build-story-tales: state gate excluded ${before - texts.length} text-state row(s) (no audio_path)`);
  }
}

const topicsOf = new Map(csvRows.map((r) => [keyOf(r.place_key, r.angle), (r.topics ?? '').trim() ? [r.topics.trim()] : []]));
const nameOf = new Map(texts.map((r) => [keyOf(r.place_key, r.angle), r.place_name]));

// --- Tokenizer (must match src/core/taleLockout.ts) ---
const STOPWORDS = new Set(('the of and a an to in on at for with by from as is was were are be been it its this that these those there here he she they we you his her their our your him them who whom which when where what not no yes but or so if than then too very can could would should had has have having do does did done one two three four five six seven eight nine ten first second third new now just like over under more most other some any only also back years year day days time way ways part parts place city town street streets road avenue boulevard park point north south east west san diego california america american around along across behind front left right side end since before after during through between within without upon among toward towards against beyond plus except until per via off out up down about into again further once').split(/\s+/));
function tokens(text) {
  const out = [];
  for (const m of text.toLowerCase().matchAll(/[a-z][a-z0-9']{3,}/g)) {
    const w = m[0].replace(/'/g, '');
    if (w.length >= 4 && !STOPWORDS.has(w)) out.push(w);
  }
  return out;
}

const N = texts.length;
const df = new Map();
const rowTokens = new Map();
const rowTf = new Map();
for (const r of texts) {
  const key = keyOf(r.place_key, r.angle);
  const toks = tokens(r.story_text);
  const set = new Set(toks);
  rowTokens.set(key, set);
  const tf = new Map();
  for (const w of toks) tf.set(w, (tf.get(w) ?? 0) + 1);
  rowTf.set(key, tf);
  for (const w of set) df.set(w, (df.get(w) ?? 0) + 1);
}
const idf = (w) => Math.log((N + 1) / ((df.get(w) ?? 0) + 1)) + 1;
function vecOf(tfMap) {
  const v = new Map();
  let norm = 0;
  for (const [w, c] of tfMap) {
    const x = (1 + Math.log(c)) * idf(w);
    v.set(w, x);
    norm += x * x;
  }
  return { v, norm: Math.sqrt(norm) };
}
function cosVec(A, B) {
  let dot = 0;
  const [small, big] = A.v.size < B.v.size ? [A.v, B.v] : [B.v, A.v];
  for (const [w, x] of small) {
    const y = big.get(w);
    if (y) dot += x * y;
  }
  return dot / (A.norm * B.norm);
}

// --- Tier 1: hard cores ---
const parent = new Map();
function find(x) {
  let r = x;
  while (parent.get(r) !== r) r = parent.get(r);
  let y = x;
  while (parent.get(y) !== r) { const n = parent.get(y); parent.set(y, r); y = n; }
  return r;
}
function union(a, b) {
  const ra = find(a);
  const rb = find(b);
  if (ra !== rb) parent.set(ra, rb);
}
const allKeys = texts.map((r) => keyOf(r.place_key, r.angle));
for (const k of allKeys) parent.set(k, k);
// R1: byte-identical text.
const byHash = new Map();
for (const r of texts) {
  const key = keyOf(r.place_key, r.angle);
  const h = createHash('md5').update(r.story_text).digest('hex');
  if (byHash.has(h)) union(byHash.get(h), key);
  else byHash.set(h, key);
}
// R2: diagnosis defect pairs (same-place near-verbatim). A pair
// touching a row the data repair retired is moot — skipped.
let skippedDefectPairs = 0;
for (const triple of clustersData.defect_pairs) {
  const [pk, a1, a2] = triple;
  const k1 = keyOf(pk, a1);
  const k2 = keyOf(pk, a2);
  if (!parent.has(k1) || !parent.has(k2)) { skippedDefectPairs++; continue; }
  union(k1, k2);
}
// R3: version families.
for (const k of allKeys) {
  const bar = k.lastIndexOf('|');
  const pk = k.slice(0, bar);
  const ang = k.slice(bar + 1);
  if (ang.endsWith('-woven-v1')) {
    const b = keyOf(pk, ang.slice(0, -'-woven-v1'.length));
    if (parent.has(b)) union(k, b);
  }
  if (ang.endsWith(' (short cut)')) {
    const b = keyOf(pk, ang.slice(0, -' (short cut)'.length));
    if (parent.has(b)) union(k, b);
  }
}
const cores = new Map();
for (const k of allKeys) {
  const r = find(k);
  if (!cores.has(r)) cores.set(r, []);
  cores.get(r).push(k);
}

// --- Core profiles ---
function parseSegment(pk) {
  const m = pk.match(/^(.+?) (north|south|east|west): (.+?) to (.+)$/);
  if (!m) return null;
  return { stretch: `${m[1]}|${[m[3], m[4]].sort().join('|')}`, endpoints: [m[3], m[4]] };
}
const isCorridorAngle = (ang) => ang === 'corridor' || /^corridor-\d+$/.test(ang);
function coreProfile(members) {
  const tfSum = new Map();
  const tokSet = new Set();
  const places = new Set();
  const stretches = new Set();
  const endpointPlaces = new Set();
  const corridorTopics = new Set();
  const allTopics = new Set();
  for (const k of members) {
    for (const [w, c] of rowTf.get(k)) tfSum.set(w, (tfSum.get(w) ?? 0) + c / members.length);
    for (const w of rowTokens.get(k)) tokSet.add(w);
    const bar = k.lastIndexOf('|');
    const pk = k.slice(0, bar);
    const ang = k.slice(bar + 1);
    places.add(pk);
    for (const t of topicsOf.get(k) ?? []) allTopics.add(t);
    const seg = parseSegment(pk);
    if (seg && isCorridorAngle(ang)) {
      stretches.add(seg.stretch);
      for (const e of seg.endpoints) endpointPlaces.add(e);
      for (const t of topicsOf.get(k) ?? []) corridorTopics.add(t);
    }
  }
  return { members, vec: vecOf(tfSum), tokSet, places, stretches, endpointPlaces, corridorTopics, allTopics };
}
const profiles = new Map([...cores.entries()].map(([root, members]) => [root, coreProfile(members)]));

function scopeBetween(A, B) {
  for (const s of A.stretches) if (B.stretches.has(s)) return 'stretch';
  for (const p of B.places) if (A.endpointPlaces.has(p)) return 'endpoint';
  for (const p of A.places) if (B.endpointPlaces.has(p)) return 'endpoint';
  for (const p of A.places) if (B.places.has(p)) return 'sameplace';
  return 'global';
}
function distinctiveOk(A, B) {
  let lo12 = 0;
  let sum = 0;
  const small = A.tokSet.size < B.tokSet.size ? A.tokSet : B.tokSet;
  const other = small === A.tokSet ? B.tokSet : A.tokSet;
  for (const w of small) {
    const d = df.get(w) ?? 0;
    if (d <= 12 && other.has(w)) { lo12++; sum += d; }
  }
  return (lo12 >= 2 && sum <= 14) || lo12 >= 3;
}
function mergeOk(A, B) {
  const scope = scopeBetween(A, B);
  const cos = cosVec(A.vec, B.vec);
  if (scope === 'stretch') {
    const sharedTopic = [...A.corridorTopics].some((t) => B.corridorTopics.has(t));
    return (cos >= 0.14 && sharedTopic) || cos >= 0.25;
  }
  if (scope === 'endpoint') {
    const sharedTopic = [...A.allTopics].some((t) => B.allTopics.has(t));
    return cos >= 0.26 || (cos >= 0.20 && sharedTopic);
  }
  if (scope === 'sameplace') return cos >= 0.30;
  return cos >= 0.34 && distinctiveOk(A, B);
}

// --- Tier 2: merges over original cores only ---
const cParent = new Map([...cores.keys()].map((r) => [r, r]));
function cFind(x) {
  let r = x;
  while (cParent.get(r) !== r) r = cParent.get(r);
  let y = x;
  while (cParent.get(y) !== r) { const n = cParent.get(y); cParent.set(y, r); y = n; }
  return r;
}
function cUnion(a, b) {
  const ra = cFind(a);
  const rb = cFind(b);
  if (ra !== rb) cParent.set(ra, rb);
}
const pairCandidates = new Map();
function addPair(a, b) {
  if (a === b) return;
  if (!pairCandidates.has(a)) pairCandidates.set(a, new Set());
  pairCandidates.get(a).add(b);
}
const byStretch = new Map();
const byPlace = new Map();
const byEndpoint = new Map();
for (const [root, P] of profiles) {
  for (const s of P.stretches) { if (!byStretch.has(s)) byStretch.set(s, []); byStretch.get(s).push(root); }
  for (const p of P.places) { if (!byPlace.has(p)) byPlace.set(p, []); byPlace.get(p).push(root); }
  for (const e of P.endpointPlaces) { if (!byEndpoint.has(e)) byEndpoint.set(e, []); byEndpoint.get(e).push(root); }
}
for (const roots of byStretch.values()) for (let i = 0; i < roots.length; i++) for (let j = i + 1; j < roots.length; j++) addPair(roots[i], roots[j]);
for (const roots of byPlace.values()) for (let i = 0; i < roots.length; i++) for (let j = i + 1; j < roots.length; j++) addPair(roots[i], roots[j]);
for (const [place, roots] of byEndpoint) {
  const owners = byPlace.get(place) ?? [];
  for (const r of roots) for (const o of owners) addPair(r, o);
}
const termCores = new Map();
for (const [root, P] of profiles) {
  for (const w of P.tokSet) {
    if ((df.get(w) ?? 0) <= 12) {
      if (!termCores.has(w)) termCores.set(w, []);
      termCores.get(w).push(root);
    }
  }
}
for (const roots of termCores.values()) {
  if (roots.length > 60) continue;
  for (let i = 0; i < roots.length; i++) for (let j = i + 1; j < roots.length; j++) addPair(roots[i], roots[j]);
}
for (const [a, bs] of pairCandidates) {
  for (const b of bs) {
    if (mergeOk(profiles.get(a), profiles.get(b))) cUnion(a, b);
  }
}

// --- Final tales ---
const taleClusters = new Map();
for (const [root, members] of cores) {
  const fr = cFind(root);
  if (!taleClusters.has(fr)) taleClusters.set(fr, []);
  taleClusters.get(fr).push(...members);
}
const multi = [...taleClusters.values()].filter((c) => c.length > 1);
multi.forEach((c) => c.sort());
multi.sort((a, b) => (a[0] < b[0] ? -1 : 1));

function slugFor(repKey) {
  return `tale:${repKey.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`;
}
const storyTales = {};
const taleLabels = {};
const taleSignatures = {};
const seenIds = new Set();
for (const members of multi) {
  const rep = members[0];
  const taleId = slugFor(rep);
  if (seenIds.has(taleId)) fail(`tale id collision on ${taleId}`);
  seenIds.add(taleId);
  for (const k of members) storyTales[k] = taleId;
  // Signature terms.
  const coverage = new Map();
  for (const k of members) for (const w of rowTokens.get(k)) coverage.set(w, (coverage.get(w) ?? 0) + 1);
  // Signature terms, ranked by coverage/sqrt(df) — the terms a
  // retelling is most likely to reuse, weighted by how
  // identifying they are. (Rarity-first ranking crowded the
  // signature with one-member rarities and cut the tale's own
  // name-bearing terms — 'mario'/'chicano' ranked below the cap
  // for the Chicano Park tale under it.)
  const terms = [];
  for (const [w, cov] of coverage) {
    const d = df.get(w);
    if ((cov >= 2 && d <= 40) || (cov >= 1 && d <= 6)) terms.push([w, d, cov]);
  }
  terms.sort((a, b) => b[2] / Math.sqrt(b[1]) - a[2] / Math.sqrt(a[1]) || a[1] - b[1] || (a[0] < b[0] ? -1 : 1));
  const sig = terms.slice(0, 12).map(([w, d]) => [w, d]);
  taleSignatures[taleId] = sig;
  // Label: the representative's place name plus the tale's most
  // identifying terms. (The CSV topics are a genre taxonomy —
  // the Chicano tale's members all carry the topic "Highway",
  // DF 702 — so a shared topic names a genre, not a tale, and
  // is never used as the label.)
  const top = sig.slice(0, 3).map(([w]) => w).join(', ');
  taleLabels[taleId] = top ? `${nameOf.get(rep)} (${top})` : nameOf.get(rep);
}

const clusteredRows = Object.keys(storyTales).length;
const largest = Math.max(...multi.map((c) => c.length));
const sortedTales = {};
for (const k of Object.keys(storyTales).sort()) sortedTales[k] = storyTales[k];

const out = `// GENERATED by scripts/route-mode/build-story-tales.mjs — do not edit by hand.
// The tale registry for the cross-lane tale lockout (Dec 2, 2026):
// rows that tell the same underlying tale share one tale id, across
// places, angles, and directions. Only rows in a multi-row tale are
// listed; an unlisted row's tale is itself. Regenerate after any
// library tranche (the builder fails closed if its inputs drift).
// Shelf: ${N} rows · ${clusteredRows} rows in ${multi.length} tales · largest tale ${largest} rows.
// Inputs note: ${retiredTexts.length} diagnosis-snapshot texts excluded (registrations the
// data repair retired from story-tags.csv); ${skippedDefectPairs} defect pairs skipped as moot.

export const STORY_TALES: Record<string, string> = ${JSON.stringify(sortedTales, null, 1)};

export const TALE_LABELS: Record<string, string> = ${JSON.stringify(taleLabels, null, 1)};

// Per tale: [signature term, corpus document frequency] pairs,
// rarest first. The runtime matcher scores sum(1/sqrt(df)) over
// the signature terms present in a candidate text.
export const TALE_SIGNATURES: Record<string, [string, number][]> = ${JSON.stringify(taleSignatures, null, 1)};
`;
writeFileSync(outPath, out);
console.log(`storyTales: ${clusteredRows} rows in ${multi.length} tales (largest ${largest}) over ${N} shelf rows; ${retiredTexts.length} retired texts excluded, ${skippedDefectPairs} defect pairs skipped -> ${outPath}`);
