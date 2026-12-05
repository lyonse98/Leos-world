// Generate src/data/storyRegions.ts from the tagged shelf
// (~/workspace/leos-world/story-tags.csv — the `region` column,
// added Dec 2, 2026 for the geo-fence: Erik's directive that
// every story be tagged with its home city so San Diego content
// is never told in another city). The shell joins library-index
// rows to this bundled map at runtime — no DB change, no paste,
// no per-serve fetch: regions ride the app bundle exactly like
// the route tags and the presence classes.
//
// DETERMINISTIC: the output is a pure function of the CSV —
// rows in CSV order, values JSON-encoded, and the generated
// header carries only the row count (no timestamps). Same CSV
// in → byte-identical file out.
//
// FAIL-CLOSED AT BUILD TIME: a CSV with no `region` column, or
// any row whose region is empty, aborts the build. The
// registration discipline is the point of the column — a future
// tranche lands WITH its region or it does not land. (Rows the
// APP itself promotes at runtime — route gap-fill — gain their
// region when the next pipeline regen runs; until then
// regionForStory returns null for them and the fence treats
// them as unclaimed, the fail-open direction — see
// src/core/geoFence.ts.)
//
// Usage: node scripts/route-mode/build-story-regions.mjs [csv-path]
// Default csv path: ../../story-tags.csv relative to the repo root
// (the workspace layout). Re-run by hand for a regions-only
// change; like build-route-tags, this regen belongs in the
// shared library ingest path's final step.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const csvPath = process.argv[2] ?? join(repoRoot, '..', 'story-tags.csv');
const outPath = process.argv[3] ?? join(repoRoot, 'src', 'data', 'storyRegions.ts');

function parseCsv(text) {
  // Proper CSV parse: quoted fields may contain commas (e.g.
  // "set here, shot elsewhere") and doubled quotes — the same
  // parser build-route-tags.mjs carries.
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some(v => v.trim().length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  const header = rows[0];
  return rows.slice(1).map(parts => {
    const obj = {};
    header.forEach((h, i) => {
      obj[h] = parts[i] ?? '';
    });
    return obj;
  });
}

const allRows = parseCsv(readFileSync(csvPath, 'utf8'));
if (allRows.length > 0 && !('region' in allRows[0])) {
  throw new Error(
    `build-story-regions: ${csvPath} has no 'region' column — every registered row must carry its home region (Dec 2, 2026).`,
  );
}
// ── State gate (§13 Step Zero, Dec 5, 2026) ────────────────
// A tour surface: the registry generates from the AUDIO state
// only, fail-closed. When the ledger carries an audio_path
// column, a row enters only on positive evidence (a non-empty
// audio_path); a ledger with no such column predates
// text-state rows — every row on it is audio by fact — and
// passes whole. See build-route-tags.mjs for the contract.
function audioStateRows(parsed) {
  if (parsed.length === 0 || !('audio_path' in parsed[0])) return parsed;
  const kept = parsed.filter(r => (r.audio_path ?? '').trim().length > 0);
  const dropped = parsed.length - kept.length;
  if (dropped > 0) {
    console.log(`story-regions: state gate excluded ${dropped} text-state row(s) (no audio_path)`);
  }
  return kept;
}
const rows = audioStateRows(allRows);
const entries = [];
for (const r of rows) {
  const region = (r.region ?? '').trim();
  if (!region) {
    throw new Error(
      `build-story-regions: row ${r.place_key}|${r.angle} carries no region — tag it in story-tags.csv before regenerating.`,
    );
  }
  entries.push({ key: `${r.place_key}|${r.angle}`, region });
}

const body = entries
  .map(e => `  ${JSON.stringify(e.key)}: ${JSON.stringify(e.region)},`)
  .join('\n');

const out = `// GENERATED — do not hand-edit. Built by
// scripts/route-mode/build-story-regions.mjs from story-tags.csv
// (${entries.length} rows, region tagging, Dec 2, 2026). The shell
// joins library-index rows to this map at runtime, so no DB
// change is needed for the geo-fence to know a story's home
// region: when the driver is confidently outside a story's
// region, the story does not serve (see src/core/geoFence.ts).

/** The home region every row on today's shelf carries. */
export const HOME_REGION = 'san-diego';

/** place_key + '|' + angle → home region id (e.g. 'san-diego'). */
export const STORY_REGIONS: Record<string, string> = {
${body}
};

/**
 * The home region a library row is tagged with, or null when
 * the row is unregistered (a runtime-promoted gap story ahead
 * of the next regen). Null is the fail-open direction: the
 * geo-fence bars only rows it can positively place in a region
 * the driver is outside of.
 */
export function regionForStory(placeKey: string, angle: string): string | null {
  return STORY_REGIONS[\`\${placeKey}|\${angle}\`] ?? null;
}
`;

writeFileSync(outPath, out);
console.log(`story-regions: ${entries.length} rows → ${outPath}`);
