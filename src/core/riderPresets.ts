// Rider presets (Dec 13, 2026 — Erik approved W0+W1; spec
// miles-rider-profile-spec-2026-12-13.md, rulings ◆1–◆9).
//
// A rider preset is a per-drive declared overlay on the standing
// profile (profile.ts): WHO is in the car on this drive. The
// standing profile knows the phone owner's tastes; it cannot know
// that today there are kids in the back or visitors along. Route
// mode only (W3 freeform is gated separately and untouched here).
//
// Fences, inherited from profile.ts and the rulings:
//   - ON-DEVICE ONLY. localStorage through a store seam; never
//     sent to Supabase, never in the route-render payload, never
//     on the server episode row (◆3 — server stays preset-blind).
//     Telemetry carries an anonymous preset CLASS only (◆6).
//   - A preset describes a CAR, not a person: no names required,
//     kids are a single flag with NO ages (◆2 — the Nov 12 age
//     guard stands whole; there is deliberately no kidsBand field).
//   - The forbidden-key guard runs over the store on parse.
//   - Pause means pause: a paused profile makes presets inert
//     (the App hides/disables chips; reads here stay pure data).
//   - Inference under guest/kids presets writes at REDUCED weight
//     with provenance (◆5) — see inferenceScaleFor below and the
//     weightScale intake in profile.ts.

import { findForbiddenKeys } from './profile';
import { ROUTE_TOPICS, type RouteAudience } from './routeMode';

export type RiderOccupants = 'solo' | 'spouse' | 'family' | 'guests' | 'kids';
export type RiderFamiliarity = 'local' | 'visitor' | 'mixed';
export type RiderLengthAppetite = 'short' | 'standard' | 'deep';
export type RiderStopAppetite = 'none' | 'if-great' | 'love-stops';

/** The 7 tone values the shelf carries (routeTags vocabulary). */
export const RIDER_TONES = [
  'reflective',
  'warm',
  'grand',
  'light',
  'reverent',
  'somber',
  'spooky',
] as const;

export interface RiderPreset {
  id: string;
  label: string;
  occupants: RiderOccupants;
  familiarity: RiderFamiliarity;
  /** Subset of ROUTE_TOPICS — the composer's vocabulary, reused. */
  interests: string[];
  lengthAppetite: RiderLengthAppetite;
  toneLean: string | null;
  /** Soft cap on the tiling budget, minutes; null = no cap. */
  timeBudgetMin: number | null;
  stopAppetite: RiderStopAppetite;
  /** Derived audience default; the per-build select overrides (◆1). */
  audience: RouteAudience;
}

/** A chip row is not a CRM (spec §10): at most this many presets. */
export const RIDER_PRESET_CAP = 6;

/**
 * Built-ins ship as data, editable and deletable like any preset.
 * "Just me" with empty interests is the parity preset: composing
 * under it is arithmetically today's composition (test-pinned).
 * Unfiltered is never a preset default (spec §5.1).
 */
export const BUILTIN_RIDER_PRESETS: readonly RiderPreset[] = [
  {
    id: 'just-me',
    label: 'Just me',
    occupants: 'solo',
    familiarity: 'local',
    interests: [],
    lengthAppetite: 'standard',
    toneLean: null,
    timeBudgetMin: null,
    stopAppetite: 'if-great',
    audience: 'standard',
  },
  {
    id: 'family',
    label: 'Family',
    occupants: 'family',
    familiarity: 'local',
    interests: [],
    lengthAppetite: 'short',
    toneLean: 'warm',
    timeBudgetMin: null,
    stopAppetite: 'if-great',
    audience: 'family',
  },
  {
    id: 'showing-friends',
    label: 'Showing friends around',
    occupants: 'guests',
    familiarity: 'visitor',
    interests: [],
    lengthAppetite: 'standard',
    toneLean: 'light',
    timeBudgetMin: null,
    stopAppetite: 'if-great',
    audience: 'standard',
  },
  {
    id: 'kids-in-back',
    label: 'Kids in back',
    occupants: 'kids',
    familiarity: 'local',
    interests: [],
    lengthAppetite: 'short',
    toneLean: 'light',
    timeBudgetMin: null,
    stopAppetite: 'if-great',
    audience: 'family',
  },
];

export interface RiderPresetStore {
  load(): string | null;
  save(raw: string): void;
  clear(): void;
}

export const RIDER_PRESETS_STORAGE_KEY = 'leo_rider_presets';

export const localRiderPresetStore: RiderPresetStore = {
  load() {
    try {
      return localStorage.getItem(RIDER_PRESETS_STORAGE_KEY);
    } catch {
      return null;
    }
  },
  save(raw) {
    try {
      localStorage.setItem(RIDER_PRESETS_STORAGE_KEY, raw);
    } catch {
      /* storage full/blocked — presets are a nicety, never a failure */
    }
  },
  clear() {
    try {
      localStorage.removeItem(RIDER_PRESETS_STORAGE_KEY);
    } catch {
      /* ignore */
    }
  },
};

