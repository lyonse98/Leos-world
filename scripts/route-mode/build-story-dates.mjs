// Generate src/data/storyDates.ts — the On This Day date
// index (Dec 5, 2026; design note: on-this-day-app-note-
// 2026-12-05.md). One HISTORICAL layer: anniversaries and
// dated happenings from the record. No live events, no feed.
//
// THE SEED: the library's key-dates data (library-site/data/
// key-dates.json — the same dated entries the library site's
// On This Day furniture reads), keyed by article slug. Each
// entry names ONE telling (a place + angle, via the site's
// slug rule) and the date that telling's subject carries.
//
// THE CORPUS OF RECORD: the library program's custody export
// (the export the bulk program closed its last wave on —
// pinned below, advanced deliberately, never globbed: a
// registry must be a pure function of a named snapshot).
// The slug resolves against the export's rows by the site
// generator's own slug rule (gen/shared.mjs slugify +
// gen/build.mjs angleShort), so the seed and the corpus are
// joined in the seed's own currency.
//
// §13 STATE GATE (Step Zero, Dec 5, 2026): a tour surface —
// the index generates from the AUDIO state only, fail-closed.
// A key-dates entry whose telling is text-state (audio_path
// empty) is EXCLUDED and logged: its date is real, but the
// tours hold no telling to prefer, and the pre-render fence
// forbids minting one. (The Ask Miles seat reads both states
// and is untouched by this index.) Exclusion is the fence
// working, not an error; the index thickens as text tellings
// are promoted to audio.
//
// A DATE IN THE INDEX IS A CLAIM: the generator keys only
// the exact telling the key-dates entry itself names. It
// never mines other tellings' prose for date strings — a
// date appearing incidentally in a telling's text is not
// that telling's date, and the GPS shape would promote the
// telling over a footnote. No new prose is carried either:
// the index holds the telling's identity and its date (the
// label is the seed's own one-line record of the happening).
//
// FAIL-CLOSED, like every registry generator: a seed slug
// that resolves to NO export row aborts (seed and corpus
// disagree — desk work, not a silent skip); a slug resolving
// to two distinct tellings aborts (ambiguous); two slugs
// resolving to the same telling abort; a malformed date
// (bad month, a day the month in that year never had, a
// non-integer year, an empty label) aborts.
//
// D4 GUARD: the 2001 Santana / Granite Hills school-shooting
// subjects are excluded from Miles forever (Library
// Production Standard). A seed entry whose slug or label
// matches the standing D4 screen (the QA harvester's terms)
// aborts the build — a D4 date must never be keyed, and the
// abort forces desk review rather than a quiet keying or a
// quiet drop.
//
// DETERMINISTIC: the output is a pure function of the two
// inputs — entries sorted by (month, day, key), keys and
// values JSON-encoded, the generated header carries only
// counts and the inputs' names (no timestamps). Same inputs
// in → byte-identical file out.
//
// Usage: node scripts/route-mode/build-story-dates.mjs
//   [key-dates-path] [export-path] [out-path]
// Defaults: ../../library-site/data/key-dates.json and
// ../../library-site/data/exports/<EXPORT_OF_RECORD>
// relative to the repo root (the workspace layout),
// out = src/data/storyDates.ts. Re-run by hand when the
// seed grows or the export of record advances.

import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');

// The custody export of record. Advance deliberately: point
// this at the newest wave-close export when the library
// program closes a wave, and re-run. Never glob for "the
// latest" — the registry must name its snapshot.
const EXPORT_OF_RECORD = 'shelf-export-2026-12-05-wave-h5-close.json';

const keyDatesPath =
  process.argv[2] ?? join(repoRoot, '..', 'library-site', 'data', 'key-dates.json');
const exportPath =
  process.argv[3] ?? join(repoRoot, '..', 'library-site', 'data', 'exports', EXPORT_OF_RECORD);
