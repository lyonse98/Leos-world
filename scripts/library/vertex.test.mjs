// Offline tests for the Vertex builder transport. Zero credentials,
// zero network, zero spend: fetch and the token provider are mocks,
// and the JWT test signs with a throwaway RSA key generated in-test.
//
// Run: node --test scripts/library/vertex.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  vertexConfig, builderBackend, vertexEndpoint, buildServiceAccountJwt,
  makeServiceAccountTokenProvider, createVertexClient, vertexGenerateText,
  vertexTts, estimateTtsCostUsd, VERTEX_TTS_MODEL,
} from './vertex.mjs';

const fakeToken = async () => 'test-access-token';

function mockFetch(handler) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url, opts, body: typeof opts.body === 'string' && opts.body.startsWith('{') ? JSON.parse(opts.body) : null });
    return handler(url, opts);
  };
  fn.calls = calls;
  return fn;
}

const okJson = (json) => ({ ok: true, status: 200, json: async () => json, text: async () => JSON.stringify(json) });

test('endpoint: global location uses the bare aiplatform host + publisher path', () => {
  const url = vertexEndpoint({ projectId: 'miles-proj', location: 'global' }, 'gemini-3.8-flash');
  assert.equal(url, 'https://aiplatform.googleapis.com/v1/projects/miles-proj/locations/global/publishers/google/models/gemini-3.8-flash:generateContent');
});

test('endpoint: regional location uses the regional host', () => {
  const url = vertexEndpoint({ projectId: 'p', location: 'us-central1' }, 'gemini-3.8-flash');
  assert.equal(url, 'https://us-central1-aiplatform.googleapis.com/v1/projects/p/locations/us-central1/publishers/google/models/gemini-3.8-flash:generateContent');
});

test('config: missing pieces are named exactly, defaults sane', () => {
  const cfg = vertexConfig({});
  assert.equal(cfg.location, 'global');
  assert.equal(cfg.missing.length, 2);
  assert.match(cfg.missing[0], /LEO_VERTEX_PROJECT_ID/);
  assert.match(cfg.missing[1], /GOOGLE_APPLICATION_CREDENTIALS/);
  const full = vertexConfig({ LEO_VERTEX_PROJECT_ID: 'x', GOOGLE_APPLICATION_CREDENTIALS: '/tmp/k.json' });
  assert.deepEqual(full.missing, []);
  assert.equal(builderBackend({}), 'aistudio');
  assert.equal(builderBackend({ LEO_BUILDER_BACKEND: 'vertex' }), 'vertex');
});

test('text: request shape (model path, contents, system instruction) + response parsing', async () => {
  const fetchImpl = mockFetch(async () => okJson({
    candidates: [{ content: { parts: [{ text: '  a story  ' }] } }],
    usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 3 },
    modelVersion: 'gemini-3.8-flash-001',
  }));
  const client = createVertexClient({ projectId: 'miles-proj', location: 'global', getAccessToken: fakeToken, fetchImpl });
  const r = await vertexGenerateText(client, { model: 'gemini-3.8-flash', prompt: 'PROMPT', systemInstruction: 'PERSONA' }, { attempts: 1 });
  assert.equal(r.text, 'a story');
  assert.equal(r.usageMetadata.promptTokenCount, 10);
  const call = fetchImpl.calls[0];
  assert.match(call.url, /\/publishers\/google\/models\/gemini-3\.8-flash:generateContent$/);
  assert.equal(call.opts.headers.Authorization, 'Bearer test-access-token');
  assert.deepEqual(call.body.contents, [{ role: 'user', parts: [{ text: 'PROMPT' }] }]);
  assert.deepEqual(call.body.systemInstruction, { parts: [{ text: 'PERSONA' }] });
});

test('tts: request shape (Puck voiceConfig, AUDIO modality, global TTS endpoint) + audio decode', async () => {
  const pcm = Buffer.from([1, 2, 3, 4]);
  const fetchImpl = mockFetch(async () => okJson({
    candidates: [{ content: { parts: [{ inlineData: { mimeType: 'audio/L16;rate=24000', data: pcm.toString('base64') } }] } }],
    usageMetadata: { candidatesTokenCount: 100 },
  }));
  // Client default location is regional on purpose: TTS must still go global.
  const client = createVertexClient({ projectId: 'miles-proj', location: 'us-central1', getAccessToken: fakeToken, fetchImpl });
  const r = await vertexTts(client, 'Hello San Diego.', { voice: 'Puck' });
  assert.deepEqual(r.bytes, pcm);
  assert.equal(r.mimeType, 'audio/L16;rate=24000');
  const call = fetchImpl.calls[0];
  assert.match(call.url, /^https:\/\/aiplatform\.googleapis\.com\/v1\/projects\/miles-proj\/locations\/global\/publishers\/google\/models\/gemini-3\.8-flash-tts:generateContent$/);
  assert.equal(VERTEX_TTS_MODEL, 'gemini-3.8-flash-tts');
  assert.deepEqual(call.body.generationConfig, {
    responseModalities: ['AUDIO'],
    speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Puck' } } },
  });
  assert.deepEqual(call.body.contents, [{ role: 'user', parts: [{ text: 'Hello San Diego.' }] }]);
});

test('jwt: RS256 header, service-account claims, signed with the SA key', () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const jwt = buildServiceAccountJwt({ client_email: 'builder@miles-proj.iam.gserviceaccount.com', private_key: pem }, 1700000000);
  const [h, c, sig] = jwt.split('.');
  const header = JSON.parse(Buffer.from(h, 'base64url').toString());
  const claims = JSON.parse(Buffer.from(c, 'base64url').toString());
  assert.equal(header.alg, 'RS256');
  assert.equal(claims.iss, 'builder@miles-proj.iam.gserviceaccount.com');
  assert.equal(claims.aud, 'https://oauth2.googleapis.com/token');
  assert.equal(claims.scope, 'https://www.googleapis.com/auth/cloud-platform');
  assert.equal(claims.exp - claims.iat, 3600);
  assert.ok(sig.length > 100);
});

test('token provider: exchanges the JWT at the oauth2 endpoint and caches', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const dir = mkdtempSync(path.join(tmpdir(), 'leo-vertex-test-'));
  const keyPath = path.join(dir, 'sa.json');
  writeFileSync(keyPath, JSON.stringify({
    type: 'service_account',
    client_email: 'builder@miles-proj.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }), { mode: 0o600 });
  const fetchImpl = mockFetch(async (url) => {
    assert.equal(url, 'https://oauth2.googleapis.com/token');
    return okJson({ access_token: 'ya29.test', expires_in: 3600 });
  });
  const getToken = makeServiceAccountTokenProvider(keyPath, { fetchImpl });
  assert.equal(await getToken(), 'ya29.test');
  assert.equal(await getToken(), 'ya29.test');
  assert.equal(fetchImpl.calls.length, 1); // second call served from cache
  const body = new URLSearchParams(fetchImpl.calls[0].opts.body);
  assert.equal(body.get('grant_type'), 'urn:ietf:params:oauth:grant-type:jwt-bearer');
  assert.ok(body.get('assertion').split('.').length === 3);
});

test('estimate: pilot-sized set costs cents, not dollars', () => {
  const est = estimateTtsCostUsd(['x'.repeat(5631)]);
  assert.ok(est.estUsd > 0 && est.estUsd < 1, `expected <$1, got $${est.estUsd}`);
  assert.ok(est.audioTokens > est.inputTokens);
});
