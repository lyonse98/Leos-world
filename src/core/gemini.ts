// Gemini lanes for the fresh shell: story/Q&A text generation and
// speech synthesis, spoken to the public REST API directly.
//
// The economies live here because they are properties of the lanes
// (spec §5): a quota error trips only its (lane, model) pair, is
// never retried, and restores on cooldown expiry — never by probing.
// A priority waiter queue (spec S3) orders waiting work: live story
// generation outranks Q&A, which outranks prefetch; an in-flight
// request is never preempted.

import { LEO_MODEL_ID, LEO_QA_MODEL_ID, LEO_SYSTEM_INSTRUCTION } from '../services/leoPersona';
import { applyPronunciation } from '../services/pronunciation';
import { DUO_GENERATION_INSTRUCTION, EARL_TTS_VOICE, earlRenderPayload } from '../services/duoPersona';
import { earlRenderPlausible } from './duo';

export type Lane = 'story' | 'qa' | 'tts';

export class QuotaError extends Error {
  constructor(lane: Lane, model: string) {
    super(`quota exhausted for ${lane}/${model}`);
    this.name = 'QuotaError';
  }
}

// ------------------------------------------------------------ telemetry sink (P1 salvage)
//
// Lane-level events in A's vocabulary — generation_attempt per API
// attempt, quota_tripped at a breaker trip, question_timing per
// answered question — file through the owning tour's analytics
// emit. The lanes are module-level, so the tour registers its emit
// here at construction (the newest tour owns the sink). A metric
// must never break a lane: the sink call is wrapped and sinkless
// operation (tests, landing) is silent.

export type TelemetrySink = (type: string, payload: Record<string, unknown>) => void;

let telemetrySink: TelemetrySink | null = null;

export function setTelemetrySink(sink: TelemetrySink | null): void {
  telemetrySink = sink;
}

function tele(type: string, payload: Record<string, unknown>): void {
  try {
    telemetrySink?.(type, payload);
  } catch {
    /* a metric must never break a lane */
  }
}

// ------------------------------------------------------------ key selection (Dec 13, 2026)
//
// The Dec 13 drive: live generation failed 6/6 and synthesis
// with it, all session, fast. Probing the live bundle's keys
// (status/error-class only) named it: the Gemini key answers
// 403 "reported as leaked" — Google had blocked it — and the
// bundle's other key is service-blocked for
// generativelanguage.googleapis.com. Two code lessons stand
// regardless of that external cause:
//
//  (1) This module used ONE key (VITE_GEMINI_API_KEY) while
//      every Places lane tries every configured key and
//      treats a 403 as "try the next key" (the Nov 3, 2026
//      restriction-lists-differ finding). The Gemini lanes
//      now do the same over the three configured Google
//      keys: a key-class failure (leaked / invalid /
//      referrer- or service-blocked / permission) advances
//      to the next key; quota, network, server, and
//      bad-request failures do not — they are not the key's
//      fault, and the quota economy (never retry a quota
//      error) is untouched.
//  (2) A key that answered key-class-dead is rested for a
//      cooldown instead of being hammered first on every
//      call, and when every configured key is resting the
//      lanes fail FAST with the recorded class — so the
//      shelf/floor paths engage immediately instead of
//      racing a dead lane, and synthesisLaneDead() can tell
//      the micro-hello floor not to bet on live TTS. The
//      cooldown (not a session ban) leaves room for a
//      console-side restriction fix to heal mid-session;
//      a leaked key will not heal, and its cure is a
//      rotated key in a fresh publish, not code.

export type GeminiErrorClass =
  | 'quota'
  | 'key_leaked'
  | 'key_invalid'
  | 'key_referrer_blocked'
  | 'key_service_blocked'
  | 'permission'
  | 'model_not_found'
  | 'bad_request'
  | 'server'
  | 'network'
  | 'timeout'
  | 'empty_response'
  | 'malformed_response'
  | 'http_error';

