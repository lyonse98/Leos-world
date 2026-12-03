// On-device lookup history (Dec 3, 2026 — idea #6 of Erik's
// "for 5, lets dk all 6": "that taco place from Tuesday").
//
// The seat's sessions are ephemeral by construction — close
// the seat and the thread is gone. This store is the one
// deliberate exception, and its fences are the design:
//
//   - ON-DEVICE ONLY. Entries live in one localStorage
//     document on the walker's phone. Nothing here is sent
//     anywhere: the store has no network path, and a history
//     re-presentation is never filed to the QA log as a new
//     row (lookup.ts's settle hook skips the history path).
//   - WHAT IS KEPT is the minimum a later reference needs:
//     the subject's name (and its shelf key / coordinates
//     when a place stood behind the answer), the question as
//     asked, the answer's LEAD (its first sentence), its
//     source label, and when it happened. Not the full
//     answer, not the thread.
//   - FRESHNESS. A stored lead is presented AS history — the
//     re-presentation names its day ("from your Tuesday
//     lookup") — and no stored fact is re-asserted as
//     current. Asking more about the place seats the subject
//     and the ordinary paths re-verify its facts live
//     (lookup.ts's history branch); the Maps door on a
//     re-presentation is a fresh name search, never a stored
//     claim.
//   - CLEARING is its own control, standing with the tours'
//     clear-listening-history control in Your Miles
//     (profileUi.tsx) and in its style. It wipes this store
//     fully. The tours' reset does NOT clear it, and the
//     device-key rotation that reset performs has no bearing
//     here: this history never keyed on the device key (it
//     never leaves the device), so there is nothing server-
//     side for a rotation to forget. The two histories are
//     cleared by their two controls, deliberately.

import type { SpendLedgerStore } from './liveSpend';

export const LOOKUP_HISTORY_STORE_KEY = 'leo_lookup_history';
/** The store's ceiling: the newest lookups stand; older ones fall off the end. */
export const LOOKUP_HISTORY_MAX = 50;

export interface LookupHistoryEntry {
  subjectName: string;
  /** The shelf place_key, when the answer stood behind a shelf place. */
  placeKey: string | null;
  lat: number | null;
  lng: number | null;
  /** The question as asked ('' for a photo ask). */
  question: string;
  /** The answer's first sentence — its lead, front-loaded by the seat's composition rules. */
  lead: string;
  sourceLabel: 'From the library' | 'Live answer' | null;
  atMs: number;
}

// ------------------------------------------------------------ the store

