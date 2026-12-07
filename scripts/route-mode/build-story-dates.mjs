// Generate src/data/storyDates.ts — the On This Day date
// index (Dec 5, 2026; design note: on-this-day-app-note-
// 2026-12-05.md; EXPANSION Dec 6, 2026, Erik's ruling:
// key more dates, from the library's already-gated index —
// never prose-mined). One HISTORICAL layer: anniversaries
// and dated happenings from the record. No live events,
// no feed.
//
// TWO PASSES, ONE REGISTRY:
//
// PASS 1 — THE SEED: the library's key-dates data
// (library-site/data/key-dates.json — the curated dated
// entries the library site's On This Day furniture was
// built on), keyed by article slug. Each entry names ONE
// telling (a place + angle, via the site's slug rule) and
// the date that telling's subject carries. This pass is
// the original Dec 5 pass, unchanged in its gates.
//
// PASS 2 — THE GATED INDEX (the Dec 6 expansion): the
// library's gated date index (library-site/data/
// date-index.json — 868 entries over 302 days, every entry
// read at the library desk under Gate 6F before it was
// admitted; the prep and integration reports are its
// record). Each entry names its source article by the
// same slug; the article is the re-cut of ONE corpus
// telling, so the entry's date keys to that telling —
// exact-telling keying, the same rule as pass 1. A date
// keys ONLY from an admitted index entry: the gated index
// IS the gate. Entries the gate kept WITH A FLAG (the 23
// gate_note records — contested dates, record fragments,
// document/announcement dates, a called-off event) do NOT
// key: their flags govern how a frame may present the
// date, and the app has no frame — it would assert the
// day flatly. When in doubt, exclude and list: every
// flagged entry is listed in the generator's log with its
// gate class. (Entries carrying only the desk's `review`
// phrasing note are not gate-held — the gate admitted
// them; the note governs library frame wording, not the
// date's standing — so they key.)
//
// A telling may carry SEVERAL keyed dates (its article
// records several dated happenings), so the registry maps
// each telling to its LIST of keyed dates. The seed wins
// any (telling, month-day) the index also carries — the
// union, deduplicated by (place_key, angle, month-day).
//
// THE LABEL: the registry carries the entry's own record
// of the happening and no new prose — pass 1 the seed's
// one-line label; pass 2 the index entry's label where
// the curated layer supplied one, else the entry's
// `record`: the gated article's own sentence, verbatim.
//
// THE CORPUS OF RECORD: the library program's custody
// export (pinned below, advanced deliberately, never
// globbed: a registry must be a pure function of named
// snapshots). The slug resolves against the export's rows
// by the site generator's own slug rule (gen/shared.mjs
// slugify + gen/build.mjs angleShort), so both passes join
// in the seed's own currency.
//
// §13 STATE GATE (Step Zero, Dec 5, 2026): a tour surface —
// the index generates from the AUDIO state only, fail-
// closed. An entry whose telling is text-state
// (audio_path empty) is EXCLUDED and counted: its date is
// real, but the tours hold no telling to prefer, and the
// pre-render fence forbids minting one. (The Ask Miles
// seat reads both states and is untouched by this index.)
// Exclusion is the fence working, not an error; the index
// thickens as text tellings are promoted to audio.
//
// A DATE IN THE INDEX IS A CLAIM: the generator keys only
// the exact telling an admitted entry itself names. It
// never mines tellings' prose for date strings — a date
// appearing incidentally in a telling's text is not that
// telling's date, and the GPS shape would promote the
// telling over a footnote.
//
// FAIL-CLOSED, like every registry generator: a seed slug
// that resolves to NO export row aborts (seed and corpus
// disagree — desk work, not a silent skip); a slug in
// either pass resolving to two distinct tellings aborts
// (ambiguous); two seed slugs resolving to the same
// telling abort; a malformed date (bad month, a day the
// month in that year never had, a non-integer year, an
// empty label/record) aborts. Index entries resolving to
// no row are excluded and listed (the index was extracted
// from the article tree, not the corpus — a key with no
// corpus row is an accounting item, not a contradiction
// of the seed).
//
// D4 GUARD: the 2001 Santana / Granite Hills school-
// shooting subjects are excluded from Miles forever
// (Library Production Standard). An entry in either pass
// whose slug or label matches the standing D4 screen (the
// QA harvester's terms) aborts the build — a D4 date must
// never be keyed, and the abort forces desk review rather
// than a quiet keying or a quiet drop.
//
// DETERMINISTIC: the output is a pure function of the
// three inputs — tellings sorted by key, each telling's
// dates sorted by (month, day, year), keys and values
// JSON-encoded, the generated header carries only counts
// and the inputs' names (no timestamps). Same inputs in
// → byte-identical file out.
//
// Usage: node scripts/route-mode/build-story-dates.mjs
//   [key-dates-path] [export-path] [out-path]
//   [date-index-path]
// Defaults: ../../library-site/data/key-dates.json,
// ../../library-site/data/exports/<EXPORT_OF_RECORD>,
// src/data/storyDates.ts, and
// ../../library-site/data/date-index.json, relative to
// the repo root (the workspace layout). Re-run by hand
// when the seed grows, the gated index is regenerated,
// or the export of record advances.