/** A classified HTTP failure from a Gemini lane. Never carries key material. */
export class GeminiRequestError extends Error {
  readonly status: number;
  readonly errorClass: GeminiErrorClass;
  constructor(status: number, errorClass: GeminiErrorClass) {
    super(`gemini request failed (${status}, ${errorClass})`);
    this.name = 'GeminiRequestError';
    this.status = status;
    this.errorClass = errorClass;
  }
}

/**
 * Classify a non-OK Gemini response by status + body. Pure.
 * The specific key classes are read before quota: a leaked /
 * blocked key's body is the Dec 13 shape (403, fast, both
 * lanes), and naming it in telemetry is what makes the next
 * dead-lane drive diagnosable from the record alone.
 */
export function classifyGeminiHttpError(status: number, body: string): GeminiErrorClass {
  const text = body.toLowerCase();
  if (text.includes('reported as leaked')) return 'key_leaked';
  if (text.includes('api_key_http_referrer_blocked') || text.includes('requests from referer')) {
    return 'key_referrer_blocked';
  }
  if (
    text.includes('api_key_service_blocked') ||
    text.includes('permission denied on the service') ||
    (text.includes('access_denied') && text.includes('generativelanguage.googleapis.com'))
  ) {
    return 'key_service_blocked';
  }
  if (text.includes('api_key_invalid') || text.includes('api key not valid')) return 'key_invalid';
  if (status === 429 || text.includes('resource_exhausted') || text.includes('quota')) return 'quota';
  if (status === 404) return 'model_not_found';
  if (status === 401 || status === 403) return 'permission';
  if (status >= 500) return 'server';
  if (status === 400) return 'bad_request';
  return 'http_error';
}

/** Key-class failures advance to the next configured key; nothing else does. Pure. */
export function isKeyClassError(errorClass: GeminiErrorClass): boolean {
  return (
    errorClass === 'key_leaked' ||
    errorClass === 'key_invalid' ||
    errorClass === 'key_referrer_blocked' ||
    errorClass === 'key_service_blocked' ||
    errorClass === 'permission'
  );
}

const configuredKeys = (): string[] => {
  const raw = [
    import.meta.env.VITE_GEMINI_API_KEY as string | undefined,
    import.meta.env.VITE_GOOGLE_PLACES_API_KEY as string | undefined,
    import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined,
  ];
  return [...new Set(raw.map(k => (typeof k === 'string' ? k.trim() : '')).filter(k => k.length > 0))];
};

const KEY_REST_MS = 15 * 60_000;
/** Index into configuredKeys() → rest-until epoch ms, with the class that rested it. */
const keyRest = new Map<number, { until: number; errorClass: GeminiErrorClass }>();
/** The last key index that answered OK; tried first while it stands. */
let preferredKeyIndex = 0;

/**
 * The key indices to attempt, in order: the preferred (last
 * known-good) key first, then the rest, skipping keys still
 * resting after a key-class failure. Pure over its inputs.
 */
export function planKeyAttempts(
  keyCount: number,
  restUntilByIndex: ReadonlyMap<number, number>,
  preferredIndex: number,
  now: number,
): number[] {
  const order: number[] = [];
  if (preferredIndex >= 0 && preferredIndex < keyCount) order.push(preferredIndex);
  for (let i = 0; i < keyCount; i++) if (i !== preferredIndex) order.push(i);
  return order.filter(i => (restUntilByIndex.get(i) ?? 0) <= now);
}

function restMap(): Map<number, number> {
  return new Map([...keyRest.entries()].map(([i, r]) => [i, r.until]));
}

/**
 * True when every configured key is resting after a
 * key-class failure: live synthesis
 * cannot sound, and callers with a pre-rendered floor must
 * take it instead of betting on the lane.
 */
export function synthesisLaneDead(): boolean {
  if (quotaTripped('tts', TTS_MODEL_ID)) return true;
  const keys = configuredKeys();
  // No configured keys reads as UNKNOWN, not dead: the
  // bench harness fakes synthesis with no bundle keys
  // present, and a genuinely keyless publish still ends
  // at the floor via the hello's settle-time clip rescue.
  if (keys.length === 0) return false;
  return planKeyAttempts(keys.length, restMap(), preferredKeyIndex, Date.now()).length === 0;
}

