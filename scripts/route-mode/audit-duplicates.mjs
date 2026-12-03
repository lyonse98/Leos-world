// Standing duplicate-content audit (Dec 2, 2026 — born from
// the duplicate-content diagnosis of Erik's Dec 2 drive home:
// an I-5 corridor telling and a live Barrio Logan welcome told
// the same Chicano Park tale back to back, and the shelf scan
// behind it found byte-identical texts under two segment keys,
// 69 greeting welcomes that were byte-copies of their plain
// intros, and cross-direction topic sharing). This is design
// (6) of that diagnosis as a runnable gate: re-run per tranche,
// before publish, the same posture as the existing gates —
// extended from "new within the corridor" to "new within the
// shelf."
//
// WHAT IT CHECKS
//   Registration mode (default, offline, fast): the
//   text-identity registry (story-text-hashes.json, beside
//   story-tags.csv) against the CSV — key-set sync, no md5
//   under two place_keys, no md5 under two angles of one
//   place. These are the same checks build-route-tags.mjs
//   enforces fail-closed at regen time; this mode is the
//   standalone report of them.
//   Scan mode (--texts <pull.json> or --live): the full text
//   scan over a library pull — md5 identity (cross-place and
//   within-place), 8-word shingle containment ≥ 0.70 across
//   different place_keys (hard fail), registry hashes verified
//   (the filler v-heavy family — a deliberate variant class at
//   0.85–0.88 containment — lists here until the variant-
//   overlap ceiling decision lands; it is expected output,
//   not a surprise)
//   against the pull, and the registration drift listed both
//   ways (rows in the library but not registered — retired
//   registrations awaiting Erik's delete paste land here, as
//   do runtime-promoted rows awaiting registration; rows
//   registered but absent from the library are hard fails).
//   UPDATE (Dec 2, 2026, filler-pairs retirement): Erik ruled
//   on the variant-overlap class — the 11 filler --v-heavy
//   registrations are retired (12 pairs resolved), so this
//   family no longer lists as expected output; a containment
//   listing of this class from here on is a new defect.
//   --write-hashes (with --texts or --live): rebuild the
//   registry from the pull for the CSV's key set.
//
// USAGE (one line, from anywhere):
//   node scripts/route-mode/audit-duplicates.mjs
//   node scripts/route-mode/audit-duplicates.mjs --texts <pull.json>
//   MILES_SUPABASE_ANON_KEY=<anon key> node scripts/route-mode/audit-duplicates.mjs --live
//   MILES_SUPABASE_ANON_KEY=<anon key> node scripts/route-mode/audit-duplicates.mjs --live --write-hashes
// A pull JSON is the diagnosis format: an array of
// { place_key, angle, story_text } (extra fields ignored).
// Exit 0 = clean; exit 1 = a hard failure (listed).

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(here, '..', '..');
const wsRoot = join(repoRoot, '..');
const csvPath = join(wsRoot, 'story-tags.csv');
const registryPath = join(wsRoot, 'story-text-hashes.json');
const SUPABASE_URL = 'https://yejpouwceyxgjptsemtg.supabase.co';
const CONTAINMENT_FAIL = 0.7;

const args = process.argv.slice(2);
const textsIdx = args.indexOf('--texts');
const textsPath = textsIdx >= 0 ? args[textsIdx + 1] : null;
const live = args.includes('--live');
const writeHashes = args.includes('--write-hashes');

const md5 = text => createHash('md5').update(text, 'utf8').digest('hex');
const keyOf = r => `${r.place_key}|${r.angle}`;
const placeOf = k => k.slice(0, k.indexOf('|'));

function parseCsv(text) {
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
        } else quoted = false;
      } else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some(v => v.trim().length > 0)) rows.push(row);
      row = [];
    } else field += ch;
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

async function loadPull() {
  if (textsPath) {
    const raw = JSON.parse(readFileSync(textsPath, 'utf8'));
    return raw.map(r => ({ place_key: r.place_key, angle: r.angle, story_text: r.story_text }));
  }
  if (live) {
    const key = process.env.MILES_SUPABASE_ANON_KEY;
    if (!key) {
      throw new Error('--live needs MILES_SUPABASE_ANON_KEY in the environment (the public anon key; never commit it)');
    }
    const rows = [];
    // PostgREST caps every response at 1,000 rows server-side
    // (settled Dec 1, 2026): page by range until a short page.
    for (let from = 0; ; from += 1000) {
      const res = await fetch(
        `${SUPABASE_URL}/rest/v1/story_library?select=place_key,angle,story_text&order=place_key,angle`,
        { headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `${from}-${from + 999}` } },
      );
      if (!res.ok) throw new Error(`library pull failed: HTTP ${res.status}`);
      const page = await res.json();
      rows.push(...page);
      if (page.length < 1000) break;
    }
    return rows;
  }
  return null;
}

/** md5-identity checks over a key→md5 map. Returns failure strings. */
function identityFailures(hashes) {
  const failures = [];
  const byMd5 = new Map();
  for (const [key, h] of Object.entries(hashes)) {
    const list = byMd5.get(h) ?? [];
    list.push(key);
    byMd5.set(h, list);
  }
  for (const [h, keys] of byMd5) {
    if (keys.length < 2) continue;
    const places = new Set(keys.map(placeOf));
    if (places.size > 1) {
      failures.push(`cross-place identity: md5 ${h} under ${keys.join(', ')}`);
    } else {
      failures.push(`within-place identity: md5 ${h} under ${keys.join(', ')}`);
    }
  }
  return failures;
}