import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

// The custody export of record. Advance deliberately:
// point this at the newest wave-close export when the
// library program closes a wave, and re-run. Never glob
// for "the latest" — the registry must name its snapshot.
// Advanced Dec 6, 2026 to the I5 close — the bulk
// programme's final custody export (5,403 rows).
// Advanced again Dec 6, 2026 to the day-bank export
// (5,405 rows): the I5 close plus the day bank's two
// named productions (the 1769 mission founding telling
// and the 1936 Padres founding telling, ingested as
// audio rows the same day).
// Advanced again Dec 6, 2026 (post-paste) to the
// post-paste export (5,414 rows · 5,014 audio · 400
// text): the gap tranche's export plus the combined
// paste v2's 33 flips, 3 identity moves, and cures,
// as Erik ran it.
const EXPORT_OF_RECORD = 'shelf-export-2026-12-06-post-paste.json';

const keyDatesPath =
  process.argv[2] ?? join(repoRoot, '..', 'library-site', 'data', 'key-dates.json');
const exportPath =
  process.argv[3] ?? join(repoRoot, '..', 'library-site', 'data', 'exports', EXPORT_OF_RECORD);
const outPath = process.argv[4] ?? join(repoRoot, 'src', 'data', 'storyDates.ts');
const dateIndexPath =
  process.argv[5] ?? join(repoRoot, '..', 'library-site', 'data', 'date-index.json');