/** The thrown error's telemetry shape: class + HTTP status, never message/key. */
function thrownClass(err: unknown): { errorClass: GeminiErrorClass; httpStatus: number | null } {
  if (err instanceof GeminiRequestError) return { errorClass: err.errorClass, httpStatus: err.status };
  if (err instanceof QuotaError) return { errorClass: 'quota', httpStatus: 429 };
  if ((err as { name?: string } | null)?.name === 'AbortError') {
    return { errorClass: 'timeout', httpStatus: null };
  }
  return { errorClass: 'network', httpStatus: null };
}

/**
 * One POST to generateContent, walking the configured keys:
 * a key-class failure rests that key and advances; any
 * other failure throws at once (quota trips the lane's
 * breaker, exactly as before). Returns the raw body text
 * of the first OK response. When every key is resting,
 * throws the recorded class immediately — no network call
 * against a lane already known dead.
 */
async function postGenerateContent(
  lane: Lane,
  model: string,
  body: Record<string, unknown>,
  timeoutMs: number,
): Promise<string> {
  const keys = configuredKeys();
  const plan = planKeyAttempts(keys.length, restMap(), preferredKeyIndex, Date.now());
  if (plan.length === 0) {
    const rested = [...keyRest.values()].sort((a, b) => b.until - a.until)[0];
    throw new GeminiRequestError(403, rested?.errorClass ?? 'key_invalid');
  }
  let lastKeyError: GeminiRequestError | null = null;
  for (const keyIndex of plan) {
    let res: Response;
    try {
      res = await fetchWithTimeout(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': keys[keyIndex] },
          body: JSON.stringify(body),
        },
        timeoutMs,
      );
    } catch (err) {
      throw err instanceof Error ? err : new Error('network failure');
    }
    const text = await res.text();
    if (res.ok) {
      preferredKeyIndex = keyIndex;
      keyRest.delete(keyIndex);
      return text;
    }
    const errorClass = classifyGeminiHttpError(res.status, text);
    if (errorClass === 'quota') {
      tripQuota(lane, model);
      throw new QuotaError(lane, model);
    }
    const failure = new GeminiRequestError(res.status, errorClass);
    if (!isKeyClassError(errorClass)) throw failure;
    keyRest.set(keyIndex, { until: Date.now() + KEY_REST_MS, errorClass });
    lastKeyError = failure;
  }
  throw lastKeyError ?? new GeminiRequestError(403, 'permission');
}

// ------------------------------------------------------------ quota breaker (E4/E5)

const COOLDOWNS_MS = [2 * 60_000, 15 * 60_000, 60 * 60_000];

interface BreakerState {
  trips: number;
  until: number;
}

const breakers = new Map<string, BreakerState>();

function breakerKey(lane: Lane, model: string): string {
  return `${lane}:${model}`;
}

function quotaTripped(lane: Lane, model: string): boolean {
  const state = breakers.get(breakerKey(lane, model));
  return Boolean(state && Date.now() < state.until);
}

function tripQuota(lane: Lane, model: string): void {
  const key = breakerKey(lane, model);
  const state = breakers.get(key) ?? { trips: 0, until: 0 };
  state.trips += 1;
  const cooldown = COOLDOWNS_MS[Math.min(state.trips - 1, COOLDOWNS_MS.length - 1)];
  state.until = Date.now() + cooldown;
  breakers.set(key, state);
  // P1 salvage: the trip is on the record in A's pipeline_diag
  // vocabulary, so a quota wall is readable per-event, not inferred.
  tele('quota_tripped', {
    model,
    source: lane,
    lane,
    stage: 'quota',
    reason: 'tripped',
    message: `${key} tripped (trip #${state.trips}) — quiet for ${Math.round(cooldown / 1000)}s`,
  });
}

// ------------------------------------------------------------ lane priority queue (S3)

const PRIORITY: Record<'live' | 'qa' | 'prefetch', number> = { live: 3, qa: 2, prefetch: 1 };

