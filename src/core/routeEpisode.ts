// Route background render (Dec 10, 2026) — the client half.
//
// Erik's ask: route mode renders in the background and never
// stops, notifies when the audio is rendered, so he can
// pre-load, get in the car, and start the tour. The design
// (miles-route-background-render-design-2026-12-10.md) mirrors
// Sanctum: compose stays on the device; at plan-fix the fixed
// plan is posted to the `route-render` Edge Function, which
// renders ONLY the live tissue (preview, bridges, reactions,
// Earl lines, generated Color, wrap-up) into the tts-audio
// bucket under a durable route_render_episodes row; Web Push
// says "Your route is ready"; tapping loads the episode and
// pre-loads tissue + shelf files into Cache Storage; the
// runner then plays GPS-gated exactly as before — no
// concatenation, gating/tempo/drop logic untouched.
//
// Failure posture, everywhere: any failure in this module
// (function not deployed yet, tables missing, network down,
// push refused) degrades to today's on-device build. The
// background path is an addition, never a toll booth.

import type { PlanItem, RoutePlan } from './routeMode';
import { bucketUrl } from './backend';
import { applyPronunciation } from '../services/pronunciation';
import { EARL_TTS_VOICE, earlRenderPayload } from '../services/duoPersona';

const SUPABASE_URL = import.meta.env.VITE_MILES_SUPABASE_URL as string | undefined;
const SUPABASE_ANON = import.meta.env.VITE_MILES_SUPABASE_ANON_KEY as string | undefined;

export const EPISODE_CACHE = 'miles-route-episodes-v1';
const LS_EPISODE = 'leo_route_episode_id';
export const WRAPUP_PIECE_ID = '__wrapup';

/** One tissue piece the server renders. synthText is the FINAL synthesis payload. */
export interface TissuePiece {
  id: string;
  kind: string;
  /** Canonical text (Earl verification measures against this). */
  text: string;
  /** Payload actually sent to TTS (pronunciation / Earl notes applied). */
  synthText: string;
  voice: string;
  /** Apply the shelf loudness finish (wrap-up's standing treatment). */
  finish: boolean;
  earl: boolean;
}

export interface EpisodePieceState {
  id: string;
  state: 'pending' | 'rendering' | 'ready' | 'failed';
  path?: string;
  attempts?: number;
  error?: string;
}

export interface RouteEpisode {
  id: string;
  state: 'rendering' | 'ready' | 'failed';
  destinationName: string;
  plan: RoutePlan;
  manifest: Record<string, unknown> | null;
  meta: Record<string, unknown> | null;
  pieces: EpisodePieceState[];
  colorPending: boolean;
  createdAt: string;
  expiresAt: string;
  drivenAt: string | null;
}

function functionUrl(): string | null {
  if (!SUPABASE_URL || !SUPABASE_ANON) return null;
  return `${SUPABASE_URL.replace(/\/$/, '')}/functions/v1/route-render`;
}