// ── The site generator's slug rule, mirrored exactly ──────
// library-site/gen/shared.mjs slugify + gen/build.mjs
// angleShort: an article key is slugify(place_key) + '--' +
// angleShort(angle). Mirrored, not imported — the library
// site is a separate build; the rule is small, stable, and
// pinned by the harness fixtures.
function slugify(s) {
  return (
    String(s ?? '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[''ʼ]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'page'
  );
}
const angleShort = a => String(a ?? '').replace(/^landmark_/, '').replace(/_/g, '-');
const articleSlug = (placeKey, angle) => `${slugify(placeKey)}--${angleShort(angle)}`;

// ── The D4 screen (the QA harvester's standing terms) ────
const D4_SCREEN = /santana\s+(high|school)|granite hills|school shooting/i;

// ── Date validation: a date in the index is a claim ──────
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const isLeap = y => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
function validateDate(source, slug, d) {
  const bad = why => {
    throw new Error(`${source}: ${slug}: ${why} — a date in the index is a claim, and this one does not hold`);
  };
  if (d === null || typeof d !== 'object') bad('entry is not an object');
  const { day, month, year, label } = d;
  if (!Number.isInteger(month) || month < 1 || month > 12) bad(`bad month ${JSON.stringify(month)}`);
  if (!Number.isInteger(year) || year < 1) bad(`bad year ${JSON.stringify(year)}`);
  const dim = DAYS_IN_MONTH[month - 1] + (month === 2 && isLeap(year) ? 1 : 0);
  if (!Number.isInteger(day) || day < 1 || day > dim) {
    bad(`bad day ${JSON.stringify(day)} for ${year}-${month} (the month had ${dim})`);
  }
  if (typeof label !== 'string' || label.trim().length === 0) bad('empty label');
  return { month, day, year, label };
}

// ── Resolve both passes against the corpus of record ─────
const keyDates = JSON.parse(readFileSync(keyDatesPath, 'utf8'));
const dateIndex = JSON.parse(readFileSync(dateIndexPath, 'utf8'));
const corpus = JSON.parse(readFileSync(exportPath, 'utf8'));
if (!Array.isArray(corpus)) throw new Error(`story-dates: export ${exportPath} is not a row array`);
if (dateIndex === null || typeof dateIndex !== 'object' || dateIndex.days === null || typeof dateIndex.days !== 'object') {
  throw new Error(`story-dates: date index ${dateIndexPath} carries no days map`);
}

const rowsBySlug = new Map();
for (const r of corpus) {
  const slug = articleSlug(r.place_key, r.angle);
  const list = rowsBySlug.get(slug) ?? [];
  list.push(r);
  rowsBySlug.set(slug, list);
}

const isAudioRow = r => typeof r.audio_path === 'string' && r.audio_path.trim().length > 0;

// Resolve one slug to its single telling, or abort on
// ambiguity (fail-closed in both passes). Returns null
// when no row carries the slug — the two passes treat
// that differently (the seed aborts; the index excludes
// and lists), so the caller decides.
function resolveTelling(source, slug) {
  const rows = rowsBySlug.get(slug) ?? [];
  if (rows.length === 0) return null;
  const distinct = new Map(rows.map(r => [`${r.place_key}|${r.angle}`, r]));
  if (distinct.size > 1) {
    throw new Error(
      `${source}: ${slug} resolves to ${distinct.size} distinct tellings (${[...distinct.keys()].join('; ')}) — ambiguous, aborting`,
    );
  }
  return [...distinct.entries()][0]; // [id, row]
}

const keyed = new Map(); // place_key|angle → StoryDate[]
const keyedDays = new Set(); // place_key|angle|month-day already keyed (the dedupe)
const keyedSource = new Map(); // place_key|angle|month-day → 'seed' | 'index' (pass 3's tie-break input)
function keyDate(id, date, source) {
  const dayKey = `${id}|${date.month}-${date.day}`;
  if (keyedDays.has(dayKey)) return false;
  keyedDays.add(dayKey);
  keyedSource.set(dayKey, source);
  const list = keyed.get(id) ?? [];
  list.push(date);
  keyed.set(id, list);
  return true;
}

// ── Pass 1: the curated seed (the original Dec 5 pass) ───
const seedExcluded = []; // {slug, reason}
const seedKeyedIds = new Set();
for (const [slug, raw] of Object.entries(keyDates)) {
  const date = validateDate('key-dates', slug, raw);
  // D4 guard: tested on the slug's spoken form + the label.
  if (D4_SCREEN.test(`${slug.replace(/-/g, ' ')} ${date.label}`)) {
    throw new Error(
      `key-dates: ${slug} matches the D4 screen — the Santana/Granite Hills subjects are excluded forever; a D4 date is never keyed (desk review)`,
    );
  }
  const resolved = resolveTelling('key-dates', slug);
  if (resolved === null) {
    throw new Error(
      `key-dates: ${slug} resolves to no row in ${basename(exportPath)} — seed and corpus disagree (fail-closed; desk work, not a silent skip)`,
    );
  }
  const [id, row] = resolved;
  if (seedKeyedIds.has(id)) {
    throw new Error(`key-dates: ${slug} resolves to ${id}, already keyed by another seed slug — aborting`);
  }
  if (!isAudioRow(row)) {
    seedExcluded.push({ slug, reason: 'text-state telling (audio_path empty) — §13 state gate' });
    continue;
  }
  seedKeyedIds.add(id);
  keyDate(id, date, 'seed');
}
for (const e of seedExcluded) console.log(`story-dates: seed excluded ${e.slug} — ${e.reason}`);

// ── Pass 2: the library's gated date index (Dec 6, 2026) ─
const indexFlagged = []; // {slug, gateClass} — gate-held: excluded and listed
const indexUnresolved = []; // slugs with no corpus row
let indexTextState = 0;
let indexDuplicates = 0;
let indexKeyedCount = 0;
let indexEntries = 0;
const dayKeys = Object.keys(dateIndex.days).sort();
for (const dayKey of dayKeys) {
  const entries = dateIndex.days[dayKey];
  if (!Array.isArray(entries)) throw new Error(`date-index: days[${dayKey}] is not an entry array`);
  for (const entry of entries) {
    indexEntries += 1;
    const slug = entry?.key;
    if (typeof slug !== 'string' || slug.length === 0) {
      throw new Error(`date-index: an entry under ${dayKey} carries no article key — the index is the gate, and this entry cannot be read`);
    }
    // The label is the entry's own record of the happening:
    // the curated layer's label where one stands, else the
    // gated article's own sentence (its `record`), verbatim.
    const label = entry.label ?? entry.record;
    const date = validateDate('date-index', slug, {
      day: entry.day,
      month: entry.month,
      year: entry.year,
      label: typeof label === 'string' ? label.trim() : label,
    });
    // D4 guard: tested on the slug's spoken form + the label.
    if (D4_SCREEN.test(`${slug.replace(/-/g, ' ')} ${date.label}`)) {
      throw new Error(
        `date-index: ${slug} matches the D4 screen — the Santana/Granite Hills subjects are excluded forever; a D4 date is never keyed (desk review)`,
      );
    }
    // Gate-held entries do NOT key: the flag's terms govern
    // presentation (a contested day must not be asserted
    // flatly; a fragment does not carry its event), and the
    // app has no frame to carry the caveat. Excluded and
    // listed, per the expansion's ruling.
    if (typeof entry.gate_note === 'string' && entry.gate_note.length > 0) {
      indexFlagged.push({ slug, gateClass: entry.gate_class ?? 'flagged (no class recorded)' });
      continue;
    }
    const resolved = resolveTelling('date-index', slug);
    if (resolved === null) {
      indexUnresolved.push(slug);
      continue;
    }
    const [id, row] = resolved;
    if (!isAudioRow(row)) {
      indexTextState += 1;
      continue;
    }
    if (!keyDate(id, date, 'index')) {
      indexDuplicates += 1; // the (telling, month-day) already stands — the seed, or an earlier entry
      continue;
    }
    indexKeyedCount += 1;
  }
}
for (const f of indexFlagged) console.log(`story-dates: index excluded ${f.slug} — gate-held (${f.gateClass})`);
for (const slug of indexUnresolved) console.log(`story-dates: index excluded ${slug} — no row in the export of record`);

// ── Pass 3: THE DAY-OF-YEAR BANK (Dec 6, 2026) ──────────
// Erik's direction, superseding the 12-date citywide
// prune: for EVERY day of the year, the biggest one (or
// biggest two) dated San Diego events keyed to audio
// tellings, eligible as SILENCE FILLER on any tour on
// that date, anywhere in the county — voiced as today's
// date by the carrying telling's own framing. The bank
// is a SELECTION over the registry the two passes just
// built: it keys nothing new, asserts no new date, and
// changes no place-bound standing (a date still names
// itself at its own ground first; the bank only fills
// silence, and only when no ground anniversary seated).
//
// THE BIGNESS RULE (stated here, applied uniformly):
// tier 1 = citywide-iconic — the citywide design doc's
// test (on-this-day-citywide-tier-2026-12-06.md): an
// anniversary of the city itself, carried by a telling
// whose own subject is that event. The doc's 12 keeps
// are the bank's top class, hand-ruled below. Tier 2 =
// the day's strongest remaining event as the record
// carries it, by event class: foundings, firsts,
// discoveries, arrivals, signings and set-asides (the
// civic hinges) outrank major openings and beginnings,
// which outrank notable events (fires, floods, wins),
// which outrank the unmarked run of dated happenings,
// which outrank paper anniversaries (designations,
// listings, votes) — a designation is the weakest claim
// a day can make. A memorial-class telling (the
// routeMemorial set, or a label that speaks of battle,
// death or massacre) is demoted two classes: death is
// never a day's headline filler, and the composer
// excludes memorial tellings from the filler seat
// outright in any case. Ties break: curated-seed entry
// over index entry (the seed is the hand-ruled layer),
// then the earlier year (the deeper root), then the
// fuller telling (story_text length — the stronger
// drive content). A day's two picks are two DIFFERENT
// PLACES: the biggest two tellings of one place are one
// event told twice, not a day's two biggest things.
const memorialPath = process.argv[6] ?? join(repoRoot, '..', 'memorial-classes.csv');
function parseCsv(text) {
  // Proper CSV parse: quoted fields may contain commas
  // and doubled quotes (mirrors build-route-memorial.mjs).
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i += 1; } else { quoted = false; }
      } else { field += ch; }
    } else if (ch === '"') { quoted = true; }
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some(v => v.trim().length > 0)) rows.push(row);
      row = [];
    } else { field += ch; }
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  const header = rows[0];
  return rows.slice(1).map(parts => {
    const obj = {};
    header.forEach((h, i) => { obj[h] = parts[i] ?? ''; });
    return obj;
  });
}
const memorialKeys = new Set();
for (const r of parseCsv(readFileSync(memorialPath, 'utf8'))) {
  if ((r.memorial ?? '').trim() === '1') memorialKeys.add(`${r.place_key}|${r.angle}`);
}
if (memorialKeys.size === 0) {
  throw new Error('story-dates: memorial-classes.csv yielded no memorial keys — the bank ranking needs the memorial set (fail-closed)');
}
const rowById = new Map(corpus.map(r => [`${r.place_key}|${r.angle}`, r]));
// The citywide tier's 12 keeps (the design doc's ruled
// list): id + month-day. Hand-ruled data, like the
// memorial set — a ruling, not a derivation.
const TIER1_BANK = new Set([
  'wonderland park|landmark_origin|1-1', // 1915 — the Exposition opens
  'harbor island|landmark_surroundings|1-26', // 1911 — Curtiss's first seaplane flight
  'seaworld san diego|landmark_origin|3-21', // 1964 — SeaWorld opens
  'lane field|landmark_origin|3-31', // 1936 — the Padres' first game at Lane Field
  'petco park|landmark_people|4-8', // 2004 — Petco Park's first game
  'chicano park|landmark_origin|4-22', // 1970 — Chicano Park founded
  'dutch flats|landmark_origin|5-10', // 1927 — Lindbergh departs Ryan Field
  'presidio park|landmark_origin|5-17', // 1769 — the Spanish occupation of Presidio Hill
  'balboa park|landmark_origin|5-26', // 1868 — Balboa Park reserved
  'san diego–coronado bridge|landmark_origin|8-3', // 1969 — the Coronado Bridge opens
  'cabrillo national monument|landmark_origin|9-28', // 1542 — Cabrillo (the tier's anchor)
  'san diego zoo|landmark_origin|10-2', // 1916 — the Zoo founded
]);
const BANK_MEMORIALISH = /battle|massacre|memorial|killed|murder|died|death|shot (down|and)|crash|assassin/i;
function bankEventClass(label) {
  const t = ` ${label.toLowerCase()} `;
  if (/\b(designated|designation|listed (on|in)|voted|proclaimed|added to|named a (historic|historical)|historic(al)? resource)\b/.test(t)) return 1;
  if (/\b(founded|founding|first|discovers?|discovered|discovery|arrives?|arrived|set aside|reserved|organized|incorporat|established|signs|signed|sails into|enters|lands? (at|in|on))\b/.test(t)) return 5;
  if (/\b(opens?|opened|opening|begins?|began|launched|completed|dedicat|departs?|leaves|left|sails|takes off|premiere|debut)\b/.test(t)) return 4;
  if (/\b(fire|flood|earthquake|hurricane|storm|wins?|won|championship|pennant|attack|explosion|crash|battle|record|rescues?|strike)\b/.test(t)) return 3;
  return 2;
}
function bankScore(id, date) {
  const row = rowById.get(id);
  const tier1 = TIER1_BANK.has(`${id}|${date.month}-${date.day}`) ? 1 : 0;
  let cls = bankEventClass(date.label);
  const mem = memorialKeys.has(id) || BANK_MEMORIALISH.test(date.label);
  if (mem) cls -= 2;
  return {
    tier1, cls,
    seed: keyedSource.get(`${id}|${date.month}-${date.day}`) === 'seed' ? 1 : 0,
    year: date.year,
    len: row ? (row.story_text || '').length : 0,
  };
}
const keyedByDay = new Map(); // 'month-day' → [{id, date}]
for (const [id, dates] of keyed) {
  for (const date of dates) {
    const k = `${date.month}-${date.day}`;
    const list = keyedByDay.get(k) ?? [];
    list.push({ id, date });
    keyedByDay.set(k, list);
  }
}
const DAYS_IN_MONTH_LEAP = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const dayBank = new Map(); // 'month-day' → [{id, tier, date}] (rank order)
let bankDays2 = 0, bankDays1 = 0, bankDays0 = 0;
for (let m = 1; m <= 12; m++) {
  for (let d = 1; d <= DAYS_IN_MONTH_LEAP[m - 1]; d++) {
    const k = `${m}-${d}`;
    const candidates = (keyedByDay.get(k) ?? [])
      .map(e => ({ ...e, s: bankScore(e.id, e.date) }))
      .sort((a, b) =>
        b.s.tier1 - a.s.tier1 || b.s.cls - a.s.cls || b.s.seed - a.s.seed ||
        a.s.year - b.s.year || b.s.len - a.s.len);
    const picks = [];
    const seenPlaces = new Set();
    for (const c of candidates) {
      const place = c.id.split('|')[0];
      if (seenPlaces.has(place)) continue;
      seenPlaces.add(place);
      picks.push({ id: c.id, tier: c.s.tier1 === 1 ? 1 : 2, date: c.date });
      if (picks.length === 2) break;
    }
    if (picks.length === 2) bankDays2 += 1;
    else if (picks.length === 1) bankDays1 += 1;
    else bankDays0 += 1;
    if (picks.length > 0) dayBank.set(k, picks);
  }
}
console.log(
  `story-dates: day bank — ${bankDays2} days with two, ${bankDays1} with one, ${bankDays0} with none ` +
    `(of 366; memorial set ${memorialKeys.size} keys demoted in ranking, excluded at the seat)`,
);