export interface RiderPresetState {
  presets: RiderPreset[];
  defaultPresetId: string;
}

const OCCUPANTS: readonly string[] = ['solo', 'spouse', 'family', 'guests', 'kids'];
const FAMILIARITIES: readonly string[] = ['local', 'visitor', 'mixed'];
const LENGTHS: readonly string[] = ['short', 'standard', 'deep'];
const STOPS: readonly string[] = ['none', 'if-great', 'love-stops'];
const AUDIENCES: readonly string[] = ['standard', 'family', 'unfiltered'];

/** Audience a preset's occupants imply (spec §5.1); never unfiltered. */
export function audienceForOccupants(occupants: RiderOccupants): RouteAudience {
  return occupants === 'family' || occupants === 'kids' ? 'family' : 'standard';
}

/**
 * Validate + normalize one preset record. Returns null on any
 * shape violation — a corrupt preset is dropped, never repaired
 * into a guess. Interests are filtered to the canonical topic
 * vocabulary (non-canonical strings can never match scoring).
 */
export function sanitizeRiderPreset(raw: unknown): RiderPreset | null {
  if (typeof raw !== 'object' || raw === null) return null;
  if (findForbiddenKeys(raw).length > 0) return null;
  // ◆2: no ages in any spelling — kidsAge/kidsBand/ageBand all
  // reject whole, beyond the profile guard's exact-key list.
  if (Object.keys(raw).some(k => /age|band/i.test(k))) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || r.id.length === 0 || r.id.length > 64) return null;
  if (typeof r.label !== 'string' || r.label.trim().length === 0 || r.label.length > 48) return null;
  if (!OCCUPANTS.includes(r.occupants as string)) return null;
  const occupants = r.occupants as RiderOccupants;
  const familiarity = FAMILIARITIES.includes(r.familiarity as string)
    ? (r.familiarity as RiderFamiliarity)
    : 'local';
  const interests = Array.isArray(r.interests)
    ? [...new Set(r.interests.filter((t): t is string => typeof t === 'string' && (ROUTE_TOPICS as readonly string[]).includes(t)))]
    : [];
  const lengthAppetite = LENGTHS.includes(r.lengthAppetite as string)
    ? (r.lengthAppetite as RiderLengthAppetite)
    : 'standard';
  const toneLean =
    typeof r.toneLean === 'string' && (RIDER_TONES as readonly string[]).includes(r.toneLean)
      ? r.toneLean
      : null;
  const timeBudgetMin =
    typeof r.timeBudgetMin === 'number' && Number.isFinite(r.timeBudgetMin) && r.timeBudgetMin > 0
      ? Math.min(600, Math.round(r.timeBudgetMin))
      : null;
  const stopAppetite = STOPS.includes(r.stopAppetite as string)
    ? (r.stopAppetite as RiderStopAppetite)
    : 'if-great';
  // Audience: the stored value stands only when it is a real
  // audience; a preset may tighten to family, and unfiltered is
  // never a preset default — a stored unfiltered normalizes back
  // to the occupants' derived audience.
  const audience =
    AUDIENCES.includes(r.audience as string) && r.audience !== 'unfiltered'
      ? (r.audience as RouteAudience)
      : audienceForOccupants(occupants);
  return {
    id: r.id,
    label: r.label.trim(),
    occupants,
    familiarity,
    interests,
    lengthAppetite,
    toneLean,
    timeBudgetMin,
    stopAppetite,
    audience,
  };
}

export function parseRiderPresetState(raw: string | null): RiderPresetState {
  const fallback: RiderPresetState = {
    presets: BUILTIN_RIDER_PRESETS.map(p => ({ ...p, interests: [...p.interests] })),
    defaultPresetId: 'just-me',
  };
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (findForbiddenKeys(parsed).length > 0) return fallback;
    if (!Array.isArray(parsed.presets)) return fallback;
    const presets: RiderPreset[] = [];
    const seen = new Set<string>();
    for (const entry of parsed.presets) {
      const preset = sanitizeRiderPreset(entry);
      if (!preset || seen.has(preset.id)) continue;
      seen.add(preset.id);
      presets.push(preset);
      if (presets.length >= RIDER_PRESET_CAP) break;
    }
    if (presets.length === 0) return fallback;
    const defaultPresetId =
      typeof parsed.defaultPresetId === 'string' && presets.some(p => p.id === parsed.defaultPresetId)
        ? parsed.defaultPresetId
        : presets[0].id;
    return { presets, defaultPresetId };
  } catch {
    return fallback;
  }
}