async function callFunction<T>(body: Record<string, unknown>, timeoutMs = 15_000): Promise<T | null> {
  const url = functionUrl();
  if (!url) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON as string,
        Authorization: `Bearer ${SUPABASE_ANON as string}`,
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

/**
 * The tissue a plan needs rendered: every non-story item with
 * text (preview/bridge/reaction/signoff/handoff, duo lines,
 * color pieces), any story/filler whose shelf audio is missing
 * (the runner's synth fallback, rendered ahead instead), and
 * the wrap-up. Shelf stories are never pieces — they stream
 * (or pre-load) from their standing bucket paths.
 */
export function tissuePiecesFor(plan: RoutePlan): TissuePiece[] {
  const pieces: TissuePiece[] = [];
  for (const it of plan.items) {
    if (it.kind === 'silence') continue;
    if (it.kind === 'story' || it.kind === 'filler') {
      if (!it.unit || it.unit.audioPath || !it.unit.storyText) continue;
      if (it.duoPart?.part === 2) continue;
      pieces.push({
        id: it.id,
        kind: it.kind,
        text: it.unit.storyText,
        synthText: applyPronunciation(it.unit.storyText),
        voice: 'Puck',
        finish: false,
        earl: false,
      });
      continue;
    }
    if (!it.text) continue;
    if (it.duo) {
      pieces.push({
        id: it.id,
        kind: it.kind,
        text: it.text,
        synthText: earlRenderPayload(applyPronunciation(it.text)),
        voice: EARL_TTS_VOICE,
        finish: false,
        earl: true,
      });
    } else {
      pieces.push({
        id: it.id,
        kind: it.kind,
        text: it.text,
        synthText: applyPronunciation(it.text),
        voice: 'Puck',
        finish: false,
        earl: false,
      });
    }
  }
  if (plan.wrapUp?.text && !plan.wrapUp.audioUrl) {
    pieces.push({
      id: WRAPUP_PIECE_ID,
      kind: 'wrapup',
      text: plan.wrapUp.text,
      synthText: applyPronunciation(plan.wrapUp.text),
      voice: 'Puck',
      finish: true,
      earl: false,
    });
  }
  return pieces;
}

/**
 * Merge generated Color pieces into a fixed plan at plan level
 * (the server-render path authors color before departure, so
 * the pieces ride the plan JSON instead of adopting late into
 * a running runner): reaction conversions replace by id,
 * asides splice after their story, the closeout appends.
 * Mirrors adoptLateColorPieces' placement, minus the
 * feed-gate timing checks (nothing has fed yet).
 */
export function mergeColorPiecesIntoPlan(plan: RoutePlan, pieces: PlanItem[]): RoutePlan {
  if (pieces.length === 0) return plan;
  const items = [...plan.items];
  for (const piece of pieces) {
    const existing = items.findIndex(it => it.id === piece.id);
    if (existing >= 0) {
      if (items[existing].kind === 'reaction' && items[existing].voice !== 'color-puck') {
        items[existing] = piece;
      }
      continue;
    }
    if (piece.id === 'color:closeout') {
      items.push(piece);
    } else if (piece.colorForId) {
      const at = items.findIndex(it => it.id === piece.colorForId);
      if (at >= 0) items.splice(at + 1, 0, piece);
    }
  }
  return { ...plan, items, totalSec: items.reduce((s, it) => s + it.durationSec, 0) };
}

/** Create the durable episode and kick the server render. Null = fall back on-device. */
export async function createRouteEpisode(args: {
  deviceKey: string;
  plan: RoutePlan;
  manifest: Record<string, unknown> | null;
  meta: Record<string, unknown>;
  colorPending: boolean;
}): Promise<RouteEpisode | null> {
  const pieces = tissuePiecesFor(args.plan);
  const out = await callFunction<{ episode: RouteEpisode }>(
    {
      action: 'create',
      deviceKey: args.deviceKey,
      destinationName: args.plan.destinationName,
      plan: args.plan,
      manifest: args.manifest,
      meta: args.meta,
      pieces,
      colorPending: args.colorPending,
    },
    20_000,
  );
  if (!out?.episode?.id) return null;
  rememberEpisodeId(out.episode.id);
  return out.episode;
}

/**
 * Generated Color, second phase: the pieces the client
 * authored after the episode was posted. The function appends
 * them to the plan + piece list and renders them; readiness
 * waits for this (or the color deadline, swept server-side).
 * Always call settleColor even with zero pieces.
 */
export async function addEpisodeColorPieces(
  episodeId: string,
  plan: RoutePlan,
  pieces: PlanItem[],
): Promise<RouteEpisode | null> {
  const tissue = tissuePiecesFor({ ...plan, items: pieces, wrapUp: null });
  const out = await callFunction<{ episode: RouteEpisode }>({
    action: 'addColor',
    episodeId,
    colorItems: pieces,
    pieces: tissue,
  });
  return out?.episode ?? null;
}

export async function fetchRouteEpisode(episodeId: string): Promise<RouteEpisode | null> {
  const out = await callFunction<{ episode: RouteEpisode }>({ action: 'get', episodeId });
  return out?.episode ?? null;
}

export async function markEpisodeDriven(episodeId: string): Promise<void> {
  await callFunction({ action: 'driven', episodeId }, 8_000);
}

export function rememberEpisodeId(id: string): void {
  try {
    localStorage.setItem(LS_EPISODE, id);
  } catch {
    /* storage unavailable — the push deep link still carries the id */
  }
}

export function rememberedEpisodeId(): string | null {
  try {
    return localStorage.getItem(LS_EPISODE);
  } catch {
    return null;
  }
}

export function forgetEpisodeId(): void {
  try {
    localStorage.removeItem(LS_EPISODE);
  } catch {
    /* best effort */
  }
}

/**
 * Stamp an episode's piece verdicts onto its plan: ready
 * pieces carry their bucket URL, failed pieces carry the
 * drop mark, the wrap-up adopts its audio. Returns a new
 * plan; the stored plan JSON is never mutated.
 */
export function applyEpisodePieces(episode: RouteEpisode): RoutePlan {
  const byId = new Map(episode.pieces.map(p => [p.id, p]));
  const plan: RoutePlan = {
    ...episode.plan,
    items: episode.plan.items.map(it => {
      const piece = byId.get(it.id);
      if (!piece) return it;
      if (piece.state === 'ready' && piece.path) return { ...it, preRenderedUrl: bucketUrl(piece.path) };
      if (piece.state === 'failed') return { ...it, preRenderFailed: true };
      return it;
    }),
  };
  const wrap = byId.get(WRAPUP_PIECE_ID);
  if (plan.wrapUp && wrap?.state === 'ready' && wrap.path) {
    plan.wrapUp = { ...plan.wrapUp, audioUrl: bucketUrl(wrap.path) };
  }
  return plan;
}

/** Every audio URL the drive will touch: tissue pieces + shelf files + ambience beds. */
export function episodeAudioUrls(episode: RouteEpisode, bedUrls: string[] = []): string[] {
  const urls = new Set<string>(bedUrls);
  for (const p of episode.pieces) {
    if (p.state === 'ready' && p.path) urls.add(bucketUrl(p.path));
  }
  for (const it of episode.plan.items) {
    if ((it.kind === 'story' || it.kind === 'filler') && it.unit?.audioPath) {
      urls.add(bucketUrl(it.unit.audioPath));
    }
    if (it.lateTwin?.audioPath) urls.add(bucketUrl(it.lateTwin.audioPath));
  }
  return [...urls];
}

/**
 * Pre-load the whole episode into Cache Storage with honest
 * progress. Individual failures are counted, not fatal — a
 * missing file streams at play time exactly as today. The
 * service worker serves these URLs cache-first, so a complete
 * pre-load makes the drive offline-proof.
 */
export async function preloadEpisode(
  episode: RouteEpisode,
  bedUrls: string[],
  onProgress: (done: number, total: number) => void,
): Promise<{ done: number; total: number; failed: number }> {
  const urls = episodeAudioUrls(episode, bedUrls);
  let done = 0;
  let failed = 0;
  onProgress(0, urls.length);
  if (!('caches' in window)) return { done: 0, total: urls.length, failed: urls.length };
  const cache = await caches.open(EPISODE_CACHE);
  const queue = [...urls];
  const workers = Array.from({ length: 4 }, async () => {
    for (;;) {
      const url = queue.shift();
      if (!url) return;
      try {
        const hit = await cache.match(url);
        if (!hit) await cache.add(url);
      } catch {
        failed += 1;
      }
      done += 1;
      onProgress(done, urls.length);
    }
  });
  await Promise.all(workers);
  return { done, total: urls.length, failed };
}

// ------------------------------------------------------------ push

export type PushState =
  | 'unsupported' // no SW / PushManager (Safari tab, old iOS)
  | 'needs-install' // iOS Safari tab: push exists only in the Home Screen app
  | 'default' // can ask
  | 'granted'
  | 'denied';

export function pushState(): PushState {
  if (typeof window === 'undefined') return 'unsupported';
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as { standalone?: boolean }).standalone === true;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    const isIos = /iP(hone|ad|od)/.test(navigator.userAgent);
    return isIos && !standalone ? 'needs-install' : 'unsupported';
  }
  return Notification.permission as PushState;
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/');
  const pad = padded.length % 4 === 0 ? '' : '='.repeat(4 - (padded.length % 4));
  const binary = atob(padded + pad);
  return Uint8Array.from(binary, c => c.charCodeAt(0));
}

