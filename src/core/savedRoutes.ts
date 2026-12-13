// Saved destinations (Dec 13, 2026) — Erik's ask: cut the
// selection time on repeat drives. A saved entry is a
// DESTINATION (name + coordinates), never an episode: one tap
// composes a fresh route to it through the standing build
// flow, with the coordinates handed to resolveDestination as
// a selection so the geocode step (and its failure modes) is
// skipped entirely.
//
// Pure list operations + a thin localStorage wrapper. The
// pure half is unit-testable without a browser; storage is
// injectable for the same reason. Persistence is per-device
// localStorage, like the episode pointer — a saved place is
// a convenience, not account data.

export interface SavedDestination {
  id: string;
  name: string;
  lat: number;
  lng: number;
  address: string | null;
  savedAt: number;
  lastUsedAt: number;
}

export interface SavedDestinationInput {
  name: string;
  lat: number;
  lng: number;
  address?: string | null;
}

export const SAVED_DESTINATIONS_KEY = 'leo_saved_destinations_v1';
export const MAX_SAVED_DESTINATIONS = 12;
/** Two saves this close together are the same place. */
export const DEDUPE_RADIUS_M = 150;

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function haversineMeters(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const R = 6_371_000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function isValidEntry(raw: unknown): raw is SavedDestination {
  if (!raw || typeof raw !== 'object') return false;
  const e = raw as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.name === 'string' &&
    e.name.trim().length > 0 &&
    typeof e.lat === 'number' &&
    Number.isFinite(e.lat) &&
    Math.abs(e.lat) <= 90 &&
    typeof e.lng === 'number' &&
    Number.isFinite(e.lng) &&
    Math.abs(e.lng) <= 180 &&
    typeof e.savedAt === 'number' &&
    typeof e.lastUsedAt === 'number'
  );
}

/** Parse stored JSON; anything malformed drops out, never throws. */
export function parseSavedDestinations(json: string | null): SavedDestination[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json) as unknown;
    if (!Array.isArray(parsed)) return [];
    return sortSaved(parsed.filter(isValidEntry).map(e => ({ ...e, address: e.address ?? null })));
  } catch {
    return [];
  }
}

export function serializeSavedDestinations(list: SavedDestination[]): string {
  return JSON.stringify(list);
}

/** Most recently used first — the repeat drive is the point. */
export function sortSaved(list: SavedDestination[]): SavedDestination[] {
  return [...list].sort((a, b) => b.lastUsedAt - a.lastUsedAt || b.savedAt - a.savedAt);
}

/**
 * The existing entry a new save would duplicate: same place by
 * proximity (within DEDUPE_RADIUS_M) or same name
 * (case/space-insensitive). Proximity wins when both match
 * different entries — coordinates are the identity, the name
 * is a label Erik may have renamed.
 */
export function findDuplicate(
  list: SavedDestination[],
  input: SavedDestinationInput,
): SavedDestination | null {
  const byPlace = list.find(e => haversineMeters(e, input) <= DEDUPE_RADIUS_M);
  if (byPlace) return byPlace;
  const name = normalizeName(input.name);
  return list.find(e => normalizeName(e.name) === name) ?? null;
}

/**
 * Add a destination, deduping: a duplicate refreshes the
 * existing entry's coordinates/address and recency instead of
 * piling up copies. A proximity duplicate keeps the existing
 * name (a rename Erik chose is never overwritten by a fresh
 * geocode label); a name duplicate adopts the new coordinates
 * under the same name. New entries cap the list at
 * MAX_SAVED_DESTINATIONS, dropping the least recently used.
 */
export function addDestination(
  list: SavedDestination[],
  input: SavedDestinationInput,
  now: number,
  mintId: () => string = () => `saved-${now}-${Math.random().toString(36).slice(2, 8)}`,
): { list: SavedDestination[]; entry: SavedDestination; created: boolean } {
  const name = input.name.trim();
  const dup = findDuplicate(list, { ...input, name });
  if (dup) {
    const byPlace = haversineMeters(dup, input) <= DEDUPE_RADIUS_M;
    const entry: SavedDestination = {
      ...dup,
      name: byPlace ? dup.name : name,
      lat: input.lat,
      lng: input.lng,
      address: input.address ?? dup.address,
      lastUsedAt: now,
    };
    return { list: sortSaved(list.map(e => (e.id === dup.id ? entry : e))), entry, created: false };
  }
  const entry: SavedDestination = {
    id: mintId(),
    name,
    lat: input.lat,
    lng: input.lng,
    address: input.address ?? null,
    savedAt: now,
    lastUsedAt: now,
  };
  return { list: sortSaved([entry, ...list]).slice(0, MAX_SAVED_DESTINATIONS), entry, created: true };
}

export function removeDestination(list: SavedDestination[], id: string): SavedDestination[] {
  return list.filter(e => e.id !== id);
}

/** Rename; a blank name is a no-op (the entry keeps its label). */
export function renameDestination(
  list: SavedDestination[],
  id: string,
  name: string,
): SavedDestination[] {
  const trimmed = name.trim();
  if (!trimmed) return list;
  return list.map(e => (e.id === id ? { ...e, name: trimmed } : e));
}

/** Mark used (one-tap compose) so recency ordering stays honest. */
export function touchDestination(
  list: SavedDestination[],
  id: string,
  now: number,
): SavedDestination[] {
  return sortSaved(list.map(e => (e.id === id ? { ...e, lastUsedAt: now } : e)));
}

// ------------------------------------------------------------ storage

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): KeyValueStorage | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function loadSavedDestinations(
  storage: KeyValueStorage | null = defaultStorage(),
): SavedDestination[] {
  if (!storage) return [];
  try {
    return parseSavedDestinations(storage.getItem(SAVED_DESTINATIONS_KEY));
  } catch {
    return [];
  }
}

export function storeSavedDestinations(
  list: SavedDestination[],
  storage: KeyValueStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(SAVED_DESTINATIONS_KEY, serializeSavedDestinations(list));
  } catch {
    /* storage unavailable — saved places are a convenience */
  }
}