interface Queued<T> {
  priority: number;
  seq: number;
  run: () => Promise<T>;
  resolve: (value: T) => void;
  reject: (err: unknown) => void;
}

let laneBusy = false;
let laneSeq = 0;
const laneWaiters: Queued<unknown>[] = [];

function laneEnqueue<T>(kind: keyof typeof PRIORITY, run: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    laneWaiters.push({
      priority: PRIORITY[kind],
      seq: laneSeq++,
      run: run as () => Promise<unknown>,
      resolve: resolve as (value: unknown) => void,
      reject,
    });
    laneDrain();
  });
}

function laneDrain(): void {
  if (laneBusy) return;
  if (laneWaiters.length === 0) return;
  laneWaiters.sort((a, b) => b.priority - a.priority || a.seq - b.seq);
  const next = laneWaiters.shift() as Queued<unknown>;
  laneBusy = true;
  next
    .run()
    .then(next.resolve, next.reject)
    .finally(() => {
      laneBusy = false;
      laneDrain();
    });
}

// ------------------------------------------------------------ REST plumbing

/**
 * Every network call carries a hard timeout (field lesson: live
 * generation stalls without erroring — a request that neither
 * succeeds nor fails must still settle). An abort surfaces as a
 * normal failure to the caller; it is never a quota signal.
 */
const TEXT_TIMEOUT_MS = 45_000;
const TTS_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** Consecutive attempts per text lane since the last success (A's attempt index). */
const attemptStreak = new Map<Lane, number>();

/**
 * One generation, on the record (P1 salvage): every attempt files
 * generation_attempt with model / kind / attempt index / outcome —
 * failures included, so a drive of timeouts no longer reads as a
 * drive of slow successes. A breaker skip is not an attempt (A's
 * rule): it throws before the attempt is filed.
 */
async function generateContent(
  lane: Lane,
  model: string,
  systemInstruction: string,
  userText: string,
  maxOutputTokens?: number,
  thinkingOff = false,
): Promise<string> {
  if (quotaTripped(lane, model)) throw new QuotaError(lane, model);
  const attempts = (attemptStreak.get(lane) ?? 0) + 1;
  const kind = lane === 'qa' ? 'answer' : 'story';
  try {
    const out = await generateContentAttempt(lane, model, systemInstruction, userText, maxOutputTokens, thinkingOff);
    attemptStreak.set(lane, 0);
    tele('generation_attempt', { model, kind, attempts, reason: 'ok' });
    return out;
  } catch (err) {
    attemptStreak.set(lane, attempts);
    const reason =
      err instanceof QuotaError
        ? 'quota'
        : (err as { name?: string } | null)?.name === 'AbortError'
          ? 'timeout'
          : 'error';
    // Dec 13, 2026: reason alone ('error' 6/6) could not say
    // WHY the lane was dead. error_class/http_status ride
    // beside it — class only, never message or key material.
    const { errorClass, httpStatus } = thrownClass(err);
    tele('generation_attempt', {
      model,
      kind,
      attempts,
      reason,
      error_class: errorClass,
      http_status: httpStatus,
    });
    throw err;
  }
}

async function generateContentAttempt(
  lane: Lane,
  model: string,
  systemInstruction: string,
  userText: string,
  maxOutputTokens?: number,
  thinkingOff = false,
): Promise<string> {
  return generateContentPartsAttempt(
    lane,
    model,
    systemInstruction,
    [{ text: userText }],
    maxOutputTokens,
    thinkingOff,
  );
}

/**
 * The parts-shaped attempt (Dec 2, 2026 — the lookup seat's
 * vision path): identical lane, breaker, timeout and telemetry
 * discipline to the text attempt, with the user turn's parts
 * supplied by the caller so a call may carry an image beside
 * its text. Text-only callers keep the exact body they always
 * sent — the parts array is the only difference.
 */
async function generateContentPartsAttempt(
  lane: Lane,
  model: string,
  systemInstruction: string,
  parts: Record<string, unknown>[],
  maxOutputTokens?: number,
  thinkingOff = false,
): Promise<string> {
  if (quotaTripped(lane, model)) throw new QuotaError(lane, model);
  const body: Record<string, unknown> = {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: 'user', parts }],
    generationConfig: {
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
      ...(thinkingOff ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
    },
  };
  const text = await postGenerateContent(lane, model, body, TEXT_TIMEOUT_MS);
  let parsed: { candidates?: { content?: { parts?: { text?: string }[] } }[] };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new GeminiRequestError(200, 'malformed_response');
  }
  const out = (parsed.candidates?.[0]?.content?.parts ?? [])
    .map(p => p.text ?? '')
    .join('')
    .trim();
  if (!out) throw new GeminiRequestError(200, 'empty_response');
  return out;
}

