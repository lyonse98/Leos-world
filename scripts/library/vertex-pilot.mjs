// Measured Vertex AI pilot for the library builders — PILOT ONLY.
//
// Renders a SMALL fixed set of already-written, gate-passed texts
// (default: the first 3 units of the city-works pilot staging file)
// through Vertex AI TTS (voice Puck), writes WAVs + a burn ledger
// to ~/workspace/leos-world/vertex-pilot-output/, and stops there.
// It does NOT ingest anything, does NOT touch Supabase, and does NOT
// change any app serve path. (The city-works texts themselves are
// scheduled to render for the library as a January rider — this
// pilot only borrows their text to isolate Vertex TTS + burn; its
// output directory is scratch and must never be ingested.)
//
// Hard cap: pre-flight estimate at published Vertex rates must come
// in under LEO_VERTEX_PILOT_CAP_USD (default $20) or the pilot
// aborts before any call. Expected actual burn is well under $1.
//
// Audio finish note: pilot WAVs pass through lib.mjs ensureWav()
// (raw PCM → WAV wrap) ONLY — the same as every builder render.
// The -21 dBFS RMS / 700 ms breath finish lives in the APP's
// src/core/audioFinish.ts and is applied to live renders at serve
// time, not in the builder path; so pilot files are unfinished in
// exactly the way all library builder renders are. The ledger
// records each file's raw RMS dBFS so the pilot output can be
// compared against the -21 dBFS shelf target numerically.
//
// Usage:
//   node scripts/library/vertex-pilot.mjs --dry-run   # estimate only, no creds needed
//   LEO_BUILDER_BACKEND=vertex LEO_VERTEX_PROJECT_ID=... \
//   GOOGLE_APPLICATION_CREDENTIALS=/path/to/sa-key.json \
//     node scripts/library/vertex-pilot.mjs           # live pilot (needs Erik's console steps first)

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { ensureWav, wavDurationSec, TTS_VOICE } from './lib.mjs';
import {
  vertexConfig, vertexClientFromEnv, vertexTts, vertexGenerateText,
  estimateTtsCostUsd, VERTEX_TTS_MODEL, VERTEX_TTS_PRICING,
} from './vertex.mjs';

const dryRun = process.argv.includes('--dry-run');
const skipTextSmoke = process.argv.includes('--no-text-smoke');
const capUsd = parseFloat(process.env.LEO_VERTEX_PILOT_CAP_USD || '20');
const count = parseInt(process.env.LEO_PILOT_COUNT || '3', 10);
const textsPath = process.env.LEO_PILOT_TEXTS
  || path.join(homedir(), 'workspace/leos-world/fill-city-works-pilot/texts.json');
const outDir = process.env.LEO_PILOT_OUT_DIR
  || path.join(homedir(), 'workspace/leos-world/vertex-pilot-output');

// RMS level of a 16-bit PCM WAV (the shelf target is -21 dBFS).
function rmsDbfs(wavBytes) {
  if (wavBytes.length < 46 || wavBytes.toString('ascii', 0, 4) !== 'RIFF') return null;
  let sum = 0;
  let n = 0;
  for (let i = 44; i + 1 < wavBytes.length; i += 2) {
    const s = wavBytes.readInt16LE(i) / 32768;
    sum += s * s;
    n++;
  }
  if (!n) return null;
  const rms = Math.sqrt(sum / n);
  return rms > 0 ? Math.round(20 * Math.log10(rms) * 10) / 10 : null;
}

const units = JSON.parse(readFileSync(textsPath, 'utf8')).slice(0, count);
if (units.length === 0) {
  console.error(`[pilot] no units found in ${textsPath}`);
  process.exit(1);
}
const texts = units.map(u => u.story_text);
const estimate = estimateTtsCostUsd(texts);
console.log(`[pilot] ${units.length} units, ${texts.join('').length} chars total`);
console.log(`[pilot] pre-flight estimate: ~${estimate.inputTokens} input tokens, ~${estimate.audioTokens} audio tokens (~${estimate.estSeconds}s speech), ≈ $${estimate.estUsd} at published Vertex rates ($${VERTEX_TTS_PRICING.inputUsdPerMTok}/MTok in, $${VERTEX_TTS_PRICING.audioOutputUsdPerMTok}/MTok audio out)`);
if (estimate.estUsd > capUsd) {
  console.error(`[pilot] ABORT: estimate $${estimate.estUsd} exceeds hard cap $${capUsd} (LEO_VERTEX_PILOT_CAP_USD)`);
  process.exit(1);
}
console.log(`[pilot] estimate is under the $${capUsd} hard cap`);
if (dryRun) {
  console.log('[pilot] --dry-run: no calls made, nothing spent.');
  process.exit(0);
}