const outPath = process.argv[4] ?? join(repoRoot, 'src', 'data', 'storyDates.ts');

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
function validateDate(slug, d) {
  const bad = why => {
    throw new Error(`key-dates: ${slug}: ${why} — a date in the index is a claim, and this one does not hold`);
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

// ── Resolve the seed against the corpus of record ────────
const keyDates = JSON.parse(readFileSync(keyDatesPath, 'utf8'));
const corpus = JSON.parse(readFileSync(exportPath, 'utf8'));
if (!Array.isArray(corpus)) throw new Error(`story-dates: export ${exportPath} is not a row array`);

const rowsBySlug = new Map();
for (const r of corpus) {
  const slug = articleSlug(r.place_key, r.angle);
  const list = rowsBySlug.get(slug) ?? [];
  list.push(r);
  rowsBySlug.set(slug, list);
}

const isAudioRow = r => typeof r.audio_path === 'string' && r.audio_path.trim().length > 0;

const keyed = new Map(); // place_key|angle → {month, day, year, label}
const excluded = []; // {slug, reason}
for (const [slug, raw] of Object.entries(keyDates)) {
  const date = validateDate(slug, raw);
  // D4 guard: tested on the slug's spoken form + the label.
  if (D4_SCREEN.test(`${slug.replace(/-/g, ' ')} ${date.label}`)) {
    throw new Error(
      `key-dates: ${slug} matches the D4 screen — the Santana/Granite Hills subjects are excluded forever; a D4 date is never keyed (desk review)`,
    );
  }
  const rows = rowsBySlug.get(slug) ?? [];
  if (rows.length === 0) {
    throw new Error(
      `key-dates: ${slug} resolves to no row in ${basename(exportPath)} — seed and corpus disagree (fail-closed; desk work, not a silent skip)`,
    );
  }
  const distinct = new Map(rows.map(r => [`${r.place_key}|${r.angle}`, r]));
  if (distinct.size > 1) {
    throw new Error(
      `key-dates: ${slug} resolves to ${distinct.size} distinct tellings (${[...distinct.keys()].join('; ')}) — ambiguous, aborting`,
    );
  }
  const [id, row] = [...distinct.entries()][0];
  if (keyed.has(id)) {
    throw new Error(`key-dates: ${slug} resolves to ${id}, already keyed by another slug — aborting`);
  }
  if (!isAudioRow(row)) {
    excluded.push({ slug, reason: 'text-state telling (audio_path empty) — §13 state gate' });
    continue;
  }
  keyed.set(id, date);
}

for (const e of excluded) console.log(`story-dates: excluded ${e.slug} — ${e.reason}`);

const entries = [...keyed.entries()].sort((a, b) => {
  const da = a[1];
  const db = b[1];
  return da.month - db.month || da.day - db.day || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
});
const distinctDates = new Set(entries.map(([, d]) => `${d.month}-${d.day}`)).size;

const body = entries
  .map(
    ([id, d]) =>
      `  ${JSON.stringify(id)}: { month: ${d.month}, day: ${d.day}, year: ${d.year}, label: ${JSON.stringify(d.label)} },`,
  )
  .join('\n');

const out = `// GENERATED — do not hand-edit. Built by
// scripts/route-mode/build-story-dates.mjs from the
// library's key-dates seed (${Object.keys(keyDates).length} entries) resolved against the
// custody export of record (${basename(exportPath)}):
// ${entries.length} tellings keyed over ${distinctDates} distinct dates;
// ${excluded.length} seed entries excluded by the §13 state gate
// (their tellings are text-state — the tours hold no telling
// to prefer, and the pre-render fence forbids minting one).
// The App joins library rows to this map at runtime — no DB
// change, no per-serve fetch: the date rides the app bundle
// exactly like the memorial set and the route tags.

/**
 * The On This Day date index (Dec 5, 2026): one HISTORICAL
 * layer — anniversaries and dated happenings from the
 * record, keyed to the exact telling each dated entry
 * names. A date in this index is a claim: every entry
 * traces 1:1 to a gated key-dates entry AND to the audio
 * telling it dates. No prose-mined dates (a date string
 * appearing incidentally in another telling's text is not
 * that telling's date), no live events, no feed. Dates
 * whose subjects fall under the D4 exclusion do not exist
 * here at all — the generator aborts rather than key one.
 * A telling absent from this map simply has no keyed date
 * — the safe direction: most days are thin, and a thin
 * date degrades silently to the standing composition.
 */
export interface StoryDate {
  /** Month of the happening, 1–12. */
  month: number;
  /** Day of the month. */
  day: number;
  /** The year it happened (the anniversary's root). */
  year: number;
  /** The seed's one-line record of the happening. */
  label: string;
}

/** place_key + '|' + angle → the telling's keyed date. */
export const STORY_DATES: Record<string, StoryDate> = {
${body}
};

/** The keyed date for one telling, or null when it carries none. */
export function dateFor(placeKey: string, angle: string): StoryDate | null {
  return STORY_DATES[\`\${placeKey}|\${angle}\`] ?? null;
}
`;

writeFileSync(outPath, out);
console.log(
  `storyDates: ${Object.keys(keyDates).length} seed entries → ${entries.length} keyed over ${distinctDates} distinct dates, ${excluded.length} excluded (state gate) → ${outPath}`,
);