function localStore(key: string): SpendLedgerStore {
  return {
    read() {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    write(value: string) {
      try {
        localStorage.setItem(key, value);
      } catch {
        /* storage unavailable — history degrades, never dies */
      }
    },
    clear() {
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}

export const localLookupHistoryStore: SpendLedgerStore = localStore(LOOKUP_HISTORY_STORE_KEY);

function validEntry(raw: unknown): LookupHistoryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.subjectName !== 'string' || !e.subjectName.trim()) return null;
  if (typeof e.lead !== 'string' || !e.lead.trim()) return null;
  if (typeof e.atMs !== 'number' || !Number.isFinite(e.atMs)) return null;
  return {
    subjectName: e.subjectName,
    placeKey: typeof e.placeKey === 'string' ? e.placeKey : null,
    lat: typeof e.lat === 'number' && Number.isFinite(e.lat) ? e.lat : null,
    lng: typeof e.lng === 'number' && Number.isFinite(e.lng) ? e.lng : null,
    question: typeof e.question === 'string' ? e.question : '',
    lead: e.lead,
    sourceLabel: e.sourceLabel === 'From the library' || e.sourceLabel === 'Live answer' ? e.sourceLabel : null,
    atMs: e.atMs,
  };
}

/** The stored lookups, newest first. Fail-soft: a corrupt document reads as no history. */
export function loadLookupHistory(store: SpendLedgerStore): LookupHistoryEntry[] {
  try {
    const raw = store.read();
    if (!raw) return [];
    const doc = JSON.parse(raw) as unknown;
    if (!Array.isArray(doc)) return [];
    return doc.map(validEntry).filter((e): e is LookupHistoryEntry => e !== null);
  } catch {
    return [];
  }
}

/** File one settled lookup at the head of the store. A ledger write is never a failure. */
export function recordLookupHistory(store: SpendLedgerStore, entry: LookupHistoryEntry): void {
  try {
    const next = [entry, ...loadLookupHistory(store)].slice(0, LOOKUP_HISTORY_MAX);
    store.write(JSON.stringify(next));
  } catch {
    /* ignore */
  }
}

/** Wipe the store fully — the clear control's whole act. */
export function clearLookupHistory(store: SpendLedgerStore): void {
  try {
    store.clear();
  } catch {
    /* ignore */
  }
}

// ------------------------------------------------------------ day references

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEEKDAY_KEYS = WEEKDAY_NAMES.map(n => n.toLowerCase());

function localDayKeyOf(ms: number): string {
  const d = new Date(ms);
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function startOfLocalDay(ms: number): number {
  const d = new Date(ms);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * The local day a question's day-reference names, as a day
 * key — "today" / "yesterday" / "last night" / a weekday
 * (the most recent one, today included). Null when the
 * question names no day: the reference then ranges over the
 * whole store.
 */
export function referencedDayKey(q: string, nowMs: number): string | null {
  const t = q.toLowerCase();
  const todayStart = startOfLocalDay(nowMs);
  if (/\b(today|this morning|earlier today)\b/.test(t)) return localDayKeyOf(todayStart);
  if (/\b(yesterday|last night)\b/.test(t)) return localDayKeyOf(todayStart - 86_400_000);
  for (let i = 0; i < 7; i++) {
    if (new RegExp(`\\b${WEEKDAY_KEYS[i]}\\b`).test(t)) {
      const offset = (new Date(nowMs).getDay() - i + 7) % 7;
      return localDayKeyOf(todayStart - offset * 86_400_000);
    }
  }
  return null;
}

/** How a stored lookup's day is spoken in its re-presentation: "from your Tuesday lookup". */
export function historyDayPhrase(atMs: number, nowMs: number): string {
  const dayDiff = Math.round((startOfLocalDay(nowMs) - startOfLocalDay(atMs)) / 86_400_000);
  if (dayDiff <= 0) return 'from a lookup earlier today';
  if (dayDiff === 1) return "from yesterday's lookup";
  return `from your ${WEEKDAY_NAMES[new Date(atMs).getDay()]} lookup`;
}

// ------------------------------------------------------------ reference detection + matching

const HISTORY_REFERENCE_RES: readonly RegExp[] = [
  /\bwhat was (that|the|it)\b/i,
  /\bwhat(?:'s| is) (?:that|the)\b[^.?!]{0,48}\bcalled\b/i,
  /\byou (?:told|found|showed) me\b/i,
  /\b(?:that|the)\b[^.?!]{0,48}\bfrom (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|yesterday|today)\b/i,
  /\bfrom (?:monday|tuesday|wednesday|thursday|friday|saturday|sunday|yesterday)\b/i,
];

/**
 * True when the question POINTS BACK at an earlier lookup
 * rather than asking something new — "that taco place from
 * Tuesday", "what was that place you told me about called".
 * Detection only opens the store; findHistoryMatch still has
 * to find the entry, and a miss leaves the question on its
 * ordinary path, untouched.
 */
export function isHistoryReferenceQuestion(q: string): boolean {
  const t = q.trim();
  if (!t) return false;
  return HISTORY_REFERENCE_RES.some(re => re.test(t));
}

const HISTORY_STOPWORDS = new Set([
  'what', 'was', 'that', 'the', 'place', 'from', 'you', 'told', 'found', 'showed', 'about',
  'called', 'whats', 'with', 'near', 'there', 'this', 'and', 'for', 'monday', 'tuesday',
  'wednesday', 'thursday', 'friday', 'saturday', 'sunday', 'yesterday', 'today', 'last',
  'night', 'earlier', 'lookup', 'remind', 'name', 'one', 'spot', 'again', 'tell', 'does',
  'did', 'get', 'got', 'went', 'were', 'been', 'have', 'has', 'had', 'its', 'it', 'called',
  'thing', 'stuff', 'good', 'some', 'any', 'are', 'can', 'could', 'where', 'when', 'who',
]);

/** The content words a reference question carries — the words a stored lookup is matched on. */
export function historyKeywordsOf(q: string): string[] {
  const words = q
    .toLowerCase()
    .replace(/[^a-z0-9' ]+/g, ' ')
    .split(/\s+/)
    .map(w => w.replace(/'s$/, ''))
    .filter(w => w.length >= 3 && !HISTORY_STOPWORDS.has(w));
  return [...new Set(words)];
}

function keywordHits(haystack: string, keywords: string[]): number {
  let hits = 0;
  for (const kw of keywords) {
    if (haystack.includes(kw) || (kw.endsWith('s') && haystack.includes(kw.slice(0, -1)))) hits += 1;
  }
  return hits;
}

/**
 * Find the stored lookup a reference question means. A named
 * day bounds the pool to that day (a miss there is a miss —
 * another day's lookup is not the one he named); content
 * words score the pool (the entry's subject, its question,
 * and its lead are all fair game — "taco" lives in the
 * question he asked Tuesday, not in the place's name). A
 * day-reference with no content words takes the day's newest
 * entry. Newest wins ties.
 */
export function findHistoryMatch(
  entries: readonly LookupHistoryEntry[],
  q: string,
  nowMs: number,
): LookupHistoryEntry | null {
  if (entries.length === 0) return null;
  const dayKey = referencedDayKey(q, nowMs);
  let pool = [...entries];
  if (dayKey) {
    pool = pool.filter(e => localDayKeyOf(e.atMs) === dayKey);
    if (pool.length === 0) return null;
  }
  const keywords = historyKeywordsOf(q);
  if (keywords.length === 0) return dayKey ? (pool[0] ?? null) : null;
  let best: LookupHistoryEntry | null = null;
  let bestHits = 0;
  for (const entry of pool) {
    const hay = `${entry.subjectName} ${entry.question} ${entry.lead}`.toLowerCase();
    const hits = keywordHits(hay, keywords);
    if (hits > bestHits) {
      best = entry;
      bestHits = hits;
    }
  }
  return bestHits > 0 ? best : null;
}