const entries = [...keyed.entries()]
  .map(([id, dates]) => [
    id,
    dates.sort((a, b) => a.month - b.month || a.day - b.day || a.year - b.year),
  ])
  .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
const totalKeyed = entries.reduce((n, [, dates]) => n + dates.length, 0);
const distinctDates = new Set(entries.flatMap(([, dates]) => dates.map(d => `${d.month}-${d.day}`))).size;

const body = entries
  .map(([id, dates]) => {
    if (dates.length === 1) {
      const d = dates[0];
      return `  ${JSON.stringify(id)}: [{ month: ${d.month}, day: ${d.day}, year: ${d.year}, label: ${JSON.stringify(d.label)} }],`;
    }
    const lines = dates
      .map(d => `    { month: ${d.month}, day: ${d.day}, year: ${d.year}, label: ${JSON.stringify(d.label)} },`)
      .join('\n');
    return `  ${JSON.stringify(id)}: [\n${lines}\n  ],`;
  })
  .join('\n');

const out = `// GENERATED — do not hand-edit. Built by
// scripts/route-mode/build-story-dates.mjs from TWO gated
// inputs resolved against the custody export of record
// (${basename(exportPath)}): the library's key-dates seed
// (${Object.keys(keyDates).length} entries) and the library's gated
// date index (${indexEntries} entries, ${basename(dateIndexPath)}).
// ${totalKeyed} dated entries keyed over ${entries.length} tellings and
// ${distinctDates} distinct dates. Excluded: ${seedExcluded.length} seed entries and
// ${indexTextState} index entries by the §13 state gate (their tellings
// are text-state — the tours hold no telling to prefer, and
// the pre-render fence forbids minting one); ${indexFlagged.length} index
// entries gate-held (their flags govern presentation, and
// the app would assert the day flatly); ${indexUnresolved.length} index entries
// with no row in the export of record; ${indexDuplicates} index entries
// already keyed at the same (telling, month-day) — the seed
// stands. The App joins library rows to this map at
// runtime — no DB change, no per-serve fetch: the date
// rides the app bundle exactly like the memorial set and
// the route tags. THE DAY BANK (pass 3, below): ${bankDays2} days
// carry two bank tellings, ${bankDays1} carry one, ${bankDays0} carry
// none — a selection over this same registry under the
// bigness rule stated in the generator, reproducible
// from the same three inputs plus the memorial ledger.

/**
 * The On This Day date index (Dec 5, 2026; expanded
 * Dec 6, 2026): one HISTORICAL layer — anniversaries and
 * dated happenings from the record, keyed to the exact
 * telling each gated entry names. A date in this index is
 * a claim: every entry traces 1:1 to a gated key-dates or
 * date-index entry AND to the audio telling it dates. A
 * telling may carry several keyed dates (its record holds
 * several dated happenings); its list is calendar-ordered.
 * No prose-mined dates (a date string appearing
 * incidentally in another telling's text is not that
 * telling's date), no live events, no feed. Dates whose
 * subjects fall under the D4 exclusion do not exist here
 * at all — the generator aborts rather than key one. A
 * telling absent from this map simply has no keyed date
 * — the safe direction: a day with nothing keyed to the
 * pool at hand degrades silently to the standing
 * composition.
 */
export interface StoryDate {
  /** Month of the happening, 1–12. */
  month: number;
  /** Day of the month. */
  day: number;
  /** The year it happened (the anniversary's root). */
  year: number;
  /** The gated entry's own record of the happening. */
  label: string;
}

/** place_key + '|' + angle → the telling's keyed dates, calendar-ordered. */
export const STORY_DATES: Record<string, StoryDate[]> = {
${body}
};

/** Every keyed date for one telling (empty when it carries none). */
export function datesFor(placeKey: string, angle: string): StoryDate[] {
  return STORY_DATES[\`\${placeKey}|\${angle}\`] ?? [];
}

/**
 * The keyed date for one telling: with a month/day, the
 * entry keyed to that day (or null); without, the
 * telling's first keyed date in calendar order (or null
 * when the telling carries none). Day-aware readers (the
 * composer, the Tour) always pass the day.
 */
export function dateFor(
  placeKey: string,
  angle: string,
  month?: number,
  day?: number,
): StoryDate | null {
  const all = STORY_DATES[\`\${placeKey}|\${angle}\`];
  if (!all || all.length === 0) return null;
  if (month !== undefined && day !== undefined) {
    return all.find(d => d.month === month && d.day === day) ?? null;
  }
  return all[0];
}

/**
 * One day-bank pick: the telling (place_key + '|' +
 * angle), its tier under the bigness rule (1 =
 * citywide-iconic, the citywide tier's ruled keeps;
 * 2 = the day's strongest remaining event), and the
 * keyed date it carries.
 */
export interface DayBankEntry {
  id: string;
  tier: 1 | 2;
  date: StoryDate;
}

/**
 * THE DAY-OF-YEAR BANK (Dec 6, 2026, Erik's direction):
 * for every day of the year, the biggest one (or
 * biggest two) dated events keyed to audio tellings —
 * a selection over STORY_DATES under the bigness rule
 * stated in the generator (tier 1 citywide-iconic;
 * tier 2 by event class; memorial-class demoted;
 * the two picks are two different places). Keys are
 * 'month-day' strings ('1-28', '12-6'); a day absent
 * from this map has no bank — it composes exactly as
 * a day with no dates at all. The bank's tellings are
 * eligible as SILENCE FILLER county-wide on their
 * date (see src/core/onThisDay.ts for the policy);
 * place-bound dates keep their ground standing — a
 * ground anniversary at its own ground still wins
 * its ground, and the bank never displaces place
 * content.
 */
export const DAY_BANK: Record<string, DayBankEntry[]> = {
${[...dayBank.entries()].map(([k, picks]) => `  ${JSON.stringify(k)}: [${picks.map(p => `{ id: ${JSON.stringify(p.id)}, tier: ${p.tier}, date: { month: ${p.date.month}, day: ${p.date.day}, year: ${p.date.year}, label: ${JSON.stringify(p.date.label)} } }`).join(', ')}],`).join('\n')}
};

/** The day's bank tellings, in rank order (empty when the day has none). */
export function dayBankOn(month: number, day: number): DayBankEntry[] {
  return DAY_BANK[\`\${month}-\${day}\`] ?? [];
}
`;

writeFileSync(outPath, out);
console.log(
  `storyDates: seed ${Object.keys(keyDates).length} entries (${seedExcluded.length} state-gated) + index ${indexEntries} entries ` +
    `(${indexKeyedCount} keyed, ${indexTextState} state-gated, ${indexFlagged.length} gate-held, ${indexUnresolved.length} unresolved, ${indexDuplicates} duplicates) ` +
    `→ ${totalKeyed} dated entries over ${entries.length} tellings, ${distinctDates} distinct dates → ${outPath}`,
);
