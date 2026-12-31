// Telling-moment telemetry (Dec 31, 2026 — Erik: collect
// coordinates at the actual time of telling any single story).
//
// One 'story_telling' event at sound START and one at settle
// END, both engines (freeform tour.ts, route routePlayback.ts),
// so a drive review can answer "where was the listener when
// this story actually began/ended, and where was the place
// relative to them then" — not at commit time (story_played,
// which can precede sound by the whole queue wait) and not
// only at settle (story_playback, freeform-only).
//
// Privacy (minimal/on-device doctrine): the listener's absolute
// coordinates ride the analytics_events lat/lng COLUMNS that
// backend.emitEvent already stamps on every event — same table,
// same retention, no new store. They are deliberately NOT
// payload keys: analytics_recent_events is world-readable and
// its allowlist structurally excludes listener lat/lng. The
// payload carries only relative geometry (distance / bearing
// offset / heading / speed) plus the PUBLIC place coordinates,
// exactly the Area G tell-geometry posture.

import { bearingDegrees, calculateDistance, headingDelta } from '../utils/geo';

export interface TellingListener {
  lat: number;
  lng: number;
  headingDeg: number | null;
  speedMps: number | null;
}

export interface TellingArgs {
  phase: 'start' | 'end';
  mode: 'freeform' | 'route';
  subject: string | null;
  topic: string | null;
  angle: string | null;
  storyId: string | null;
  listener: TellingListener | null;
  anchor: { lat: number; lng: number } | null;
  completed?: boolean | null;
  soundedMs?: number | null;
}

export function tellingPayload(a: TellingArgs): Record<string, unknown> {
  const { listener, anchor } = a;
  return {
    phase: a.phase,
    mode: a.mode,
    subject: a.subject,
    topic: a.topic,
    angle: a.angle,
    story_id: a.storyId,
    subject_lat: anchor?.lat ?? null,
    subject_lng: anchor?.lng ?? null,
    distance_m:
      listener && anchor
        ? Math.round(calculateDistance(listener.lat, listener.lng, anchor.lat, anchor.lng))
        : null,
    bearing_offset_deg:
      listener && anchor && listener.headingDeg !== null
        ? Math.round(headingDelta(listener.headingDeg, bearingDegrees(listener, anchor)))
        : null,
    heading_deg:
      listener && listener.headingDeg !== null ? Math.round(listener.headingDeg) : null,
    speed_mps:
      listener && listener.speedMps !== null
        ? Math.round(listener.speedMps * 10) / 10
        : null,
    completed: a.completed ?? null,
    sounded_ms: a.soundedMs != null ? Math.round(a.soundedMs) : null,
  };
}
