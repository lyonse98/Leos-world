// Generate src/data/routeTags.ts from the tagged shelf
// (~/workspace/leos-world/story-tags.csv, Nov 1 tone/topic
// tagging). The composer joins library-index rows to this
// bundled map at runtime — no DB change, no paste, no per-serve
// fetch: tags ride the app bundle.
//
// DETERMINISTIC: the output is a pure function of the CSV —
// rows in CSV order, values JSON-encoded, and the generated
// header carries only the row count (no timestamps). Same CSV
// in → byte-identical file out.
//
// Usage: node scripts/route-mode/build-route-tags.mjs [csv-path]
// Default csv path: ../../story-tags.csv relative to the repo root
// (the workspace layout). Since composer v3.1 (commit E) this
// runs automatically as the FINAL STEP of the shared library
// ingest path (repo-avatar/scripts/library — lib.mjs's
// regenRouteTags(), called by ingest.mjs and required of every
// ingest path); re-run by hand only for a tags-only change. The
// known remainder: stories the APP itself promotes at runtime
// (gap-fill) gain tags only when the next pipeline regen runs.
//
// TEXT-IDENTITY GATE (Dec 2, 2026 — the duplicate-content data
// repair; fail-closed, the build-story-regions pattern): the
// registry story-text-hashes.json sits beside the CSV (the
// workspace layout) and carries the md5 of every registered
// row's story_text, maintained by the standing audit
// (scripts/route-mode/audit-duplicates.mjs --write-hashes).
// This regen ABORTS when: the registry is missing, its key set
// differs from the CSV's (a registration with no hash, or a
// hash with no registration), one text md5 sits under two
// different place_keys (the seat-by-copy defect), or two
// angles of one place share an md5 (the fake-greet defect).
// A tranche that adds or re-texts rows refreshes the registry
// from the library first — the gate is the registration
// discipline, not a report.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const csvPath = process.argv[2] ?? join(repoRoot, '..', 'story-tags.csv');
const outPath = process.argv[3] ?? join(repoRoot, 'src', 'data', 'routeTags.ts');

function parseCsv(text) {
  // Proper CSV parse: quoted fields may contain commas (e.g.
  // "set here, shot elsewhere") and doubled quotes. Topics use
  // ';' as their own separator, so they survive intact.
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

const rows = parseCsv(readFileSync(csvPath, 'utf8'));

// ── Text-identity gate (Dec 2, 2026; see the header) ────────
{
  const registryPath = join(dirname(csvPath), 'story-text-hashes.json');
  if (!existsSync(registryPath)) {
    throw new Error(
      `route-tags: text-identity registry missing (${registryPath}) — ` +
        'run scripts/route-mode/audit-duplicates.mjs --write-hashes against the library first',
    );
  }
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  const csvKeys = new Set(rows.map(r => `${r.place_key}|${r.angle}`));
  const regKeys = new Set(Object.keys(registry));
  const unhashed = [...csvKeys].filter(k => !regKeys.has(k));
  const unregistered = [...regKeys].filter(k => !csvKeys.has(k));
  if (unhashed.length > 0 || unregistered.length > 0) {
    throw new Error(
      `route-tags: text-identity registry out of sync with the CSV — ` +
        `${unhashed.length} registration(s) with no hash (e.g. ${unhashed[0] ?? '—'}), ` +
        `${unregistered.length} hash(es) with no registration (e.g. ${unregistered[0] ?? '—'}); ` +
        'refresh the registry with audit-duplicates.mjs --write-hashes',
    );
  }
  const byMd5 = new Map();
  for (const [key, md5] of Object.entries(registry)) {
    const list = byMd5.get(md5) ?? [];
    list.push(key);
    byMd5.set(md5, list);
  }
  for (const [md5, keys] of byMd5) {
    if (keys.length < 2) continue;
    const places = new Set(keys.map(k => k.slice(0, k.indexOf('|'))));
    if (places.size > 1) {
      throw new Error(
        `route-tags: text-identity gate — one text (md5 ${md5}) is registered under ` +
          `${places.size} different place_keys: ${keys.join(', ')}. ` +
          'A text seats under exactly one place_key; retire the duplicate registration (Dec 2, 2026 repair).',
      );
    }
    throw new Error(
      `route-tags: text-identity gate — one text (md5 ${md5}) is registered under ` +
        `two angles of one place: ${keys.join(', ')}. ` +
        'Angles of a place must be distinct tellings; retire the copy registration (Dec 2, 2026 repair).',
    );
  }
}

// ── State gate (§13 Step Zero, Dec 5, 2026) ────────────────
// This registry is a TOUR surface: it generates from the AUDIO
// state only, fail-closed. The ledger contract: when
// story-tags.csv carries an audio_path column, a row enters
// the registry only on positive evidence — a non-empty
// audio_path. A ledger with no audio_path column predates
// text-state rows (every row on it is audio by fact — the
// standing shelf), so it passes whole; the first ledger that
// tags a text row must carry the column, and from then on
// this gate binds. The text-identity gate above deliberately
// runs over the WHOLE ledger first: a text row's hash
// registration is consistent bookkeeping, not a tour surface.
const audioRows = (() => {
  if (rows.length === 0 || !('audio_path' in rows[0])) return rows;
  const kept = rows.filter(r => (r.audio_path ?? '').trim().length > 0);
  const dropped = rows.length - kept.length;
  if (dropped > 0) {
    console.log(`route-tags: state gate excluded ${dropped} text-state row(s) (no audio_path)`);
  }
  return kept;
})();

const entries = [];
for (const r of audioRows) {
  const topics = (r.topics ?? '')
    .split(';')
    .map(t => t.trim())
    .filter(Boolean);
  entries.push({
    key: `${r.place_key}|${r.angle}`,
    topics,
    tone: r.tone || null,
    toneSecondary: r.tone_secondary || null,
  });
}

const body = entries
  .map(
    e =>
      `  ${JSON.stringify(e.key)}: { topics: ${JSON.stringify(e.topics)}, tone: ${JSON.stringify(e.tone)}, toneSecondary: ${JSON.stringify(e.toneSecondary)} },`,
  )
  .join('\n');

const out = `// GENERATED — do not hand-edit. Built by
// scripts/route-mode/build-route-tags.mjs from story-tags.csv
// (${entries.length} rows, Nov 1 tone/topic tagging). The route
// composer joins library-index rows to this map at runtime, so no
// DB change is needed for route mode to see tone/topic tags.

export interface RouteTagEntry {
  topics: string[];
  tone: string | null;
  toneSecondary: string | null;
}

/** place_key + '|' + angle → tag entry. */
export const ROUTE_TAGS: Record<string, RouteTagEntry> = {
${body}
};

export function tagsFor(placeKey: string, angle: string): RouteTagEntry {
  return ROUTE_TAGS[\`\${placeKey}|\${angle}\`] ?? { topics: [], tone: null, toneSecondary: null };
}
`;

writeFileSync(outPath, out);
console.log(`route-tags: ${entries.length} rows → ${outPath}`);
