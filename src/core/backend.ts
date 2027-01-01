// Backend access for the fresh shell — one module for everything the
// shell reads or writes outside itself: the Supabase tables and the
// tts-audio bucket (spec §8A contracts), the analytics event sink
// (spec §8), and the on-device pinned-audio cache (contract D).
//
// Posture: the public anon key only. story_library is read + append
// (the shell reads it, and appends only route gap-story promotions —
// see ingestRouteGapStory), analytics is insert-only, story_likes is
// insert-only, heard_stories is scoped to the device key.

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { LEO_MODEL_ID, LEO_PERSONA_VERSION } from '../services/leoPersona';
import { TTS_VOICE } from './gemini';
import type { LookupQaLogRow } from './lookupQaLog';
import { storyMetadataFor } from './storyMetadata';

declare const __BUILD_ID__: string;

/** Build identifier stamped on every analytics event (contract E). */
export const BUILD_ID = `fresh-${typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev'}`;

const url = import.meta.env.VITE_MILES_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_MILES_SUPABASE_ANON_KEY as string | undefined;

const BACKEND_CONFIGURED = Boolean(url && anon);

const db: SupabaseClient = createClient(
  BACKEND_CONFIGURED ? (url as string) : 'https://placeholder.supabase.co',
  BACKEND_CONFIGURED ? (anon as string) : 'placeholder-key',
);

const BUCKET = 'tts-audio';