/**
 * Ask permission (must ride a user tap), subscribe, and file
 * the subscription server-side against this device. The VAPID
 * public key comes from the function (the private half never
 * leaves the server). Returns true when push will reach this
 * phone; false leaves the Route-ready-card fallback standing.
 */
export async function enableRoutePush(deviceKey: string): Promise<boolean> {
  try {
    if (pushState() === 'unsupported' || pushState() === 'needs-install') return false;
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return false;
    const registration = await navigator.serviceWorker.ready;
    const keyOut = await callFunction<{ vapidPublicKey: string }>({ action: 'vapid' });
    if (!keyOut?.vapidPublicKey) return false;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(keyOut.vapidPublicKey) as BufferSource,
      });
    }
    const json = subscription.toJSON();
    if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return false;
    const out = await callFunction<{ ok: boolean }>({
      action: 'subscribe',
      deviceKey,
      endpoint: json.endpoint,
      p256dh: json.keys.p256dh,
      auth: json.keys.auth,
    });
    return out?.ok === true;
  } catch {
    return false;
  }
}

/** Re-file an existing subscription (permission already granted) without asking again. */
export async function syncRoutePush(deviceKey: string): Promise<void> {
  try {
    if (pushState() !== 'granted') return;
    await enableRoutePush(deviceKey);
  } catch {
    /* best effort — the ready card is the fallback */
  }
}
