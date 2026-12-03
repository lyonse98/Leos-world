// ---------------------------------------------------------------------------
// The Ask Miles QA log — quality monitoring for the lookup
// seat (Dec 2, 2026).
//
// Erik's directive, verbatim: "buiod machinery in place to
// record questions and answers rught now from uesers in QA to
// monitor wuality" — record questions and answers from users
// in QA to monitor quality.
//
// Every SETTLED lookup files one record: the question as
// asked, the answer's text as rendered (text is mandatory on
// every answer — Amendment 1 — so the record's answer_text
// always exists), and the seat's own account of how the answer
// was produced. The record is the review surface the scalar
// telemetry deliberately is not: §9 telemetry files paths and
// counts, never words; this log exists so a bad answer can be
// READ, not inferred.
//
// Posture, in the codebase's standing shapes:
//   - Fire-and-forget. The session hands the record to an
//     optional seam; the production seam stamps the device key
//     + session id and inserts through backend.ts's
//     insertLookupQaLogRow, which follows the
//     captureRouteEpisode posture exactly: the table is
//     created by Erik's SQL paste (lookup-qa-log-2026-12-02
//     .sql) on independent timing, a missing table is an
//     EXPECTED state, the insert simply does not land, and
//     nothing ever throws. Until the paste, the seat behaves
//     exactly as it did before this module existed.
//   - No coordinates, ever. The record carries the resolved
//     AREA label and the fence verdict — the seat's §7/§9
//     scalar posture — and the field lists below are pinned
//     by the harness so a coordinate (or a photo) can never
//     grow into the shape unnoticed.
//   - No photo data. A photo lookup records the identification
//     result as its subject (subject_name / place_key) and
//     nothing else about the image — photos are processed,
//     never stored, here as everywhere in the seat.
//   - Clarification-tolerant. The bounded interview's fields
//     (chip candidates, photo categories, or an explicit
//     clarification object, whichever shape the answer
//     carries) are read structurally and passed through, so
//     this module compiles and behaves against the seat with
//     or without the interview landed.
// ---------------------------------------------------------------------------

/** How the question arrived — the seat's three inputs (LookupInputKind's mirror). */
export type LookupQaInputKind = 'text' | 'voice' | 'photo';

/**
 * How the answer was produced — the log's outcome taxonomy,
 * mapped from the seat's paths by answerSourceForLookupPath:
 * the library speaking (condensed / existing audio), Places
 * grounding (a facts answer), a live composition, the fence's
 * deflection, the vision shrug, the asks-before-asserting
 * (confirm / chips / photo category round), the daily cap,
 * and the honest failure.
 */
export type LookupQaAnswerSource =
  | 'library-condensed'
  | 'library-audio'
  | 'places-live'
  | 'live'
  | 'deflection'
  | 'shrug'
  | 'confirm-pending'
  | 'clarify-chips'
  | 'clarify-photo'
  | 'capped'
  | 'failed';

/** One settled lookup, as the session builds it (identity is stamped by the logger seam). */
export interface LookupQaSessionRecord {
  question_text: string;
  input_kind: LookupQaInputKind;
  subject_name: string | null;
  place_key: string | null;
  answer_source: LookupQaAnswerSource;
  answer_text: string;
  facts_supplement_used: boolean;
  clarification: Record<string, unknown> | null;
  area_label: string | null;
  fence_verdict: string;
  client_latency_ms: number | null;
  followup_index: number;
}

/** The row as inserted: the session record plus its identity stamp. */
export interface LookupQaLogRow extends LookupQaSessionRecord {
  device_key: string;
  session_id: string;
}

/**
 * The pinned field lists (LK-28 asserts them exactly): a new
 * field joins the record only by joining this list, in the
 * open — and no coordinate or image field can ever be on it.
 * created_at / id are the table's own (DB-stamped) and are
 * deliberately absent: the app never sends them.
 */
export const LOOKUP_QA_SESSION_FIELDS: readonly string[] = [
  'question_text',
  'input_kind',
  'subject_name',
  'place_key',
  'answer_source',
  'answer_text',
  'facts_supplement_used',
  'clarification',
  'area_label',
  'fence_verdict',
  'client_latency_ms',
  'followup_index',
];

export const LOOKUP_QA_LOG_FIELDS: readonly string[] = [
  'device_key',
  'session_id',
  ...LOOKUP_QA_SESSION_FIELDS,
];

/**
 * The seat's path → the log's source. Takes the path as a
 * plain string so the interview's paths ('chips', 'clarify')
 * map correctly whether or not that build has landed; an
 * unrecognized path files as 'failed' rather than breaking
 * the taxonomy (a new seat outcome should extend this map —
 * and the DDL deliberately carries no CHECK on answer_source,
 * so an unmapped path degrades the label, never the row).
 */