/** Live story text (lane priority: highest). */
export function generateStoryText(userPrompt: string): Promise<string> {
  return laneEnqueue('live', () =>
    generateContent('story', LEO_MODEL_ID, LEO_SYSTEM_INSTRUCTION, userPrompt),
  );
}

/**
 * Duo line generation (v16.2 Slice 9): Earl's pair-specific
 * lines for one woven member, under Miles' own system
 * instruction PLUS the duo charter (duoPersona) — the model
 * writes as the two-host desk, and duo.parseDuoLines holds
 * the output to the mechanical contract (roles, moves, char
 * cap, concession ration) before anything can sound.
 */
export function generateDuoLinesText(userPrompt: string): Promise<string> {
  return laneEnqueue('live', () =>
    generateContent(
      'story',
      LEO_MODEL_ID,
      `${LEO_SYSTEM_INSTRUCTION}\n\n${DUO_GENERATION_INSTRUCTION}`,
      userPrompt,
    ),
  );
}

/** Prefetch story text (lane priority: lowest; never holds the lane ahead of a live serve). */
export function generatePrefetchText(userPrompt: string): Promise<string> {
  return laneEnqueue('prefetch', () =>
    generateContent('story', LEO_MODEL_ID, LEO_SYSTEM_INSTRUCTION, userPrompt),
  );
}

/**
 * Q&A answer text: reduced model, thinking off; on any failure the
 * lane degrades to the flagship story model so it never dies
 * (persona data contract). Quota on the reduced model does not fall
 * back into a retry against the tripped pair — the fallback is a
 * different (lane, model) pair and is checked against its own breaker.
 */
export async function generateAnswerText(userPrompt: string): Promise<string> {
  // P1 salvage: the answer's latency and the model that actually
  // produced it file as question_timing (A's Q&A instrumentation).
  const startedAt = Date.now();
  const emitTiming = (model: string) =>
    tele('question_timing', {
      fetchTextS: Math.round(((Date.now() - startedAt) / 1000) * 1000) / 1000,
      model,
      source: 'gemini',
    });
  try {
    const text = await laneEnqueue('qa', () =>
      generateContent('qa', LEO_QA_MODEL_ID, LEO_SYSTEM_INSTRUCTION, userPrompt, 1024, true),
    );
    emitTiming(LEO_QA_MODEL_ID);
    return text;
  } catch {
    const text = await laneEnqueue('qa', () =>
      generateContent('qa', LEO_MODEL_ID, LEO_SYSTEM_INSTRUCTION, userPrompt, 1024, true),
    );
    emitTiming(LEO_MODEL_ID);
    return text;
  }
}

/** generateContent's telemetry discipline over caller-built parts (vision). */
async function generateContentParts(
  lane: Lane,
  model: string,
  systemInstruction: string,
  parts: Record<string, unknown>[],
  maxOutputTokens?: number,
  thinkingOff = false,
): Promise<string> {
  if (quotaTripped(lane, model)) throw new QuotaError(lane, model);
  const attempts = (attemptStreak.get(lane) ?? 0) + 1;
  const kind = lane === 'qa' ? 'answer' : 'story';
  try {
    const out = await generateContentPartsAttempt(lane, model, systemInstruction, parts, maxOutputTokens, thinkingOff);
    attemptStreak.set(lane, 0);
    tele('generation_attempt', { model, kind, attempts, reason: 'ok' });
    return out;
  } catch (err) {
    attemptStreak.set(lane, attempts);
    const reason =
      err instanceof QuotaError
        ? 'quota'
        : (err as { name?: string } | null)?.name === 'AbortError'
          ? 'timeout'
          : 'error';
    // Dec 13, 2026: reason alone ('error' 6/6) could not say
    // WHY the lane was dead. error_class/http_status ride
    // beside it — class only, never message or key material.
    const { errorClass, httpStatus } = thrownClass(err);
    tele('generation_attempt', {
      model,
      kind,
      attempts,
      reason,
      error_class: errorClass,
      http_status: httpStatus,
    });
    throw err;
  }
}

