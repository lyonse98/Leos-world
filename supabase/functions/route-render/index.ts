// Deploy marker: 2026-12-13 (latestForDevice recovery door + expired-get 410; JWT verification off) — redeploy via Leo's Bolt project
/* route-render — Miles route mode background render (Dec 10, 2026).
 *
 * Erik's ask: route mode renders in the background and never
 * stops, notifies when the audio is rendered, so he can
 * pre-load, get in the car, and start the tour. Design:
 * miles-route-background-render-design-2026-12-10.md. The
 * Sanctum pattern, adapted to per-drive on-demand episodes:
 * the server does the work into durable rows/files; the phone
 * is only ever notified and only ever reads finished things.
 *
 * Actions (POST JSON, verify_jwt = false; anon key from the app):
 *   create    { deviceKey, destinationName, plan, manifest, meta,
 *               pieces[], colorPending } -> { episode }
 *   addColor  { episodeId, colorItems[], pieces[] } -> { episode }
 *   get       { episodeId } -> { episode }  (404 unknown,
 *               410 expired — both definitive; the client
 *               retires its pointer only on these)
 *   latestForDevice { deviceKey } -> { episode | null }
 *               (Dec 13, 2026 recovery door: newest ready/
 *               rendering, unexpired, undriven episode for
 *               the device, ready preferred over rendering)
 *   driven    { episodeId } -> { ok }
 *   subscribe { deviceKey, endpoint, p256dh, auth } -> { ok }
 *   vapid     {} -> { vapidPublicKey }   (generates the pair on
 *               first call; the private half is stored in
 *               route_render_secrets and never leaves the server)
 *   sweep     {} -> { ok, ... }  (pg_cron, every minute: resume
 *               stuck renders, finalize past-deadline color,
 *               expire episodes past their 7-day lifetime)
 *
 * Rendering is idempotent per piece (piece already in the
 * bucket = skip), attempt-capped, and the episode row is the
 * job record — "never stopping" is durable state + the
 * sweeper, not one heroic long-running call. On ready, Web
 * Push goes to the device's subscriptions: "Your route is
 * ready", deep-linking to /?episode=<id>.
 *
 * Secrets: GEMINI_API_KEY (Erik sets it in the dashboard).
 * SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are auto-provided.
 * Tables: route_render_episodes, route_push_subscriptions,
 * route_render_secrets (SQL paste, service-role only).
 */

import {
  ApplicationServer,
  importVapidKeys,
  PushMessageError,
} from "jsr:@negrel/webpush@0.5.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

const TTS_MODEL = "gemini-3.8-flash-tts";
const BUCKET = "tts-audio";
const MAX_PIECES = 64;
const MAX_PIECE_CHARS = 4000;
const MAX_TOTAL_CHARS = 30000;
const MAX_EPISODES_PER_DEVICE_PER_DAY = 12;
const PIECE_ATTEMPT_CAP = 3;
const COLOR_DEADLINE_MS = 90_000;
const STUCK_RENDER_MS = 120_000;
const EPISODE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
const PUSH_TTL_SECONDS = 12 * 60 * 60;
const VAPID_SUBJECT = "https://miles-dbky.bolt.host";

interface TissuePiece {
  id: string;
  kind: string;
  text: string;
  synthText: string;
  voice: string;
  finish: boolean;
  earl: boolean;
}

interface PieceState {
  id: string;
  state: "pending" | "rendering" | "ready" | "failed";
  path?: string;
  attempts: number;
  error?: string;
  // The render spec rides with the state so the sweeper can
  // resume a piece without the client re-posting anything.
  spec: TissuePiece;
}