const cfg = vertexConfig();
if (cfg.missing.length > 0) {
  console.error('[pilot] cannot run — Vertex is not configured. Missing pieces:');
  for (const m of cfg.missing) console.error(`  - ${m}`);
  console.error('  - (also set LEO_VERTEX_LOCATION=global if not using the default; TTS is served from global only)');
  console.error('[pilot] See ~/workspace/leos-world/vertex-pilot-runbook-2026-11-10.md for the exact console steps that create these.');
  process.exit(2);
}
if ((process.env.LEO_BUILDER_BACKEND || '') !== 'vertex') {
  console.error('[pilot] LEO_BUILDER_BACKEND is not "vertex" — refusing to run the Vertex pilot on the AI Studio backend.');
  process.exit(2);
}

mkdirSync(outDir, { recursive: true });
const { client } = vertexClientFromEnv();
const ledger = {
  pilot: 'vertex-tts-pilot',
  startedAt: new Date().toISOString(),
  projectId: cfg.projectId,
  location: cfg.location,
  ttsModel: VERTEX_TTS_MODEL,
  voice: TTS_VOICE,
  capUsd,
  preflightEstimate: estimate,
  pricingUsedForEstimate: VERTEX_TTS_PRICING,
  audioFinish: 'ensureWav only (builder standard); -21 dBFS / 700 ms breath finish is app-side (src/core/audioFinish.ts) at serve time — raw RMS recorded per unit for comparison',
  ingested: false,
  entries: [],
};

if (!skipTextSmoke) {
  const t0 = Date.now();
  const r = await vertexGenerateText(client, {
    model: 'gemini-3.8-flash',
    prompt: 'Reply with exactly one short sentence describing the weather over San Diego Bay at dawn.',
  }, { attempts: 1 });
  ledger.entries.push({
    type: 'text-smoke', model: 'gemini-3.8-flash', wallMs: Date.now() - t0,
    usageMetadata: r.usageMetadata, charsOut: r.text.length,
  });
  console.log(`[pilot] text smoke OK (${Date.now() - t0} ms, usage: ${JSON.stringify(r.usageMetadata)})`);
}

for (const u of units) {
  const t0 = Date.now();
  const r = await vertexTts(client, u.story_text, { voice: TTS_VOICE });
  const wallMs = Date.now() - t0;
  const { bytes, format } = ensureWav(r.bytes, r.mimeType);
  const file = `${u.place_key.replace(/[^a-z0-9]+/gi, '-')}-${u.angle}-vertex-pilot.wav`;
  writeFileSync(path.join(outDir, file), bytes);
  const entry = {
    type: 'tts', place_key: u.place_key, angle: u.angle, file,
    chars: u.story_text.length, bytes: bytes.length, format,
    audioSeconds: wavDurationSec(bytes), rmsDbfs: rmsDbfs(bytes),
    wallMs, usageMetadata: r.usageMetadata, modelVersion: r.modelVersion,
  };
  ledger.entries.push(entry);
  console.log(`[pilot] ${u.place_key}: ${entry.audioSeconds}s audio, ${bytes.length} bytes, RMS ${entry.rmsDbfs} dBFS, ${wallMs} ms`);
}

ledger.finishedAt = new Date().toISOString();
writeFileSync(path.join(outDir, 'ledger.json'), JSON.stringify(ledger, null, 2));
const md = [
  '# Vertex pilot — burn ledger', '',
  `Run: ${ledger.startedAt} → ${ledger.finishedAt}`,
  `Project: ${ledger.projectId} · location: ${ledger.location} · model: ${ledger.ttsModel} · voice: ${ledger.voice}`,
  `Pre-flight estimate: $${estimate.estUsd} (cap $${capUsd}) · Ingested: NO (scratch output only)`, '',
  '| unit | chars | audio s | bytes | RMS dBFS | wall ms | usageMetadata |',
  '|---|---|---|---|---|---|---|',
  ...ledger.entries.filter(e => e.type === 'tts').map(e =>
    `| ${e.place_key} | ${e.chars} | ${e.audioSeconds} | ${e.bytes} | ${e.rmsDbfs} | ${e.wallMs} | ${JSON.stringify(e.usageMetadata)} |`),
  '',
  'Actual billed burn: read usageMetadata token counts above and multiply by the',
  'published rates in ledger.json (pricingUsedForEstimate), then cross-check against',
  'the Cloud Billing report for the project (the billing view is the definitive number).',
  'For a Puck A/B: compare these WAVs by ear against an existing AI Studio Puck',
  'render of a library story — same voice name, same model id, different surface;',
  'any audible difference is the equivalence risk the pilot exists to measure.',
].join('\n');
writeFileSync(path.join(outDir, 'LEDGER.md'), md);
console.log(`[pilot] done. Ledger: ${path.join(outDir, 'ledger.json')}`);