/**
 * Vision text (Dec 2, 2026 — the lookup seat's photo path):
 * one multimodal call on the Q&A lane — the image rides as an
 * inlineData part beside the instruction text. Same degrade
 * discipline as generateAnswerText: the reduced QA model
 * first, the flagship story model behind it, each checked
 * against its own (lane, model) breaker. The image is the
 * caller's transient copy; nothing here retains it.
 */
export async function generateVisionText(
  userText: string,
  imageData: string,
  imageMimeType: string,
): Promise<string> {
  const parts: Record<string, unknown>[] = [
    { text: userText },
    { inlineData: { mimeType: imageMimeType, data: imageData } },
  ];
  try {
    return await laneEnqueue('qa', () =>
      generateContentParts('qa', LEO_QA_MODEL_ID, LEO_SYSTEM_INSTRUCTION, parts, 1024, true),
    );
  } catch {
    return laneEnqueue('qa', () =>
      generateContentParts('qa', LEO_MODEL_ID, LEO_SYSTEM_INSTRUCTION, parts, 1024, true),
    );
  }
}

// ------------------------------------------------------------ synthesis (TTS lane)

export const TTS_MODEL_ID = 'gemini-3.8-flash-tts';
export const TTS_VOICE = 'Puck';

function pcmToWav(pcm: Int16Array, sampleRate: number): Blob {
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, pcm[i], true);
  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Synthesize speech for a story/answer text. The pronunciation
 * lexicon is applied to the synthesis payload only; the canonical
 * text is never altered (§8A contract F). Returns WAV bytes.
 * Throws QuotaError when the TTS lane is tripped or trips.
 */
export async function synthesizeSpeech(canonicalText: string): Promise<Blob> {
  return synthesizeSpeechWithVoice(canonicalText, TTS_VOICE);
}

/**
 * The voice-parameterized synthesis seam (v16.2 Slice 9):
 * identical lane, quota and payload discipline to
 * synthesizeSpeech, with the prebuilt voice chosen per call.
 * Miles is Puck everywhere by default; only Earl's duo
 * segments pass another voice (see synthesizeEarlSpeech).
 */
export async function synthesizeSpeechWithVoice(canonicalText: string, voiceName: string): Promise<Blob> {
  const lane: Lane = 'tts';
  const model = TTS_MODEL_ID;
  if (quotaTripped(lane, model)) throw new QuotaError(lane, model);
  const payload = applyPronunciation(canonicalText);
  // Synthesis attempts file their own record (Dec 13, 2026):
  // the rescue hello died attempts-exhausted with no lane
  // telemetry at all, so the record could not say synthesis
  // itself was failing, let alone why.
  const attempts = (attemptStreak.get(lane) ?? 0) + 1;
  let text: string;
  try {
    text = await postGenerateContent(
      lane,
      model,
      {
        contents: [{ role: 'user', parts: [{ text: payload }] }],
        generationConfig: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName } },
          },
        },
      },
      TTS_TIMEOUT_MS,
    );
  } catch (err) {
    attemptStreak.set(lane, attempts);
    const { errorClass, httpStatus } = thrownClass(err);
    tele('synthesis_attempt', {
      model,
      kind: 'tts',
      attempts,
      reason: err instanceof QuotaError ? 'quota' : errorClass === 'timeout' ? 'timeout' : 'error',
      error_class: errorClass,
      http_status: httpStatus,
    });
    throw err;
  }
  attemptStreak.set(lane, 0);
  tele('synthesis_attempt', { model, kind: 'tts', attempts, reason: 'ok' });
  let parsed: {
    candidates?: {
      content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] };
    }[];
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new GeminiRequestError(200, 'malformed_response');
  }
  const part = (parsed.candidates?.[0]?.content?.parts ?? []).find(p => p.inlineData?.data);
  if (!part?.inlineData?.data) throw new GeminiRequestError(200, 'empty_response');
  const mime = part.inlineData.mimeType ?? 'audio/L16;rate=24000';
  const rateMatch = /rate=(\d+)/.exec(mime);
  const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
  const binary = atob(part.inlineData.data);
  const pcm = new Int16Array(binary.length / 2);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
  }
  if (mime.includes('wav')) {
    return new Blob([Uint8Array.from(binary, c => c.charCodeAt(0))], { type: 'audio/wav' });
  }
  return pcmToWav(pcm, sampleRate);
}

