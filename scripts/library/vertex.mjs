// Vertex AI transport for the OFFLINE library builders.
//
// Builders-only: the live app never imports this file and keeps
// serving from AI Studio. lib.mjs selects this transport only when
// LEO_BUILDER_BACKEND=vertex; unset (or 'aistudio') keeps the
// existing AI Studio path byte-identical.
//
// Why a hand-rolled REST client instead of an SDK: the repo's
// dependency tree has @google/genai (AI Studio key auth) but no
// google-auth-library, and everything Vertex needs here is two
// POSTs — an OAuth2 JWT-bearer exchange for a service-account key
// and :generateContent on aiplatform.googleapis.com. Node's
// built-in crypto signs the JWT (RS256); no new dependencies.
//
// Auth: GOOGLE_APPLICATION_CREDENTIALS must point at a service
// account JSON key file. The key material is read from that file
// and used to sign; it is NEVER logged, printed, or copied.
//
// Model mapping (researched Nov 10, 2026 — see
// ~/workspace/leos-world/vertex-pilot-runbook-2026-11-10.md):
// - Text: the builders use app.LEO_MODEL_ID ('gemini-3.8-flash'),
//   which Vertex serves under the same model id (global endpoint).
// - TTS: AI Studio's 'gemini-3.8-flash-tts' is served on Vertex
//   under the SAME model id, with the same 30 prebuilt voices
//   (incl. 'Puck'), via :generateContent with responseModalities
//   ['AUDIO'] — but ONLY from the 'global' location, and the model
//   is Preview on Vertex. Older Vertex TTS ids differ (e.g.
//   'gemini-2.5-flash-tts', no '-preview-' suffix) — do not
//   substitute them silently; equivalence is what the pilot A/Bs.
// - Batch: Vertex batch inference does NOT list any TTS model as
//   supported (its supported list is text/image models), so there
//   is no Vertex equivalent of submitTtsBatch/pollTtsBatch here —
//   Vertex TTS renders are synchronous calls, like liveTts.

import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

export const VERTEX_TTS_MODEL = 'gemini-3.8-flash-tts'; // same id as AI Studio TTS_MODEL in lib.mjs
export const VERTEX_TTS_LOCATION = 'global'; // Vertex serves the Gemini TTS models from global only
export const VERTEX_DEFAULT_LOCATION = 'global';

// Published Vertex rates for gemini-3.8-flash-tts used ONLY for
// pre-flight estimates (Google pricing page as aggregated Oct 21,
// 2026; rates double on Jan 1, 2027 — re-check before budgeting).
// Audio output is metered at ~25 audio tokens per second of speech.
export const VERTEX_TTS_PRICING = {
  inputUsdPerMTok: 0.5,
  audioOutputUsdPerMTok: 9.0,
  audioTokensPerSecond: 25,
  charsPerSecondSpeech: 13.5, // ~810 chars/min narration pace, for duration estimates
  charsPerToken: 4, // rough text-token estimate for pre-flight only
};

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';

const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- config

// Reads Vertex config from env. Returns { projectId, location,
// credentialsPath, missing: [...] } — `missing` names each absent
// piece by its env var so callers can print exactly what Erik (or
// the operator) still has to provide. Never reads the key file.
export function vertexConfig(env = process.env) {
  const projectId = env.LEO_VERTEX_PROJECT_ID || env.GOOGLE_CLOUD_PROJECT || null;
  const location = env.LEO_VERTEX_LOCATION || env.GOOGLE_CLOUD_LOCATION || VERTEX_DEFAULT_LOCATION;
  const credentialsPath = env.GOOGLE_APPLICATION_CREDENTIALS || null;
  const missing = [];
  if (!projectId) missing.push('LEO_VERTEX_PROJECT_ID (or GOOGLE_CLOUD_PROJECT) — the Google Cloud project id on the Miles billing account');
  if (!credentialsPath) missing.push('GOOGLE_APPLICATION_CREDENTIALS — path to the service-account JSON key file (handed over via the Secure Vault flow, never pasted in chat)');
  return { projectId, location, credentialsPath, missing };
}