/** Public URL for a bucket object key. */
export function bucketUrl(path: string): string {
  return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// ------------------------------------------------------------ storage keys

const LS = {
  activeSession: 'leo_active_session',
  sessionId: 'leo_session_id',
  userKey: 'leo_user_key',
  dayState: 'leo_day_state',
  coverage: 'leo_story_coverage',
  toldTopics: 'leo_told_topics',
  recentStories: 'leo_recent_stories',
  recentSubjects: 'leo_major_subjects',
  libraryPlaceKeys: 'leo_library_place_keys',
  lastIntroIndex: 'leo_last_intro_index',
  openersPlayed: 'leo_openers_played',
  stallPhrasesPlayed: 'leo_stall_phrases_played',
  storiesSinceLastAd: 'leo_stories_since_last_ad',
  installNudgeSeen: 'leo_install_nudge_seen',
  spotifyPrompted: 'leo_spotify_prompted',
  routeDrives: 'leo_route_drives',
  introFormHistory: 'leo_intro_form_history',
  lastTourStartAt: 'leo_last_tour_start_at',
  daypartGreetingsPlayed: 'leo_daypart_greetings_played',
  callbackNext: 'leo_callback_next',
} as const;

export function lsGet(key: keyof typeof LS): string | null {
  try {
    return localStorage.getItem(LS[key]);
  } catch {
    return null;
  }
}

export function lsSet(key: keyof typeof LS, value: string): void {
  try {
    localStorage.setItem(LS[key], value);
  } catch {
    /* storage unavailable — the shell degrades, never dies */
  }
}

export function lsDel(key: keyof typeof LS): void {
  try {
    localStorage.removeItem(LS[key]);
  } catch {
    /* ignore */
  }
}

export function lsJson<T>(key: keyof typeof LS): T | null {
  const raw = lsGet(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function lsJsonSet(key: keyof typeof LS, value: unknown): void {
  try {
    lsSet(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

function mintDeviceKey(): string {
  return `leo-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
}

/** Device identity for heard_stories (contract D), minted once. */
export function deviceKey(): string {
  let key = lsGet('userKey');
  if (!key) {
    key = mintDeviceKey();
    lsSet('userKey', key);
  }
  return key;
}

/**
 * Rotate the device identity (history reset, Nov 25, 2026):
 * the heard_stories ledger is scoped to this key, so a fresh
 * key makes every row the old key filed invisible to this
 * device — the listener reads as a first-time user without
 * deleting anything server-side (the anon client cannot
 * delete ledger rows, and Erik's testing reset must not need
 * a server round-trip). The old key's rows stay in the table,
 * orphaned; nothing reads them back. Returns the new key.
 */
export function rotateDeviceKey(): string {
  const previous = lsGet('userKey');
  let key = mintDeviceKey();
  if (key === previous) key = mintDeviceKey();
  lsSet('userKey', key);
  return key;
}

// ------------------------------------------------------------ story library

export interface LibraryRow {
  place_key: string;
  place_name: string;
  angle: string;
  lat: number;
  lng: number;
  story_text: string;
  audio_path: string;
  persona_version: string;
  model: string;
  voice: string;
  created_at: string;
  tags?: string[];
  compelling_score?: number | null;
  compelling_score_version?: string | null;
}

export interface LibraryIndexEntry {
  place_key: string;
  place_name: string;
  angle: string;
  lat: number;
  lng: number;
  tags?: string[];
  compelling_score?: number | null;
  compelling_score_version?: string | null;
  /**
   * Corpus state (§13 Step Zero, Dec 5, 2026): true when the
   * row positively carries playable audio. The tour index
   * (fetchLibraryIndex) only ever returns audio-state rows, so
   * its entries always carry true; the seat index
   * (fetchSeatLibraryIndex) returns both states, stamped. A
   * missing value is legacy shape (every row the app has ever
   * shipped is audio by fact) — consumers that would PLAY a
   * row never trust this field; they check the fetched row
   * itself (isAudioStateRow).
   */
  has_audio?: boolean;
}

/**
 * Corpus state (§13 Step Zero, Dec 5, 2026): every story_library
 * row stands in one of two states — TEXT+AUDIO, where a playable
 * audio_path stands behind the text, or TEXT-ONLY, where none
 * does (the path is null, empty, or not a string at all). There
 * is no state column and no migration: audio_path presence IS
 * the state, because playability is the ground truth a separate
 * marker could only drift away from (all 4,977 standing rows are
 * audio by fact). The rule on every surface is fail-closed: a
 * row counts as audio-state ONLY on positive evidence, and tour
 * surfaces treat anything else as invisible.
 */
export function isAudioPath(audioPath: string | null | undefined): boolean {
  return typeof audioPath === 'string' && audioPath.trim().length > 0;
}

/** True only when the row positively carries playable audio. */
export function isAudioStateRow(
  row: { audio_path?: string | null } | null | undefined,
): boolean {
  return row != null && isAudioPath(row.audio_path);
}

/** place_key normalization: lowercase, trimmed (§8A). */
export function placeKeyOf(name: string): string {
  return name.toLowerCase().trim();
}

/**
 * The library-identity normalization the shelf's rows were WRITTEN
 * with (A's normalizePlaceKey, shared verbatim with the library
 * builder): trimmed, lowercase, periods/apostrophes removed,
 * whitespace collapsed — "U.S. Grant Hotel" and "US Grant Hotel"
 * are the same place there. Distinct from placeKeyOf (the shell's
 * §8A subject rule): a row lookup must speak the writer's dialect
 * or a punctuated name silently misses its row.
 */
export function normalizePlaceKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[.'’]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * One page of the library index fetch (Dec 1, 2026): PostgREST's
 * server-side max-rows caps EVERY response at 1,000 rows, no
 * matter what limit the request asks for — the Nov 28 raise of
 * the app-side limit (5,000 → 20,000) never touched the binding
 * cap, so the phone received the same ~1,000-row slice (about
 * 20% of the library, in physical scan order) on every drive,
 * and 247 of 410 corridor segments held empty families inside
 * it (the Dec 1 diagnosis, parent-verified: Content-Range
 * 0-999/4936). The page size below is that server cap, not a
 * shelf size: the fetch walks range pages until a short page
 * lands, so the whole shelf arrives whatever its size.
 */
export const LIBRARY_INDEX_PAGE_SIZE = 1000;
/** Runaway bound: 100 pages = 100,000 rows, far beyond any planned shelf. */
const LIBRARY_INDEX_MAX_PAGES = 100;

/**
 * Collect the full library index through a page fetcher (Dec 1,
 * 2026): pages are requested in scan order and concatenated —
 * the ordering the single capped fetch used to return, extended
 * past the cap. A page error fails the whole fetch (the caller
 * keeps the historical empty-index semantics rather than serving
 * on a silently partial shelf); a short page (fewer rows than
 * the page size, including an empty one) ends the walk.
 */
export async function collectLibraryIndexPages(
  fetchPage: (from: number, to: number) => Promise<LibraryIndexEntry[] | null>,
): Promise<LibraryIndexEntry[]> {
  const rows: LibraryIndexEntry[] = [];
  for (let page = 0; page < LIBRARY_INDEX_MAX_PAGES; page++) {
    const from = page * LIBRARY_INDEX_PAGE_SIZE;
    const batch = await fetchPage(from, from + LIBRARY_INDEX_PAGE_SIZE - 1);
    if (!batch) return [];
    rows.push(...batch);
    if (batch.length < LIBRARY_INDEX_PAGE_SIZE) break;
  }
  return rows;
}

/**
 * The library index (no story text): one light fetch makes library
 * lookup local for the whole tour — spec S4/S5 place-first serving
 * without a network round-trip per serve. Cached to
 * leo_library_place_keys so a warm start works before the fetch lands.
 *
 * STATE FILTER (§13 Step Zero, Dec 5, 2026): this is the TOUR's
 * index, so it serves the AUDIO state only. The state filter is
 * applied in the query itself — PostgREST filters before it
 * ranges, so the pagination walk above pages over audio rows and
 * its short-page stop rule keeps its meaning — and a text-only
 * row is invisible here however it landed in the table. The seat
 * reads the other index (fetchSeatLibraryIndex).
 */
export async function fetchLibraryIndex(): Promise<LibraryIndexEntry[]> {
  if (!BACKEND_CONFIGURED) return [];
  const rows = await collectLibraryIndexPages(async (from, to) => {
    const { data, error } = await db
      .from('story_library')
      .select('place_key, place_name, angle, lat, lng, tags, compelling_score, compelling_score_version')
      .not('audio_path', 'is', null)
      .neq('audio_path', '')
      .range(from, to);
    if (error || !data) return null;
    return (data as LibraryIndexEntry[]).map(r => ({ ...r, has_audio: true }));
  });
  // Kid-pool rows are route-only seasoning, never place supply:
  // freeform/route index lanes must not see synthetic places.
  const placeRows = rows.filter(r => !r.angle.startsWith('kids_'));
  if (placeRows.length === 0) return [];
  lsJsonSet('libraryPlaceKeys', placeRows.map(r => r.place_key));
  return placeRows;
}

/**
 * The SEAT's library index (§13 Step Zero, Dec 5, 2026): every
 * row in both states, each entry stamped with its state
 * (has_audio). The Ask Miles seat is text-first by its own
 * doctrine — it resolves subjects against the whole shelf,
 * text-state rows included, and serves such a row as TEXT only:
 * the full-row fetch at answer time is the authority for what
 * may sound, and a text-state row never yields an audio plan
 * (see lookup.ts). Tour surfaces must never read this index —
 * theirs is fetchLibraryIndex, audio state only.
 */
export async function fetchSeatLibraryIndex(): Promise<LibraryIndexEntry[]> {
  if (!BACKEND_CONFIGURED) return [];
  const rows = await collectLibraryIndexPages(async (from, to) => {
    const { data, error } = await db
      .from('story_library')
      .select('place_key, place_name, angle, lat, lng, audio_path')
      .range(from, to);
    if (error || !data) return null;
    return (data as (LibraryIndexEntry & { audio_path: string | null })[]).map(r => ({
      place_key: r.place_key,
      place_name: r.place_name,
      angle: r.angle,
      lat: r.lat,
      lng: r.lng,
      has_audio: isAudioPath(r.audio_path),
    }));
  });
  return rows.filter(r => !r.angle.startsWith('kids_'));
}

/**
 * One full library row (text + audio path) by primary key.
 *
 * STATE CONTRACT (§13 Step Zero, Dec 5, 2026): this fetch is
 * deliberately state-agnostic — it returns the row in whichever
 * state it stands, because the seat legitimately reads
 * text-state rows through it. The state fence lives in the
 * surfaces around it: tour callers only ever name identities
 * that came from the audio-only index or the audio-only intro /
 * filler fetches below, and any consumer that would PLAY a row
 * checks isAudioStateRow on the row it fetched first. A caller
 * with a new identity source must do the same.
 */
export async function fetchLibraryRow(placeKey: string, angle: string): Promise<LibraryRow | null> {
  if (!BACKEND_CONFIGURED) return null;
  const { data, error } = await db
    .from('story_library')
    .select('*')
    .eq('place_key', placeKey)
    .eq('angle', angle)
    .maybeSingle();
  if (error || !data) return null;
  return data as LibraryRow;
}

/**
 * The banked neighborhood intro for an area: the story_library row
 * keyed (normalizePlaceKey(areaName), 'neighborhood_intro') — the
 * same lookup A's serve performs for mid-tour area entries. Null
 * when the shelf holds no intro for the area (or the read fails);
 * the caller falls back to live generation.
 */
export async function fetchIntroRow(areaName: string): Promise<LibraryRow | null> {
  const row = await fetchLibraryRow(normalizePlaceKey(areaName), 'neighborhood_intro');
  // STATE FILTER (§13): a welcome is sounded, never read — a
  // text-state intro row reads as NO intro, and the caller falls
  // back exactly as it does for an unbanked area.
  return isAudioStateRow(row) ? row : null;
}

/** The intro variants an area may hold on the shelf (Nov 1; the family grows Nov 28, 2026). */
export interface IntroRows {
  /** The plain intro: angle 'neighborhood_intro'. */
  plain: LibraryRow | null;
  /** The greeting intro: angle 'neighborhood_intro_greet' — the plain body behind a greeting line, rendered as its own row. */
  greet: LibraryRow | null;
  /**
   * The entry-anchored variant: angle 'neighborhood_intro_entry'
   * (Nov 28, 2026 — the welcome-fix program's Half-2 contract,
   * defined at ENTRY_WELCOME_ANGLE in tour.ts): a telling written
   * for a driver already inside the place, anchored at the entry
   * point. At most one per place; null until the production run
   * banks it.
   */
  entry: LibraryRow | null;
}

/**
 * The intro variants for an area in ONE query (Nov 1): the
 * welcome serve chooses between them by the listener's cross-day
 * heard state (first entry → greeting variant; re-entry → plain),
 * and the choice must not cost a second round trip on the serve
 * path. Either side is null when the shelf holds no such row.
 */
export async function fetchIntroRows(areaName: string): Promise<IntroRows> {
  if (!BACKEND_CONFIGURED) return { plain: null, greet: null, entry: null };
  const { data, error } = await db
    .from('story_library')
    .select('*')
    .eq('place_key', normalizePlaceKey(areaName))
    .in('angle', ['neighborhood_intro', 'neighborhood_intro_greet', 'neighborhood_intro_entry']);
  if (error || !data) return { plain: null, greet: null, entry: null };
  const rows = data as LibraryRow[];
  // STATE FILTER (§13): every variant is a welcome that will be
  // PLAYED — a text-state variant reads as absent, per variant,
  // so an audio plain intro still serves beside a text-only
  // greet (and vice versa).
  const audioRows = rows.filter(isAudioStateRow);
  return {
    plain: audioRows.find(r => r.angle === 'neighborhood_intro') ?? null,
    greet: audioRows.find(r => r.angle === 'neighborhood_intro_greet') ?? null,
    entry: audioRows.find(r => r.angle === 'neighborhood_intro_entry') ?? null,
  };
}

/**
 * The HOSTED filler pool (Nov 2, 2026): story_library rows with
 * angle = 'filler_hosted' — bridge + story merged into one authored
 * segment, location-agnostic by design. story_text rides along so
 * the lane can estimate each segment's duration from its word
 * count. Invisible to A·Leo: the avatar lane reads only 'filler'.
 */
export async function fetchHostedFillerRows(): Promise<
  { place_key: string; place_name: string; audio_path: string; story_text: string }[]
> {
  if (!BACKEND_CONFIGURED) return [];
  const { data, error } = await db
    .from('story_library')
    .select('place_key, place_name, audio_path, story_text')
    .eq('angle', 'filler_hosted')
    .not('audio_path', 'is', null)
    .neq('audio_path', '')
    .limit(500);
  if (error || !data) return [];
  // STATE FILTER (§13): the lane plays what it fetches — the
  // query filter above, and the predicate here, keep a
  // text-state row out even if one ever wore a filler angle.
  return (data as { place_key: string; place_name: string; audio_path: string; story_text: string }[]).filter(
    r => isAudioPath(r.audio_path),
  );
}


/**
 * Non-location kid pool rows (Dec 14, 2026): synthetic-place
 * shelf units fetched ONLY for a Kids+Family route build.
 * Angle list mirrors routeMode.KID_POOL_ANGLES. Audio-state
 * only, deterministic order so rotation is the composer's,
 * not the database's.
 */
export async function fetchKidPoolRows(): Promise<
  { place_key: string; place_name: string; angle: string; lat: number; lng: number; audio_path: string; story_text: string }[]
> {
  if (!BACKEND_CONFIGURED) return [];
  const { data, error } = await db
    .from('story_library')
    .select('place_key, place_name, angle, lat, lng, audio_path, story_text')
    .in('angle', [
      'kids_spot_freeway',
      'kids_spot_coast',
      'kids_spot_city',
      'kids_spot_residential',
      'kids_counting_freeway',
      'kids_counting_coast',
      'kids_counting_city',
      'kids_counting_residential',
      'kids_riddle',
      'kids_wonder',
      'kids_calm',
      'kids_reaction',
    ])
    .not('audio_path', 'is', null)
    .neq('audio_path', '')
    .order('place_key')
    .limit(500);
  if (error || !data) return [];
  return (data as { place_key: string; place_name: string; angle: string; lat: number; lng: number; audio_path: string; story_text: string }[]).filter(
    r => isAudioPath(r.audio_path),
  );
}

/** The filler pool: story_library rows with angle = 'filler' (§8A). story_text rides along so the lane can judge each segment against the filler length cap (Dec 10, 2026), as the hosted pool already does. */
export async function fetchFillerRows(): Promise<
  { place_key: string; place_name: string; audio_path: string; story_text: string }[]
> {
  if (!BACKEND_CONFIGURED) return [];
  const { data, error } = await db
    .from('story_library')
    .select('place_key, place_name, audio_path, story_text')
    .eq('angle', 'filler')
    .not('audio_path', 'is', null)
    .neq('audio_path', '')
    .limit(500);
  if (error || !data) return [];
  // STATE FILTER (§13): as the hosted pool above — played
  // lanes fetch audio-state rows only.
  return (
    data as { place_key: string; place_name: string; audio_path: string; story_text: string }[]
  ).filter(r => isAudioPath(r.audio_path));
}

// ------------------------------------------------------------ shared story cache (tour_stories)

export interface CachedStory {
  topic: string;
  story_text: string;
  lat: number;
  lng: number;
  /** The row's own creation time (Q9 honest age for cache serves). */
  created_at: string | null;
}

/**
 * Nearest shared-cache story near a point for the current persona
 * version, via the backend's own proximity function (§8A: the
 * ephemeral cache is keyed by persona version).
 */
export async function findCachedStory(
  lat: number,
  lng: number,
  radiusM: number,
  personaVersion: string,
): Promise<CachedStory | null> {
  if (!BACKEND_CONFIGURED) return null;
  const { data, error } = await db.rpc('find_nearby_cached_story', {
    p_lat: lat,
    p_lng: lng,
    p_radius_m: Math.round(radiusM),
    p_version_key: personaVersion,
  });
  if (error || !data || data.length === 0) return null;
  const row = data[0] as { story_text: string; topic: string; created_at?: string };
  if (!row.story_text) return null;
  // SHARED-CACHE CONTAINMENT (Miles edition): tour_stories is shared
  // with the live Leo build. A cached text in which the guide
  // introduces himself as Leo must never be served by this build —
  // it reads as a cache MISS and the story is generated fresh under
  // the Miles persona. (The screen applies only to this ephemeral
  // cache, never to the curated library: real people and places
  // named Leo, e.g. Leo Carrillo, are content, not self-reference.)
  if (SELF_REFERENCE_LEO.test(row.story_text)) return null;
  return { topic: row.topic, story_text: row.story_text, lat, lng, created_at: row.created_at ?? null };
}

/** First-person Leo self-references a shared-cache row may carry. */
const SELF_REFERENCE_LEO = /\bI['’]m Leo\b|\bI am Leo\b|\bmy name is Leo\b|\bthis is Leo\b/i;

/**
 * Write a freshly generated story into the shared cache.
 *
 * SHARED-CACHE CONTAINMENT (Miles edition): this build deliberately
 * does NOT write back. Its live generations speak as Miles; the
 * shared tour_stories cache is read by the live Leo build, which
 * must never serve a Miles-voiced text. The seam stays (the tour
 * calls it uniformly); the write is suppressed here, in one place.
 */
export async function putCachedStory(
  sessionId: string,
  topic: string,
  storyText: string,
  lat: number,
  lng: number,
  personaVersion: string,
): Promise<void> {
  void sessionId;
  void topic;
  void storyText;
  void lat;
  void lng;
  void personaVersion;
  return;
}

/**
 * Async generated-story write-back (Erik, Dec 31, 2026): every
 * generated text lands fire-and-forget at bank time — text,
 * coordinates, tags, intrinsic compellingness score — as a
 * text-only row (audio_path = ''). Audio attaches on synth via
 * ingestRouteGapStory. Ignore-duplicates on (place_key, angle);
 * callers hash-angle generated tellings so distinct texts are
 * distinct rows. Best-effort: never affects the tour.
 */
export async function writeGeneratedStoryText(args: {
  placeKey: string;
  placeName: string;
  angle: string;
  lat: number;
  lng: number;
  storyText: string;
  source: string;
  tags?: string[];
  compellingScore?: number;
}): Promise<void> {
  if (!BACKEND_CONFIGURED) return;
  const metadata = storyMetadataFor({
    placeKey: args.placeKey,
    placeName: args.placeName,
    angle: args.angle,
    storyText: args.storyText,
    source: args.source,
    tags: args.tags,
    compellingScore: args.compellingScore,
  });
  await db.from('story_library').upsert(
    {
      place_key: args.placeKey,
      place_name: args.placeName,
      angle: args.angle,
      lat: args.lat,
      lng: args.lng,
      story_text: args.storyText,
      audio_path: '',
      persona_version: LEO_PERSONA_VERSION,
      model: LEO_MODEL_ID,
      voice: TTS_VOICE,
      tags: metadata.tags,
      compelling_score: metadata.compellingScore,
      compelling_score_version: metadata.compellingScoreVersion,
    },
    { onConflict: 'place_key,angle', ignoreDuplicates: true },
  );
}

/**
 * Shelf promotion for a route-mode gap story (Coverage Guarantee,
 * Nov 3, 2026): a story generated at plan time for a bare stretch
 * — already style-gated by the caller — is written into
 * story_library so future builds serve it from the shelf. This is
 * NOT the shared tour_stories cache above (that containment
 * stands): story_library is the shared shelf both editions read,
 * and its rows are Miles-voiced library content by construction
 * (persona leo-v14, voice Puck — the same voice the shelf's
 * renders carry).
 *
 * The audio lands under a FRESH storage key carrying the
 * -route-gap-v1 marker (the library ingest dialect:
 * library/<place_key>/<angle>-…-route-gap-v1.wav) so these rows
 * stay findable; the row insert is ignore-duplicates on
 * (place_key, angle), matching the library tooling's Prefer
 * header. Resolves the stored audio path when the upload landed
 * (the caller plays the unit from the bucket; the row insert is
 * best-effort behind it), null on any failure — ingest failure
 * never affects the tour.
 *
 * Audience coloring (Nov 5, 2026): the GENERATING RATING is
 * stamped into the key — a story generated under Family is
 * promoted under the -route-gap-fam-v1 marker, everything
 * else under the standing -route-gap-v1. The key is the one
 * field that survives promotion, so it is where the stamp
 * lives: future builds read it back off the row's audio_path
 * (routeMode.generatedRatingForAudioPath), and a Family build
 * treats a Standard-stamped row as gray-zone fixed audio.
 */
export async function ingestRouteGapStory(args: {
  /** Writer-dialect place key (normalizePlaceKey) — the row's identity. */
  placeKey: string;
  placeName: string;
  angle: string;
  lat: number;
  lng: number;
  storyText: string;
  audio: Blob;
  /** The rating the story was generated under (audience coloring); absent = 'standard'. */
  rating?: 'standard' | 'family' | 'kid';
  source?: string;
  tags?: string[];
  compellingScore?: number;
}): Promise<string | null> {
  if (!BACKEND_CONFIGURED) return null;
  const discriminator = Math.random().toString(36).slice(2, 8);
  const base = args.source === 'live' ? 'live' : 'route-gap';
  const marker = args.rating === 'kid' ? `-${base}-kid-v1` : args.rating === 'family' ? `-${base}-fam-v1` : `-${base}-v1`;
  const audioPath = `library/${args.placeKey}/${args.angle}-${discriminator}${marker}.wav`;
  try {
    // Audio attach (Dec 31): if the bank-time text row stands
    // text-only, upload then update its attach columns; if a
    // row already carries audio, keep it (no orphan upload).
    const { data: existing } = await db
      .from('story_library')
      .select('audio_path')
      .eq('place_key', args.placeKey)
      .eq('angle', args.angle)
      .maybeSingle();
    if (existing && isAudioPath((existing as { audio_path?: string }).audio_path)) {
      return (existing as { audio_path: string }).audio_path;
    }
    const { error: uploadError } = await db.storage
      .from(BUCKET)
      .upload(audioPath, args.audio, { contentType: 'audio/wav', upsert: false });
    if (uploadError) return null;
    const metadata = storyMetadataFor({
      placeKey: args.placeKey,
      placeName: args.placeName,
      angle: args.angle,
      storyText: args.storyText,
      source: args.source ?? 'route-gap',
      tags: args.tags,
      compellingScore: args.compellingScore,
    });
    if (existing) {
      await db
        .from('story_library')
        .update({
          audio_path: audioPath,
          tags: metadata.tags,
          compelling_score: metadata.compellingScore,
          compelling_score_version: metadata.compellingScoreVersion,
        })
        .eq('place_key', args.placeKey)
        .eq('angle', args.angle)
        .eq('audio_path', '');
      return audioPath;
    }
    await db.from('story_library').upsert(
      {
        place_key: args.placeKey,
        place_name: args.placeName,
        angle: args.angle,
        lat: args.lat,
        lng: args.lng,
        story_text: args.storyText,
        audio_path: audioPath,
        persona_version: LEO_PERSONA_VERSION,
        model: LEO_MODEL_ID,
        voice: TTS_VOICE,
        tags: metadata.tags,
        compelling_score: metadata.compellingScore,
        compelling_score_version: metadata.compellingScoreVersion,
      },
      { onConflict: 'place_key,angle', ignoreDuplicates: true },
    );
    return audioPath;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------ heard ledger + likes

export async function fetchHeardTopics(userKey: string, limit = 500): Promise<string[]> {
  if (!BACKEND_CONFIGURED) return [];
  const { data, error } = await db
    .from('heard_stories')
    .select('topic')
    .eq('user_key', userKey)
    .order('told_at', { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return (data as { topic: string }[]).map(r => r.topic);
}

/**
 * The heard ledger's filed story texts (route mode's
 * story-level heard derivation, composer v3.1): the same rows
 * fetchHeardTopics reads, projected to each telling's verbatim
 * story text — the only (place, angle)-identifying evidence
 * the ledger holds (recordHeard files it on every telling).
 * Read-side only: the ledger's shape is unchanged and
 * freeform never calls this.
 */
export async function fetchHeardStoryTexts(userKey: string, limit = 500): Promise<string[]> {
  if (!BACKEND_CONFIGURED) return [];
  const { data, error } = await db
    .from('heard_stories')
    .select('story_text')
    .eq('user_key', userKey)
    .order('told_at', { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return (data as { story_text: string | null }[])
    .map(r => r.story_text)
    .filter((t): t is string => typeof t === 'string' && t.length > 0);
}

/** One heard-ledger row with its filing time (the dated read). */
export interface HeardTelling {
  topic: string;
  storyText: string | null;
  /** Epoch ms the telling was filed (told_at), or null when unparseable. */
  toldAt: number | null;
}

/**
 * The heard ledger in one read (Dec 7, 2026): the same rows
 * fetchHeardTopics / fetchHeardStoryTexts project separately,
 * carried whole with their told_at so the tour can apply the
 * heard-decay horizon and derive (place, angle) evidence from a
 * single consistent snapshot. Read-side only; the ledger's
 * shape is unchanged.
 */
export async function fetchHeardTellings(userKey: string, limit = 500): Promise<HeardTelling[]> {
  if (!BACKEND_CONFIGURED) return [];
  const { data, error } = await db
    .from('heard_stories')
    .select('topic, story_text, told_at')
    .eq('user_key', userKey)
    .order('told_at', { ascending: false })
    .limit(limit);
  if (error || !data) return [];
  return (
    data as { topic: string; story_text: string | null; told_at: string | null }[]
  ).map(r => {
    const parsed = r.told_at ? Date.parse(r.told_at) : NaN;
    return {
      topic: r.topic,
      storyText: r.story_text,
      toldAt: Number.isFinite(parsed) ? parsed : null,
    };
  });
}

export async function recordHeard(
  sessionId: string,
  userKey: string,
  topic: string,
  storyText: string | null,
  lat: number | null,
  lng: number | null,
): Promise<void> {
  if (!BACKEND_CONFIGURED) return;
  try {
    await db.from('heard_stories').insert({
      session_id: sessionId,
      user_key: userKey,
      topic,
      story_text: storyText,
      lat,
      lng,
    });
  } catch {
    /* best-effort */
  }
}

export async function recordLike(
  sessionId: string,
  topic: string,
  storyText: string | null,
  lat: number,
  lng: number,
): Promise<void> {
  if (!BACKEND_CONFIGURED) return;
  try {
    await db.from('story_likes').insert({
      topic,
      story_text: storyText,
      lat,
      lng,
      session_id: sessionId,
    });
  } catch {
    /* best-effort */
  }
}

// ------------------------------------------------------------ analytics (spec §8)

export interface EventContext {
  lat: number | null;
  lng: number | null;
  movementMode: string | null;
}

/**
 * Insert one analytics event. The payload carries the §8 scorecard
 * fields plus build_id and tour_id on every event (the grading view's
 * allowlist keys). Insert-only; failures are swallowed — telemetry
 * must never break a tour.
 */
export async function emitEvent(
  sessionId: string,
  type: string,
  payload: Record<string, unknown>,
  ctx: EventContext,
): Promise<void> {
  if (!BACKEND_CONFIGURED) return;
  try {
    await db.from('analytics_events').insert({
      session_id: sessionId,
      event_type: type,
      event_data: { ...payload, build_id: BUILD_ID, tour_id: sessionId },
      lat: ctx.lat,
      lng: ctx.lng,
      movement_mode: ctx.movementMode,
    });
  } catch {
    /* best-effort */
  }
}

// ------------------------------------------------------------ episode capture (Nov 4, 2026)

/**
 * Insert one route_episodes row (episode capture — see
 * core/episodeCapture.ts and route-episodes-capture.sql).
 * Append-only; the table is created by Erik's SQL paste, on
 * independent timing from the app publish, so a missing table
 * is an EXPECTED state, not an error: the insert simply does
 * not land. Returns whether the row landed; never throws —
 * capture is observation only and must stay inert until the
 * table exists and harmless forever after.
 */
export async function captureRouteEpisode(row: {
  tourId: string;
  kind: 'plan' | 'outcome';
  buildId: string;
  payload: Record<string, unknown>;
}): Promise<boolean> {
  if (!BACKEND_CONFIGURED) return false;
  try {
    const { error } = await db.from('route_episodes').insert({
      tour_id: row.tourId,
      kind: row.kind,
      build_id: row.buildId,
      payload: row.payload,
    });
    return !error;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------ lookup QA log (Dec 2, 2026)

/**
 * Insert one lookup_qa_log row (Ask Miles quality monitoring —
 * see core/lookupQaLog.ts and lookup-qa-log-2026-12-02.sql).
 * Append-only; the table is created by Erik's SQL paste, on
 * independent timing from the app publish, so a missing table
 * is an EXPECTED state, not an error: the insert simply does
 * not land. Returns whether the row landed; never throws —
 * the log observes the seat and must stay inert until the
 * table exists and harmless forever after.
 */
export async function insertLookupQaLogRow(row: LookupQaLogRow): Promise<boolean> {
  if (!BACKEND_CONFIGURED) return false;
  try {
    const { error } = await db.from('lookup_qa_log').insert({
      device_key: row.device_key,
      session_id: row.session_id,
      question_text: row.question_text,
      input_kind: row.input_kind,
      subject_name: row.subject_name,
      place_key: row.place_key,
      answer_source: row.answer_source,
      answer_text: row.answer_text,
      facts_supplement_used: row.facts_supplement_used,
      clarification: row.clarification,
      area_label: row.area_label,
      fence_verdict: row.fence_verdict,
      client_latency_ms: row.client_latency_ms,
      followup_index: row.followup_index,
    });
    return !error;
  } catch {
    return false;
  }
}

// ------------------------------------------------------------ on-device audio cache (contract D)

const IDB_NAME = 'leo_tts_cache';
const IDB_STORE = 'audio';

let idbPromise: Promise<IDBDatabase | null> | null = null;

function openIdb(): Promise<IDBDatabase | null> {
  if (idbPromise) return idbPromise;
  idbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(IDB_STORE)) {
          req.result.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return idbPromise;
}

export async function audioCacheGet(key: string): Promise<Blob | null> {
  const dbInst = await openIdb();
  if (!dbInst) return null;
  return new Promise(resolve => {
    try {
      const req = dbInst.transaction(IDB_STORE, 'readonly').objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as Blob) ?? null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function audioCachePut(key: string, blob: Blob): Promise<void> {
  const dbInst = await openIdb();
  if (!dbInst) return;
  return new Promise(resolve => {
    try {
      const tx = dbInst.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function audioCacheHas(key: string): Promise<boolean> {
  return (await audioCacheGet(key)) !== null;
}

/** Fetch a bucket object into the pinned cache (idempotent). Returns true if pinned after the call. */
export async function pinBucketAudio(path: string): Promise<boolean> {
  if (await audioCacheHas(path)) return true;
  try {
    const res = await fetch(bucketUrl(path));
    if (!res.ok) return false;
    const blob = await res.blob();
    await audioCachePut(path, blob);
    return true;
  } catch {
    return false;
  }
}