/**
 * A WAV blob's duration in seconds, read off its own chunks
 * (data bytes ÷ byte rate) — no decode, no AudioContext. The
 * synthesis path above always returns WAV (pcmToWav or a wav
 * passthrough), so this measures every render the lane makes.
 * Null when the blob is not a readable WAV.
 */
export async function wavDurationSec(blob: Blob): Promise<number | null> {
  try {
    const buf = await blob.arrayBuffer();
    if (buf.byteLength < 44) return null;
    const view = new DataView(buf);
    const tag = (off: number): string =>
      String.fromCharCode(view.getUint8(off), view.getUint8(off + 1), view.getUint8(off + 2), view.getUint8(off + 3));
    if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') return null;
    let byteRate = 0;
    let dataBytes = 0;
    let off = 12;
    while (off + 8 <= buf.byteLength) {
      const id = tag(off);
      const size = view.getUint32(off + 4, true);
      // ByteRate is fmt-data offset +8 (chunk start +16). The
      // field at +4 (chunk start +12) is SampleRate — reading
      // it as the byte rate doubles every measured duration
      // on the lane's mono 16-bit WAVs (byteRate = 2× rate),
      // which made Earl's verification gate reject every
      // render in the field (Nov 19, 2026: 10/10 lines).
      if (id === 'fmt ') byteRate = view.getUint32(off + 16, true);
      if (id === 'data') {
        dataBytes = Math.min(size, buf.byteLength - (off + 8));
        break;
      }
      off += 8 + size + (size % 2);
    }
    if (byteRate <= 0 || dataBytes <= 0) return null;
    return dataBytes / byteRate;
  } catch {
    return null;
  }
}

/**
 * Synthesize ONE Earl line (v16.2 Slice 9): Algenib under the
 * structured AUDIO PROFILE / DIRECTOR'S NOTES / TRANSCRIPT
 * format (duoPersona.earlRenderPayload — an inline preamble
 * would be SPOKEN; the notes format is the verified working
 * mechanism), then the VERIFICATION GATE: the render's
 * measured duration must be plausible for the scripted line
 * at Earl's brisk pace (duo.earlRenderPlausible). A notes
 * leak or a truncated render fails the gate and this THROWS —
 * the runner's skip-fallback drops the segment, and a missing
 * beat is invisible. The pronunciation lexicon is applied to
 * the transcript line only, never to the notes.
 */
export async function synthesizeEarlSpeech(line: string): Promise<Blob> {
  const payload = earlRenderPayload(applyPronunciation(line));
  const blob = await synthesizeSpeechWithVoice(payload, EARL_TTS_VOICE);
  const measured = await wavDurationSec(blob);
  if (measured === null || !earlRenderPlausible(line, measured)) {
    throw new Error(`earl render failed verification (measured ${measured ?? 'unreadable'}s)`);
  }
  return blob;
}

/** True while the TTS (lane, model) breaker stands (E6: presynth stands down). */
export function ttsQuotaTripped(): boolean {
  return quotaTripped('tts', TTS_MODEL_ID);
}

/** True while the story-text (lane, model) breaker stands. */
export function storyQuotaTripped(): boolean {
  return quotaTripped('story', LEO_MODEL_ID);
}