export function builderBackend(env = process.env) {
  return (env.LEO_BUILDER_BACKEND || 'aistudio').toLowerCase();
}

// ---------------------------------------------------------------- endpoints

export function vertexEndpoint({ projectId, location }, model, method = 'generateContent') {
  const host = location === 'global' ? 'aiplatform.googleapis.com' : `${location}-aiplatform.googleapis.com`;
  return `https://${host}/v1/projects/${projectId}/locations/${location}/publishers/google/models/${model}:${method}`;
}

// ---------------------------------------------------------------- auth
// Service-account JWT → OAuth2 access token (the standard
// jwt-bearer grant, https://developers.google.com/identity/protocols/oauth2/service-account).
// Token is cached in-process until ~60 s before expiry.

function base64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

export function buildServiceAccountJwt(sa, nowSec, signFn) {
  const header = { alg: 'RS256', typ: 'JWT' };
  const claims = {
    iss: sa.client_email,
    scope: CLOUD_PLATFORM_SCOPE,
    aud: TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600,
  };
  const unsigned = `${base64url(JSON.stringify(header))}.${base64url(JSON.stringify(claims))}`;
  const signer = signFn || ((data) => {
    const s = createSign('RSA-SHA256');
    s.update(data);
    s.end();
    return s.sign(sa.private_key);
  });
  return `${unsigned}.${base64url(signer(unsigned))}`;
}