export function answerSourceForLookupPath(path: string): LookupQaAnswerSource {
  switch (path) {
    case 'shelf-condensed':
      return 'library-condensed';
    case 'shelf-audio':
      return 'library-audio';
    case 'places':
      return 'places-live';
    case 'live':
      return 'live';
    case 'deflected':
      return 'deflection';
    case 'confirm':
      return 'confirm-pending';
    case 'chips':
      return 'clarify-chips';
    case 'clarify':
      return 'clarify-photo';
    case 'capped':
      return 'capped';
    default:
      return 'failed';
  }
}

/**
 * The walker's area as a label — neighborhood and city, or
 * whichever stands, or null. Area-level only: this is the
 * seat's resolved-area scalar, never a position.
 */
export function areaLabelFor(
  area: { neighborhood: string | null; city: string | null } | null,
): string | null {
  if (!area) return null;
  if (area.neighborhood && area.city) return `${area.neighborhood}, ${area.city}`;
  return area.neighborhood ?? area.city ?? null;
}

/**
 * The bounded interview's trace on an answer, read
 * structurally: an explicit clarification object wins; else
 * the chip candidates on offer (their place names — the
 * interview's LookupChipCandidate carries placeKey +
 * placeName; a bare `name` is also accepted so the reader
 * survives either dialect); else the photo categories on
 * offer. Null when no clarification stands behind the
 * answer. Written against the shapes, not the interview's
 * types, so it compiles on either side of that build landing.
 */
export function clarificationFromAnswer(answer: {
  clarification?: unknown;
  chipCandidates?: { name?: string; placeName?: string }[] | null;
  clarifyCategories?: string[] | null;
}): Record<string, unknown> | null {
  const direct = answer.clarification;
  if (direct && typeof direct === 'object' && !Array.isArray(direct)) {
    return direct as Record<string, unknown>;
  }
  if (Array.isArray(answer.chipCandidates) && answer.chipCandidates.length > 0) {
    return {
      kind: 'chips',
      offered: answer.chipCandidates
        .map(c => c.placeName ?? c.name ?? '')
        .filter(n => n.length > 0),
    };
  }
  if (Array.isArray(answer.clarifyCategories) && answer.clarifyCategories.length > 0) {
    return { kind: 'clarify', categories: [...answer.clarifyCategories] };
  }
  return null;
}

export interface LookupQaBuildArgs {
  questionText: string;
  inputKind: string;
  subjectName: string | null;
  placeKey: string | null;
  /** The seat's path for this settle ('shelf-condensed', 'live', 'confirm', …). */
  path: string;
  /** An explicit source where the path alone can't tell the story (the vision shrug files path 'failed'). */
  sourceOverride?: LookupQaAnswerSource | null;
  answerText: string;
  factsSupplementUsed: boolean;
  clarification: Record<string, unknown> | null;
  areaLabel: string | null;
  fenceVerdict: string;
  latencyMs: number | null;
  followupIndex: number;
}

/** Build one session record from a settled answer's facts. Pure — the harness pins it directly. */
export function buildLookupQaRecord(args: LookupQaBuildArgs): LookupQaSessionRecord {
  return {
    question_text: args.questionText,
    input_kind:
      args.inputKind === 'voice' || args.inputKind === 'photo' ? args.inputKind : 'text',
    subject_name: args.subjectName,
    place_key: args.placeKey,
    answer_source: args.sourceOverride ?? answerSourceForLookupPath(args.path),
    answer_text: args.answerText,
    facts_supplement_used: args.factsSupplementUsed,
    clarification: args.clarification,
    area_label: args.areaLabel,
    fence_verdict: args.fenceVerdict,
    client_latency_ms: args.latencyMs,
    followup_index: args.followupIndex,
  };
}

/**
 * The production seam's shape: stamp the record with the
 * device key (the rotating on-device key the heard ledger
 * uses) and the seat's session id, then hand the row to the
 * insert. Every failure — identity read, insert, anything —
 * is swallowed here AND at the insert: the log observes the
 * seat; it never delays, alters, or breaks an answer.
 */
export function createLookupQaLogger(deps: {
  sessionId: string;
  deviceKey: () => string;
  insert: (row: LookupQaLogRow) => void;
}): (record: LookupQaSessionRecord) => void {
  return (record) => {
    try {
      deps.insert({ ...record, device_key: deps.deviceKey(), session_id: deps.sessionId });
    } catch {
      /* quality logging is observation only — never a failure */
    }
  };
}