function shingles(text, n = 8) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  const set = new Set();
  for (let i = 0; i + n <= words.length; i++) set.add(words.slice(i, i + n).join(' '));
  return set;
}

/** Cross-place containment ≥ threshold over full texts (md5-equal pairs excluded). */
function containmentFailures(pull) {
  const failures = [];
  const sets = pull.map(r => shingles(r.story_text));
  const index = new Map(); // shingle → row indices
  sets.forEach((set, i) => {
    for (const s of set) {
      const list = index.get(s) ?? [];
      list.push(i);
      index.set(s, list);
    }
  });
  const candidates = new Set();
  for (const list of index.values()) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const i = Math.min(list[a], list[b]);
        const j = Math.max(list[a], list[b]);
        candidates.add(`${i}:${j}`);
      }
    }
  }
  for (const pair of candidates) {
    const [i, j] = pair.split(':').map(Number);
    const a = pull[i];
    const b = pull[j];
    if (a.place_key === b.place_key) continue;
    if (md5(a.story_text) === md5(b.story_text)) continue; // identity section owns it
    const inter = [...sets[i]].filter(s => sets[j].has(s)).length;
    const containment = inter / Math.max(1, Math.min(sets[i].size, sets[j].size));
    if (containment >= CONTAINMENT_FAIL) {
      failures.push(
        `cross-place containment ${containment.toFixed(2)}: ${keyOf(a)} × ${keyOf(b)}`,
      );
    }
  }
  return failures;
}

const csvRows = parseCsv(readFileSync(csvPath, 'utf8'));
const csvKeys = new Set(csvRows.map(keyOf));
const failures = [];
const notes = [];

// ── Registration mode: registry vs CSV + identity ──────────
if (!existsSync(registryPath)) {
  failures.push(`registry missing: ${registryPath} (run with --live --write-hashes or --texts <pull> --write-hashes)`);
} else {
  const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
  const regKeys = new Set(Object.keys(registry));
  const unhashed = [...csvKeys].filter(k => !regKeys.has(k));
  const unregistered = [...regKeys].filter(k => !csvKeys.has(k));
  if (unhashed.length > 0) failures.push(`${unhashed.length} registration(s) with no hash: ${unhashed.slice(0, 5).join(', ')}`);
  if (unregistered.length > 0) failures.push(`${unregistered.length} hash(es) with no registration: ${unregistered.slice(0, 5).join(', ')}`);
  failures.push(...identityFailures(registry).map(f => `registry: ${f}`));
  notes.push(`registration: ${csvKeys.size} rows, registry in sync, identity clean unless listed above`);
}

// ── Scan modes: full text scan over a pull ─────────────────
const pull = await loadPull();
if (pull) {
  const pullHashes = {};
  for (const r of pull) pullHashes[keyOf(r)] = md5(r.story_text);
  failures.push(...identityFailures(pullHashes).map(f => `library: ${f}`));
  failures.push(...containmentFailures(pull).map(f => `library: ${f}`));

  const pullKeys = new Set(Object.keys(pullHashes));
  const inDbNotRegistered = [...pullKeys].filter(k => !csvKeys.has(k));
  const registeredNotInDb = [...csvKeys].filter(k => !pullKeys.has(k));
  if (registeredNotInDb.length > 0) {
    failures.push(
      `${registeredNotInDb.length} registered row(s) absent from the library: ${registeredNotInDb.slice(0, 5).join(', ')}`,
    );
  }
  if (inDbNotRegistered.length > 0) {
    notes.push(
      `library rows with no registration (${inDbNotRegistered.length}) — retired registrations awaiting the delete paste and/or runtime promotions awaiting registration: ${inDbNotRegistered.slice(0, 8).join(', ')}${inDbNotRegistered.length > 8 ? ', …' : ''}`,
    );
  }
  if (existsSync(registryPath)) {
    const registry = JSON.parse(readFileSync(registryPath, 'utf8'));
    const stale = Object.keys(registry).filter(k => pullHashes[k] && pullHashes[k] !== registry[k]);
    if (stale.length > 0) {
      failures.push(`${stale.length} registry hash(es) disagree with the library text: ${stale.slice(0, 5).join(', ')}`);
    }
  }
  notes.push(`library scan: ${pull.length} rows pulled`);

  if (writeHashes) {
    const registry = {};
    for (const k of [...csvKeys].sort()) {
      if (pullHashes[k]) registry[k] = pullHashes[k];
    }
    writeFileSync(registryPath, JSON.stringify(registry, null, 0) + '\n');
    notes.push(`registry rewritten: ${Object.keys(registry).length} hashes → ${registryPath}`);
  }
}

for (const n of notes) console.log(`note: ${n}`);
if (failures.length > 0) {
  for (const f of failures) console.error(`FAIL: ${f}`);
  console.error(`audit-duplicates: ${failures.length} hard failure(s)`);
  process.exit(1);
}
console.log('audit-duplicates: clean');