export function makeServiceAccountTokenProvider(credentialsPath, { fetchImpl = fetch, now = () => Date.now() } = {}) {
  let cached = null;
  return async function getAccessToken() {
    if (cached && cached.expiresAtMs - 60000 > now()) return cached.token;
    let sa;
    try {
      sa = JSON.parse(readFileSync(credentialsPath, 'utf8'));
    } catch (e) {
      throw new Error(`Vertex auth: cannot read service-account key file at GOOGLE_APPLICATION_CREDENTIALS (${e.code || e.message})`);
    }
    if (!sa.client_email || !sa.private_key) {
      throw new Error('Vertex auth: service-account key file lacks client_email/private_key — not a service-account JSON key');
    }
    const assertion = buildServiceAccountJwt(sa, Math.floor(now() / 1000));
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }).toString(),
    });
    if (!res.ok) {
      throw new Error(`Vertex auth: token exchange HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const json = await res.json();
    if (!json.access_token) throw new Error('Vertex auth: token exchange returned no access_token');
    cached = { token: json.access_token, expiresAtMs: now() + (json.expires_in || 3600) * 1000 };
    return cached.token;
  };
}

// ---------------------------------------------------------------- client

// createVertexClient({ projectId, location, getAccessToken, fetchImpl })
// getAccessToken/fetchImpl are injectable so the offline tests can
// drive the whole transport with mocks and zero credentials.
export function createVertexClient({ projectId, location = VERTEX_DEFAULT_LOCATION, getAccessToken, fetchImpl = fetch } = {}) {
  if (!projectId) throw new Error('Vertex: projectId is required');
  if (!getAccessToken) throw new Error('Vertex: getAccessToken provider is required');

  async function generateContent(model, body, { locationOverride } = {}) {
    const loc = locationOverride || location;
    const url = vertexEndpoint({ projectId, location: loc }, model);
    const token = await getAccessToken();
    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(180000),
      });
    } catch (e) {
      throw new Error(`Vertex generateContent network error (${model}): ${e.message}`);
    }
    if (!res.ok) {
      throw new Error(`Vertex generateContent HTTP ${res.status} (${model}): ${(await res.text()).slice(0, 300)}`);
    }
    return res.json();
  }

  return { projectId, location, generateContent };
}

// Default client from env (used by lib.mjs's seam and the pilot).
export function vertexClientFromEnv(env = process.env) {
  const cfg = vertexConfig(env);
  if (cfg.missing.length > 0) {
    throw new Error(`Vertex backend selected but not configured. Missing:\n- ${cfg.missing.join('\n- ')}`);
  }
  return {
    config: cfg,
    client: createVertexClient({
      projectId: cfg.projectId,
      location: cfg.location,
      getAccessToken: makeServiceAccountTokenProvider(cfg.credentialsPath),
    }),
  };
}

// ---------------------------------------------------------------- text
// Mirrors lib.mjs generateText's contract: prompt + system
// instruction in, trimmed text out, same 4-attempt backoff shape.

export async function vertexGenerateText(client, { model, prompt, systemInstruction, thinkingLevel }, { attempts = 4 } = {}) {
  let lastErr = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const json = await client.generateContent(model, {
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
        // Thinking cap (Vertex fill plan, Phase 0, Nov 10, 2026):
        // gemini-3.x takes thinkingConfig.thinkingLevel; the
        // uncapped pilot smoke burned ~400 thinking tokens on a
        // 16-token prompt, so bulk text work caps thinking LOW.
        ...(thinkingLevel ? { generationConfig: { thinkingConfig: { thinkingLevel } } } : {}),
      });
      const parts = json.candidates?.[0]?.content?.parts || [];
      const text = parts.map(p => p.text || '').join('').trim();
      if (!text) throw new Error('empty text response');
      return { text, usageMetadata: json.usageMetadata || null, modelVersion: json.modelVersion || null };
    } catch (e) {
      lastErr = e;
      const msg = String(e?.message || e);
      const is429 = msg.includes('429') || msg.toLowerCase().includes('resource_exhausted');
      if (attempt < attempts) {
        const backoff = is429 ? 30000 * attempt : 5000 * attempt;
        console.warn(`[vertex-text] attempt ${attempt} failed (${msg.slice(0, 120)}) — backing off ${backoff / 1000}s`);
        await sleep(backoff);
      }
    }
  }
  throw lastErr;
}

// ---------------------------------------------------------------- TTS
// Mirrors lib.mjs liveTts's contract: spoken text in,
// { mimeType, bytes } out — plus usageMetadata for the burn ledger.
// Forces the global location: Vertex serves the Gemini TTS models
// from global only, regardless of the client's default location.

export async function vertexTts(client, spokenText, { model = VERTEX_TTS_MODEL, voice } = {}) {
  if (!voice) throw new Error('Vertex TTS: voice is required (pass lib.mjs TTS_VOICE)');
  const json = await client.generateContent(model, {
    contents: [{ role: 'user', parts: [{ text: spokenText }] }],
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } },
    },
  }, { locationOverride: VERTEX_TTS_LOCATION });
  const part = json.candidates?.[0]?.content?.parts?.find(p => p.inlineData || p.inline_data);
  const data = part?.inlineData || part?.inline_data;
  if (!data?.data) throw new Error('Vertex TTS: no inline audio data in response');
  return {
    mimeType: data.mimeType || data.mime_type || '',
    bytes: Buffer.from(data.data, 'base64'),
    usageMetadata: json.usageMetadata || null,
    modelVersion: json.modelVersion || null,
  };
}

// ---------------------------------------------------------------- estimates

// Pre-flight burn estimate for a set of texts at the published
// rates above. Deliberately padded (duration at a slow narration
// pace, tokens rounded up) — an estimate that aborts a pilot must
// err high, never low.
export function estimateTtsCostUsd(texts, pricing = VERTEX_TTS_PRICING) {
  let inputTokens = 0;
  let audioTokens = 0;
  let estSeconds = 0;
  for (const t of texts) {
    inputTokens += Math.ceil(t.length / pricing.charsPerToken);
    const secs = t.length / pricing.charsPerSecondSpeech;
    estSeconds += secs;
    audioTokens += Math.ceil(secs * pricing.audioTokensPerSecond);
  }
  const usd = (inputTokens / 1e6) * pricing.inputUsdPerMTok + (audioTokens / 1e6) * pricing.audioOutputUsdPerMTok;
  return { inputTokens, audioTokens, estSeconds: Math.round(estSeconds * 10) / 10, estUsd: Math.round(usd * 10000) / 10000 };
}
