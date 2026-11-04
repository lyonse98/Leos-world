// Ingest the built library corpus into Supabase: audio → tts-audio
// bucket at library/<place_key>/<angle>.wav, rows → story_library.
//
// IDEMPOTENT: storage uploads use x-upsert:false (an existing object is
// left untouched), and row inserts carry
// `Prefer: resolution=ignore-duplicates` (an existing (place_key,
// angle) row is left untouched). Safe to re-run.
//
// DO NOT RUN until the story_library migration
// (20261025234500_create_story_library.sql) has been applied — the table
// does not exist yet. Written Oct 25, 2026, alongside the corpus build;
// the corpus manifest is the input.
//
//   node scripts/library/ingest.mjs [--dry-run]
//
// FINAL STEP (composer v3.1, commit E): after a real (non-dry-run)
// ingest, this script regenerates the app repo's bundled route
// tags via lib.mjs's regenRouteTags() — see the rule in lib.mjs's
// header. The regenerated src/data/routeTags.ts lands in the repo
// working tree; commit it alongside the content work.

import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { loadKeys, regenRouteTags } from './lib.mjs';

const corpusDir = process.env.LEO_CORPUS_DIR || path.join(homedir(), 'workspace/leos-world/library-corpus');
const manifestPath = path.join(corpusDir, 'manifest.json');
const audioDir = path.join(corpusDir, 'audio');
const dryRun = process.argv.includes('--dry-run');

if (!existsSync(manifestPath)) {
  console.error('[ingest] no corpus manifest found — build the corpus first');
  process.exit(1);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const ready = manifest.filter(e => e.story_text && e.audio_file);
console.log(`[ingest] ${ready.length} corpus entries ready (${manifest.length - ready.length} incomplete, skipped)`);

const keys = await loadKeys();
if (!keys.supabaseUrl) throw new Error('Supabase URL not found in live bundle');
const base = keys.supabaseUrl;
const headers = {
  apikey: keys.anonKey,
  Authorization: `Bearer ${keys.anonKey}`,
};

let uploaded = 0;
let rows = 0;
for (const e of ready) {
  // place_key stays canonical (the app's normalizePlaceKey output, accents and
  // all — Postgres is fine with it), but Supabase Storage REJECTS non-ASCII
  // object keys (InvalidKey for 'ñ', 'á', '–'), so the storage key is an
  // ASCII-folded rendering of the same key. audio_path stores the folded key,
  // which is all the app ever reads.
  const asciiPlace = e.place_key
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[–—]/g, '-')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9 .'-]/gi, '')
    .replace(/\s+/g, ' ');
  const bucketKey = `library/${asciiPlace}/${e.angle}.wav`;
  const filePath = path.join(audioDir, e.audio_file);
  if (dryRun) {
    console.log(`[ingest] DRY RUN would upload ${e.audio_file} → ${bucketKey} and upsert (${e.place_key}, ${e.angle})`);
    continue;
  }
  const bytes = readFileSync(filePath);
  // Supabase Storage signals a duplicate as HTTP 400 with a KeyAlreadyExists
  // body (NOT HTTP 409) when x-upsert is false — that is the idempotent
  // outcome, not an error. Retry transient stalls on a fresh connection.
  let done = false;
  for (let attempt = 1; attempt <= 3 && !done; attempt++) {
    try {
      const up = await fetch(`${base}/storage/v1/object/tts-audio/${bucketKey.split('/').map(encodeURIComponent).join('/')}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'audio/wav', 'x-upsert': 'false' },
        body: bytes,
        signal: AbortSignal.timeout(120_000),
      });
      if (up.ok) { uploaded++; done = true; }
      else {
        const body = await up.text();
        if (up.status === 409 || body.includes('KeyAlreadyExists') || body.includes('already exists')) done = true;
        else throw new Error(`HTTP ${up.status} ${body.slice(0, 200)}`);
      }
    } catch (err) {
      if (attempt === 3) throw new Error(`storage upload failed for ${bucketKey}: ${err.message}`);
      console.warn(`  upload attempt ${attempt} failed for ${bucketKey} (${err.message}); retrying`);
    }
  }

  const row = {
    place_key: e.place_key,
    place_name: e.place_name,
    angle: e.angle,
    lat: e.lat,
    lng: e.lng,
    story_text: e.story_text,
    audio_path: bucketKey,
    persona_version: e.persona_version,
    model: e.model,
    voice: e.voice,
  };
  const ins = await fetch(`${base}/rest/v1/story_library`, {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      Prefer: 'resolution=ignore-duplicates,return=minimal',
    },
    body: JSON.stringify(row),
  });
  if (!ins.ok) {
    throw new Error(`story_library insert failed for ${bucketKey}: HTTP ${ins.status} ${(await ins.text()).slice(0, 200)}`);
  }
  rows++;
}
console.log(`[ingest] done: ${uploaded} audio uploads (${ready.length - uploaded} already present), ${rows} row upserts attempted`);

// FINAL STEP (composer v3.1, commit E): regenerate the app's
// bundled route tags from story-tags.csv, so the rows just
// ingested are visible to route mode's thread/climax/portal
// logic on the next publish. Skipped on --dry-run (a dry run
// has no side effects).
if (!dryRun) regenRouteTags();
else console.log('[ingest] dry run — route-tag regeneration skipped');