export function loadRiderPresets(
  store: RiderPresetStore = localRiderPresetStore,
): RiderPresetState {
  return parseRiderPresetState(store.load());
}

function saveState(state: RiderPresetState, store: RiderPresetStore): RiderPresetState {
  store.save(JSON.stringify({ version: 1, ...state }));
  return state;
}

/** Insert or replace a preset. Refuses (returns state unchanged) past the cap. */
export function upsertRiderPreset(
  preset: RiderPreset,
  store: RiderPresetStore = localRiderPresetStore,
): RiderPresetState {
  const clean = sanitizeRiderPreset(preset);
  const state = loadRiderPresets(store);
  if (!clean) return state;
  const idx = state.presets.findIndex(p => p.id === clean.id);
  if (idx >= 0) {
    state.presets[idx] = clean;
  } else {
    if (state.presets.length >= RIDER_PRESET_CAP) return state;
    state.presets.push(clean);
  }
  return saveState(state, store);
}

/** Delete a preset; the last remaining preset cannot be deleted. */
export function deleteRiderPreset(
  id: string,
  store: RiderPresetStore = localRiderPresetStore,
): RiderPresetState {
  const state = loadRiderPresets(store);
  if (state.presets.length <= 1) return state;
  state.presets = state.presets.filter(p => p.id !== id);
  if (!state.presets.some(p => p.id === state.defaultPresetId)) {
    state.defaultPresetId = state.presets[0].id;
  }
  return saveState(state, store);
}

export function setDefaultRiderPreset(
  id: string,
  store: RiderPresetStore = localRiderPresetStore,
): RiderPresetState {
  const state = loadRiderPresets(store);
  if (!state.presets.some(p => p.id === id)) return state;
  state.defaultPresetId = id;
  return saveState(state, store);
}

/** Erase presets from this device (Your Miles wipe covers presets). */
export function wipeRiderPresets(store: RiderPresetStore = localRiderPresetStore): void {
  try {
    store.clear();
  } catch {
    /* ignore */
  }
}

export function defaultRiderPreset(state: RiderPresetState): RiderPreset {
  return state.presets.find(p => p.id === state.defaultPresetId) ?? state.presets[0];
}

/**
 * Interest merge (spec §5.2): preset interests enter at declared
 * strength (weight 1) and shadow the inferred twin on the same
 * topic — the declared-shadows-inferred rule, one layer up. The
 * owner's declared tastes still count; inferred fills the rest.
 * Empty preset interests ⇒ the input list unchanged (parity).
 */
export function mergePresetTopics(
  topics: readonly { topic: string; weight: number }[],
  preset: RiderPreset | null,
): { topic: string; weight: number }[] {
  if (!preset || preset.interests.length === 0) return topics.map(t => ({ ...t }));
  const presetSet = new Set(preset.interests);
  const merged = topics.filter(t => !presetSet.has(t.topic)).map(t => ({ ...t }));
  for (const topic of preset.interests) merged.push({ topic, weight: 1 });
  merged.sort((a, b) => b.weight - a.weight);
  return merged;
}

/**
 * Inference weight under a preset (◆5): guest/kids/family drives
 * teach the owner's profile at reduced weight, with provenance
 * marking the source. Solo/spouse (the owner's own car) learn at
 * full weight. The scale multiplies the standing deltas in
 * profile.ts; it never invents a second scheme.
 */
export const RIDER_INFERENCE_REDUCED_SCALE = 0.4;

export function inferenceScaleFor(preset: RiderPreset | null): {
  scale: number;
  provenanceSuffix: string;
} {
  if (!preset || preset.occupants === 'solo' || preset.occupants === 'spouse') {
    return { scale: 1, provenanceSuffix: '' };
  }
  return {
    scale: RIDER_INFERENCE_REDUCED_SCALE,
    provenanceSuffix: `-rider-${preset.occupants}`,
  };
}

/**
 * The one spoken acknowledgment line for the route preview (◆7):
 * preview only, never per-story. Null for the parity preset —
 * Miles does not announce that Erik is alone in his own car.
 */
export function riderAckLine(preset: RiderPreset | null): string | null {
  if (!preset) return null;
  switch (preset.occupants) {
    case 'kids':
      return "With the kids in back, we'll keep them short and light.";
    case 'family':
      return "Family aboard — we'll keep this one light for the whole car.";
    case 'guests':
      return preset.familiarity === 'visitor'
        ? "Showing your guests around — we'll stick to the names worth knowing."
        : 'Guests aboard — a good drive to share.';
    case 'spouse':
      return 'Two of you today — a drive to share.';
    case 'solo':
      return null;
  }
}

/** Anonymous preset class for telemetry (◆6): occupants only, never label/fields. */
export function riderPresetClass(preset: RiderPreset | null): string {
  return preset ? preset.occupants : 'none';
}