interface EpisodeRow {
  id: string;
  device_key: string;
  destination_name: string;
  state: "rendering" | "ready" | "failed";
  plan: Record<string, unknown>;
  manifest: Record<string, unknown> | null;
  meta: Record<string, unknown> | null;
  pieces: PieceState[];
  color_pending: boolean;
  color_deadline: string | null;
  push_sent: boolean;
  driven_at: string | null;
  created_at: string;
  updated_at: string;
  expires_at: string;
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function supabaseUrl(): string {
  return (Deno.env.get("SUPABASE_URL") ?? "").replace(/\/$/, "");
}

function serviceHeaders(): Record<string, string> {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  return {
    "Content-Type": "application/json",
    apikey: key,
    Authorization: `Bearer ${key}`,
  };
}

function rest(path: string, init: RequestInit): Promise<Response> {
  return fetch(`${supabaseUrl()}/rest/v1/${path}`, {
    ...init,
    headers: { ...serviceHeaders(), ...(init.headers ?? {}) },
  });
}

const EPISODE_SELECT =
  "id,device_key,destination_name,state,plan,manifest,meta,pieces,color_pending,color_deadline,push_sent,driven_at,created_at,updated_at,expires_at";

async function getEpisode(id: string): Promise<EpisodeRow | null> {
  const res = await rest(
    `route_render_episodes?id=eq.${encodeURIComponent(id)}&select=${EPISODE_SELECT}`,
    { method: "GET" },
  );
  if (!res.ok) throw new Error(`episode read failed (${res.status})`);
  const rows = (await res.json()) as EpisodeRow[];
  return rows[0] ?? null;
}

async function patchEpisode(id: string, patch: Record<string, unknown>): Promise<void> {
  const res = await rest(`route_render_episodes?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { Prefer: "return=minimal" },
    body: JSON.stringify({ ...patch, updated_at: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(`episode update failed (${res.status})`);
}

function publicEpisode(row: EpisodeRow): Record<string, unknown> {
  return {
    id: row.id,
    state: row.state,
    destinationName: row.destination_name,
    plan: row.plan,
    manifest: row.manifest,
    meta: row.meta,
    pieces: row.pieces.map((p) => ({
      id: p.id,
      state: p.state,
      path: p.path,
      attempts: p.attempts,
      error: p.error,
    })),
    colorPending: row.color_pending,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    drivenAt: row.driven_at,
  };
}

// ------------------------------------------------------------ VAPID

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function readSecret(name: string): Promise<string | null> {
  const res = await rest(
    `route_render_secrets?name=eq.${encodeURIComponent(name)}&select=value`,
    { method: "GET" },
  );
  if (!res.ok) return null;
  const rows = (await res.json()) as { value: string }[];
  return rows[0]?.value ?? null;
}

async function writeSecret(name: string, value: string): Promise<void> {
  await rest("route_render_secrets", {
    method: "POST",
    headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ name, value }),
  });
}

/**
 * The VAPID pair, generated server-side on first need and
 * stored in route_render_secrets (service-role only). The
 * private half never leaves the server — no console paste,
 * no chat, no file. Raw form: public = base64url uncompressed
 * P-256 point (what browsers take), private = base64url scalar.
 */
async function vapidPair(): Promise<{ publicKey: string; privateKey: string }> {
  const [pub, priv] = await Promise.all([
    readSecret("vapid_public_key"),
    readSecret("vapid_private_key"),
  ]);
  if (pub && priv) return { publicKey: pub, privateKey: priv };
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const rawPublic = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicKey = bytesToBase64Url(rawPublic);
  const privateKey = jwk.d as string;
  await writeSecret("vapid_public_key", publicKey);
  await writeSecret("vapid_private_key", privateKey);
  return { publicKey, privateKey };
}

let serverPromise: Promise<ApplicationServer> | null = null;

function applicationServer(): Promise<ApplicationServer> {
  if (!serverPromise) {
    serverPromise = (async () => {
      const { publicKey, privateKey } = await vapidPair();
      const publicRaw = base64UrlToBytes(publicKey);
      const x = bytesToBase64Url(publicRaw.slice(1, 33));
      const y = bytesToBase64Url(publicRaw.slice(33, 65));
      const vapidKeys = await importVapidKeys(
        {
          publicKey: { kty: "EC", crv: "P-256", x, y },
          privateKey: { kty: "EC", crv: "P-256", x, y, d: privateKey },
        },
        {},
      );
      return ApplicationServer.new({ contactInformation: VAPID_SUBJECT, vapidKeys });
    })();
  }
  return serverPromise;
}

async function sendReadyPush(row: EpisodeRow): Promise<void> {
  const res = await rest(
    `route_push_subscriptions?device_key=eq.${encodeURIComponent(row.device_key)}&active=eq.true&select=endpoint,p256dh,auth`,
    { method: "GET" },
  );
  if (!res.ok) return;
  const subs = (await res.json()) as { endpoint: string; p256dh: string; auth: string }[];
  if (subs.length === 0) return;
  const server = await applicationServer();
  const payload = JSON.stringify({
    title: "Your route is ready",
    body: `Miles recorded your route to ${row.destination_name}. Tap to pre-load it.`,
    url: `/?episode=${row.id}`,
    episodeId: row.id,
  });
  for (const sub of subs) {
    try {
      const subscriber = server.subscribe({
        endpoint: sub.endpoint,
        keys: { auth: sub.auth, p256dh: sub.p256dh },
      });
      await subscriber.pushTextMessage(payload, { ttl: PUSH_TTL_SECONDS });
    } catch (err) {
      const status = err instanceof PushMessageError ? err.response.status : 0;
      if (status === 404 || status === 410) {
        await rest(
          `route_push_subscriptions?endpoint=eq.${encodeURIComponent(sub.endpoint)}`,
          {
            method: "PATCH",
            headers: { Prefer: "return=minimal" },
            body: JSON.stringify({ active: false, updated_at: new Date().toISOString() }),
          },
        ).catch(() => undefined);
      } else {
        console.error(`push send failed with status ${status}`);
      }
    }
  }
}

// ------------------------------------------------------------ TTS render

function pcmToWav(pcm: Int16Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + pcm.length * 2);
  const view = new DataView(bytes.buffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) view.setInt16(44 + i * 2, pcm[i], true);
  return bytes;
}

/**
 * The shelf loudness finish, mirrored from the client's
 * audioFinish.ts: RMS toward -21 dBFS, gain clamped to ±6 dB,
 * peak ceiling 0.99. Applied to the wrap-up (its standing
 * treatment); other tissue renders plain, as on device.
 */
function applyFinish(wav: Uint8Array): Uint8Array {
  try {
    const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
    if (wav.length < 44) return wav;
    let dataOff = -1;
    let dataLen = 0;
    for (let off = 12; off + 8 <= wav.length;) {
      const id = String.fromCharCode(wav[off], wav[off + 1], wav[off + 2], wav[off + 3]);
      const len = view.getUint32(off + 4, true);
      if (id === "data") {
        dataOff = off + 8;
        dataLen = Math.min(len, wav.length - dataOff);
        break;
      }
      off += 8 + len + (len % 2);
    }
    if (dataOff < 0 || dataLen < 2) return wav;
    const frames = Math.floor(dataLen / 2);
    let sum = 0;
    let peak = 0;
    for (let i = 0; i < frames; i++) {
      const v = view.getInt16(dataOff + i * 2, true) / 32768;
      sum += v * v;
      peak = Math.max(peak, Math.abs(v));
    }
    if (sum === 0 || peak === 0) return wav;
    const rmsDb = 20 * Math.log10(Math.sqrt(sum / frames));
    let gainDb = -21 - rmsDb;
    gainDb = Math.max(-6, Math.min(6, gainDb));
    const peakCapDb = Math.floor(20 * Math.log10(0.99 / peak) * 100) / 100;
    if (gainDb > peakCapDb) gainDb = peakCapDb;
    gainDb = Math.round(gainDb * 100) / 100;
    if (Math.abs(gainDb) < 0.25) return wav;
    const factor = Math.pow(10, gainDb / 20);
    const out = new Uint8Array(wav);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < frames; i++) {
      const v = (view.getInt16(dataOff + i * 2, true) / 32768) * factor;
      const clamped = v > 1 ? 1 : v < -1 ? -1 : v;
      outView.setInt16(dataOff + i * 2, Math.round(clamped * 32767), true);
    }
    return out;
  } catch {
    return wav;
  }
}

function wavDurationSec(wav: Uint8Array): number | null {
  if (wav.length < 44) return null;
  const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  let byteRate = 0;
  let dataBytes = 0;
  for (let off = 12; off + 8 <= wav.length;) {
    const id = String.fromCharCode(wav[off], wav[off + 1], wav[off + 2], wav[off + 3]);
    const size = view.getUint32(off + 4, true);
    if (id === "fmt ") byteRate = view.getUint32(off + 16, true);
    if (id === "data") {
      dataBytes = Math.min(size, wav.length - (off + 8));
      break;
    }
    off += 8 + size + (size % 2);
  }
  if (byteRate <= 0 || dataBytes <= 0) return null;
  return dataBytes / byteRate;
}

/** Earl's verification gate, same formula as duo.earlRenderPlausible. */
function earlRenderPlausible(text: string, measuredSec: number): boolean {
  const EARL_CHARS_PER_SEC = 13.5;
  if (!Number.isFinite(measuredSec) || measuredSec <= 0) return false;
  const expected = text.length / EARL_CHARS_PER_SEC;
  if (Math.abs(measuredSec - expected) <= 1.2) return true;
  const ratio = measuredSec / expected;
  return ratio >= 0.5 && ratio <= 1.8;
}

async function synthesize(piece: TissuePiece): Promise<Uint8Array> {
  const apiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
  if (!apiKey) throw new Error("GEMINI_API_KEY secret is not set");
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: piece.synthText }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: piece.voice } } },
        },
      }),
    },
  );
  const text = await res.text();
  if (!res.ok) throw new Error(`synthesis failed (${res.status})`);
  const parsed = JSON.parse(text) as {
    candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[];
  };
  const part = (parsed.candidates?.[0]?.content?.parts ?? []).find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) throw new Error("synthesis returned no audio");
  const mime = part.inlineData.mimeType ?? "audio/L16;rate=24000";
  const rateMatch = /rate=(\d+)/.exec(mime);
  const sampleRate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
  const binary = atob(part.inlineData.data);
  if (mime.includes("wav")) {
    return Uint8Array.from(binary, (c) => c.charCodeAt(0));
  }
  const pcm = new Int16Array(binary.length / 2);
  for (let i = 0; i < pcm.length; i++) {
    pcm[i] = binary.charCodeAt(i * 2) | (binary.charCodeAt(i * 2 + 1) << 8);
  }
  return pcmToWav(pcm, sampleRate);
}

function piecePath(episodeId: string, pieceId: string): string {
  const safe = pieceId.replace(/[^A-Za-z0-9._-]+/g, "_");
  return `episodes/${episodeId}/${safe}.wav`;
}

async function uploadPiece(path: string, wav: Uint8Array): Promise<void> {
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const res = await fetch(`${supabaseUrl()}/storage/v1/object/${BUCKET}/${path}`, {
    method: "POST",
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      "Content-Type": "audio/wav",
      "x-upsert": "true",
    },
    body: wav as BodyInit,
  });
  if (!res.ok) throw new Error(`storage upload failed (${res.status})`);
}

async function pieceExists(path: string): Promise<boolean> {
  const res = await fetch(`${supabaseUrl()}/storage/v1/object/public/${BUCKET}/${path}`, {
    method: "HEAD",
  });
  return res.ok;
}

/**
 * Render every unfinished piece of an episode (3 concurrent,
 * plan order), persisting piece state as it goes. Idempotent:
 * a piece already in the bucket is marked ready without a
 * synthesis. Settles the episode ready/failed and pushes on
 * the ready transition. Safe to call from create, addColor,
 * and the sweeper alike.
 */
async function renderEpisode(episodeId: string): Promise<EpisodeRow | null> {
  let row = await getEpisode(episodeId);
  if (!row) return null;
  const pieces = row.pieces;
  let cursor = 0;
  const worker = async () => {
    for (;;) {
      const piece = pieces[cursor++];
      if (!piece) return;
      if (piece.state === "ready" || piece.state === "failed") continue;
      const path = piecePath(episodeId, piece.id);
      try {
        if (await pieceExists(path)) {
          piece.state = "ready";
          piece.path = path;
          continue;
        }
        piece.attempts += 1;
        piece.state = "rendering";
        let wav = await synthesize(piece.spec);
        if (piece.spec.earl) {
          const measured = wavDurationSec(wav);
          if (measured === null || !earlRenderPlausible(piece.spec.text, measured)) {
            // One retry, the standing duo discipline.
            wav = await synthesize(piece.spec);
            const again = wavDurationSec(wav);
            if (again === null || !earlRenderPlausible(piece.spec.text, again)) {
              throw new Error("earl render failed verification");
            }
          }
        }
        if (piece.spec.finish) wav = applyFinish(wav);
        await uploadPiece(path, wav);
        piece.state = "ready";
        piece.path = path;
        delete piece.error;
      } catch (err) {
        piece.error = (err instanceof Error ? err.message : String(err)).slice(0, 200);
        piece.state = piece.attempts >= PIECE_ATTEMPT_CAP ? "failed" : "pending";
      }
      await patchEpisode(episodeId, { pieces }).catch(() => undefined);
    }
  };
  await Promise.all([worker(), worker(), worker()]);

  row = (await getEpisode(episodeId)) ?? row;
  // Merge: this run's verdicts win for pieces it touched;
  // color pieces appended mid-render keep their stored state.
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const merged = row.pieces.map((p) => byId.get(p.id) ?? p);
  for (const p of pieces) if (!merged.some((m) => m.id === p.id)) merged.push(p);

  const colorSettled =
    !row.color_pending ||
    (row.color_deadline !== null && Date.now() > Date.parse(row.color_deadline));
  const unfinished = merged.some((p) => p.state === "pending" || p.state === "rendering");
  const opening = merged.find((p) => p.spec.kind === "preview") ?? merged[0];
  const openingFailed = opening !== undefined && opening.state === "failed" &&
    merged.every((p) => p.state === "failed");

  let state = row.state;
  if (!unfinished && colorSettled) {
    state = openingFailed ? "failed" : "ready";
  }
  const patch: Record<string, unknown> = { pieces: merged, state };
  if (colorSettled && row.color_pending) patch.color_pending = false;
  const willPush = state === "ready" && !row.push_sent;
  if (willPush) patch.push_sent = true;
  await patchEpisode(episodeId, patch);
  const settled = (await getEpisode(episodeId)) ?? row;
  if (willPush) {
    await sendReadyPush(settled).catch((err) =>
      console.error("ready push failed:", err instanceof Error ? err.message : String(err))
    );
  }
  return settled;
}

function validatePieces(raw: unknown): TissuePiece[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_PIECES) return null;
  let total = 0;
  const pieces: TissuePiece[] = [];
  for (const entry of raw) {
    const p = entry as Partial<TissuePiece>;
    if (
      typeof p.id !== "string" || typeof p.text !== "string" ||
      typeof p.synthText !== "string" || typeof p.voice !== "string"
    ) return null;
    if (p.synthText.length > MAX_PIECE_CHARS) return null;
    total += p.synthText.length;
    if (total > MAX_TOTAL_CHARS) return null;
    pieces.push({
      id: p.id.slice(0, 200),
      kind: typeof p.kind === "string" ? p.kind.slice(0, 40) : "bridge",
      text: p.text,
      synthText: p.synthText,
      voice: p.voice.slice(0, 40),
      finish: p.finish === true,
      earl: p.earl === true,
    });
  }
  return pieces;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const action = typeof body.action === "string" ? body.action : "";

  try {
    if (action === "vapid") {
      const { publicKey } = await vapidPair();
      return jsonResponse({ vapidPublicKey: publicKey });
    }

    if (action === "subscribe") {
      const { deviceKey, endpoint, p256dh, auth } = body as Record<string, string>;
      if (!deviceKey || !endpoint || !p256dh || !auth) {
        return jsonResponse({ error: "Missing subscription fields." }, 400);
      }
      const res = await rest("route_push_subscriptions", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({
          endpoint,
          device_key: deviceKey.slice(0, 200),
          p256dh,
          auth,
          active: true,
          updated_at: new Date().toISOString(),
        }),
      });
      if (!res.ok) throw new Error(`subscribe failed (${res.status})`);
      return jsonResponse({ ok: true });
    }

    if (action === "create") {
      const deviceKey = typeof body.deviceKey === "string" ? body.deviceKey.slice(0, 200) : "";
      const plan = body.plan as Record<string, unknown> | undefined;
      const pieces = validatePieces(body.pieces);
      if (!deviceKey || !plan || !pieces) {
        return jsonResponse({ error: "Missing deviceKey, plan, or valid pieces." }, 400);
      }
      // Spend guard: a device builds a handful of routes a day.
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const countRes = await rest(
        `route_render_episodes?device_key=eq.${encodeURIComponent(deviceKey)}&created_at=gte.${encodeURIComponent(since)}&select=id`,
        { method: "GET", headers: { Prefer: "count=exact" } },
      );
      const existing = countRes.ok ? ((await countRes.json()) as unknown[]).length : 0;
      if (existing >= MAX_EPISODES_PER_DEVICE_PER_DAY) {
        return jsonResponse({ error: "Daily episode cap reached." }, 429);
      }
      const now = new Date();
      const insert = {
        device_key: deviceKey,
        destination_name: String(body.destinationName ?? "your destination").slice(0, 200),
        state: "rendering",
        plan,
        manifest: (body.manifest as Record<string, unknown> | null) ?? null,
        meta: (body.meta as Record<string, unknown> | null) ?? null,
        pieces: pieces.map((spec) => ({ id: spec.id, state: "pending", attempts: 0, spec })),
        color_pending: body.colorPending === true,
        color_deadline: body.colorPending === true
          ? new Date(now.getTime() + COLOR_DEADLINE_MS).toISOString()
          : null,
        expires_at: new Date(now.getTime() + EPISODE_LIFETIME_MS).toISOString(),
      };
      const res = await rest("route_render_episodes", {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify(insert),
      });
      if (!res.ok) throw new Error(`episode create failed (${res.status})`);
      const rows = (await res.json()) as EpisodeRow[];
      const row = rows[0];
      // Render in the background of this invocation where the
      // runtime allows; the sweeper is the guarantee either way.
      const render = renderEpisode(row.id).catch((err) =>
        console.error("render failed:", err instanceof Error ? err.message : String(err))
      );
      const edgeRuntime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
        .EdgeRuntime;
      if (edgeRuntime?.waitUntil) edgeRuntime.waitUntil(render);
      else await render;
      const settled = (await getEpisode(row.id)) ?? row;
      return jsonResponse({ episode: publicEpisode(settled) });
    }

    if (action === "addColor") {
      const episodeId = String(body.episodeId ?? "");
      const row = await getEpisode(episodeId);
      if (!row) return jsonResponse({ error: "Episode not found." }, 404);
      const colorItems = Array.isArray(body.colorItems) ? body.colorItems : [];
      const pieces = validatePieces(body.pieces ?? []);
      if (!pieces) return jsonResponse({ error: "Invalid color pieces." }, 400);
      // Append color items to the stored plan (same placement
      // the client merged: reaction replace, aside after its
      // story, closeout at the tail).
      const plan = row.plan as { items?: Record<string, unknown>[] };
      const items = [...(plan.items ?? [])];
      for (const raw of colorItems) {
        const item = raw as Record<string, unknown>;
        const existing = items.findIndex((it) => it.id === item.id);
        if (existing >= 0) {
          if (items[existing].kind === "reaction" && items[existing].voice !== "color-puck") {
            items[existing] = item;
          }
          continue;
        }
        if (item.id === "color:closeout") items.push(item);
        else if (typeof item.colorForId === "string") {
          const at = items.findIndex((it) => it.id === item.colorForId);
          if (at >= 0) items.splice(at + 1, 0, item);
        }
      }
      plan.items = items;
      const known = new Set(row.pieces.map((p) => p.id));
      const mergedPieces = [
        ...row.pieces,
        ...pieces
          .filter((spec) => !known.has(spec.id))
          .map((spec) => ({ id: spec.id, state: "pending" as const, attempts: 0, spec })),
      ];
      await patchEpisode(episodeId, {
        plan,
        pieces: mergedPieces,
        color_pending: false,
        state: row.state === "failed" ? "failed" : "rendering",
      });
      const settled = await renderEpisode(episodeId);
      return jsonResponse({ episode: publicEpisode(settled ?? row) });
    }

    if (action === "get") {
      const row = await getEpisode(String(body.episodeId ?? ""));
      if (!row) return jsonResponse({ error: "Episode not found." }, 404);
      // Definitive expiry (Dec 13, 2026): the sweeper deletes
      // expired rows hourly, but until it does, an expired
      // episode must not read as ready — 410 tells the client
      // the pointer may retire, unlike a transient failure.
      if (Date.parse(row.expires_at) <= Date.now()) {
        return jsonResponse({ error: "Episode expired." }, 410);
      }
      return jsonResponse({ episode: publicEpisode(row) });
    }

    if (action === "latestForDevice") {
      // Recovery door (Dec 13, 2026): the client lost (or
      // never had, across the iOS container split) the episode
      // pointer, but the row is indexed by device_key. Return
      // the newest live episode for the device — a ready one
      // in preference to a still-rendering newer one, since
      // ready is what the driver can use now. Driven and
      // expired episodes never resurface.
      const deviceKey = typeof body.deviceKey === "string" ? body.deviceKey.slice(0, 200) : "";
      if (!deviceKey) return jsonResponse({ error: "Missing deviceKey." }, 400);
      const nowIso = new Date().toISOString();
      const res = await rest(
        `route_render_episodes?device_key=eq.${encodeURIComponent(deviceKey)}` +
          `&state=in.(ready,rendering)&driven_at=is.null` +
          `&expires_at=gt.${encodeURIComponent(nowIso)}` +
          `&select=${EPISODE_SELECT}&order=created_at.desc&limit=5`,
        { method: "GET" },
      );
      if (!res.ok) throw new Error(`latestForDevice read failed (${res.status})`);
      const rows = (await res.json()) as EpisodeRow[];
      const row = rows.find((r) => r.state === "ready") ?? rows[0] ?? null;
      return jsonResponse({ episode: row ? publicEpisode(row) : null });
    }

    if (action === "driven") {
      const episodeId = String(body.episodeId ?? "");
      await patchEpisode(episodeId, { driven_at: new Date().toISOString() });
      return jsonResponse({ ok: true });
    }

    if (action === "sweep") {
      const nowIso = new Date().toISOString();
      // Expire past-lifetime episodes (rows + their audio).
      const expiredRes = await rest(
        `route_render_episodes?expires_at=lt.${encodeURIComponent(nowIso)}&select=id,pieces`,
        { method: "GET" },
      );
      let expired = 0;
      if (expiredRes.ok) {
        const expiredRows = (await expiredRes.json()) as EpisodeRow[];
        for (const row of expiredRows) {
          const paths = row.pieces.filter((p) => p.path).map((p) => p.path as string);
          if (paths.length > 0) {
            const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
            await fetch(`${supabaseUrl()}/storage/v1/object/${BUCKET}`, {
              method: "DELETE",
              headers: {
                apikey: key,
                Authorization: `Bearer ${key}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({ prefixes: paths }),
            }).catch(() => undefined);
          }
          await rest(`route_render_episodes?id=eq.${encodeURIComponent(row.id)}`, {
            method: "DELETE",
          }).catch(() => undefined);
          expired += 1;
        }
      }
      // Resume stuck renders + finalize past-deadline color.
      const stuckBefore = new Date(Date.now() - STUCK_RENDER_MS).toISOString();
      const stuckRes = await rest(
        `route_render_episodes?state=eq.rendering&updated_at=lt.${encodeURIComponent(stuckBefore)}&select=id`,
        { method: "GET" },
      );
      let resumed = 0;
      if (stuckRes.ok) {
        const stuck = (await stuckRes.json()) as { id: string }[];
        for (const { id } of stuck) {
          await renderEpisode(id).catch(() => undefined);
          resumed += 1;
        }
      }
      // Color-deadline episodes whose pieces all landed: settle
      // them even if updated recently.
      const colorRes = await rest(
        `route_render_episodes?state=eq.rendering&color_pending=eq.true&color_deadline=lt.${encodeURIComponent(nowIso)}&select=id`,
        { method: "GET" },
      );
      let colorFinalized = 0;
      if (colorRes.ok) {
        const rows = (await colorRes.json()) as { id: string }[];
        for (const { id } of rows) {
          await renderEpisode(id).catch(() => undefined);
          colorFinalized += 1;
        }
      }
      return jsonResponse({ ok: true, expired, resumed, colorFinalized });
    }

    return jsonResponse({ error: "Unknown action." }, 400);
  } catch (err) {
    console.error("route-render failed:", err instanceof Error ? err.message : String(err));
    return jsonResponse({ error: "route-render could not run." }, 500);
  }
});
