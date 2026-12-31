/*
  # Analytics recent events — episode + error-class allowlist (Dec 13, 2026)

  Follow-up to 20261027090000. The Dec 13 build instruments two paths
  that were invisible in this view: the route-episode path
  (route_episode_create / notify_tap / subscribe / load / preload /
  forget / recovery, route_saved_destination) and generation failure
  classification (generation_attempt / synthesis_attempt). Nine keys
  join the allowlist:

    episode_id   route-render episode uuid (not a secret; the deep
                 link carries it)
    outcome      per-event outcome word (created/loaded/gone/...)
    state        episode state at the event (ready/rendering/...)
    pieces       tissue piece count on create
    done         preload pieces completed
    total        preload pieces attempted
    failed       preload pieces failed
    error_class  generation/synthesis failure class (leaked-key,
                 quota, timeout, ...) — class only, never message
    http_status  upstream HTTP status when there is one

  'source' and 'reason' were already allowlisted. HARD EXCLUSIONS
  unchanged: listener absolute lat/lng absent, route_breadcrumb
  excluded entirely, same columns/window/grants.

  Reverse: re-apply the 20261027090000 view body.
*/

CREATE OR REPLACE VIEW public.analytics_recent_events AS
SELECT
  e.id,
  e.created_at,
  e.event_type,
  e.movement_mode,
  COALESCE((
    SELECT jsonb_object_agg(k.key, v.val)
    FROM (VALUES
      -- Provenance / grouping (Oct 26 instrumentation)
      ('tour_id'),
      ('build_id'),
      -- Which model / lane / source produced the event, and rollup keys
      ('model'),
      ('source'),
      ('lane'),
      ('kind'),
      -- Place name (already public via analytics_topic_rollup)
      ('topic'),
      -- Timings (seconds, as recorded by story_timing / question_timing)
      ('fetchTextS'),
      ('synthS'),
      ('gapS'),
      ('cacheHit'),
      -- Playback settle truth (opener_spoken / question_playback /
      -- story_playback)
      ('voice'),
      ('engine'),
      ('sounded'),
      ('completed'),
      ('attempts'),
      ('ms_from_tour_start'),
      ('sounded_ms'),
      -- Opener start edge + Puck opener identity
      ('ms_to_first_sound'),
      ('opener_id'),
      ('length_class'),
      ('segment'),
      -- Q&A lock release (question_lock_released)
      ('reason'),
      -- Pipeline diagnostics (pipeline_diag; also extended onto
      -- audio_blocked / quota_tripped)
      ('stage'),
      ('message'),
      -- Tell geometry (Area G): correlation + RELATIVE geometry only.
      -- subject_lat/subject_lng are the PUBLIC place coordinates;
      -- distance/bearing/speed/heading describe the listener only in
      -- relation to that subject. The listener's own absolute
      -- coordinates are NOT keys here and remain structurally absent.
      ('story_id'),
      ('subject_lat'),
      ('subject_lng'),
      ('distance_m'),
      ('bearing_offset_deg'),
      ('speed_mps'),
      ('heading_deg'),
      ('queue_depth'),
      ('time_in_queue_s'),
      ('told_late'),
      ('horizon_s'),
      ('prediction_error_m'),
      ('center_offset_m'),
      -- Route-episode path + generation error class (Dec 13, 2026)
      ('episode_id'),
      ('outcome'),
      ('state'),
      ('pieces'),
      ('done'),
      ('total'),
      ('failed'),
      ('error_class'),
      ('http_status'),
      -- Telling-moment geometry (Dec 31, 2026): story_telling
      -- start/end phase + story identity. Listener absolute
      -- lat/lng remain excluded (sealed columns only).
      ('phase'),
      ('subject'),
      ('angle')
    ) AS k(key)
    CROSS JOIN LATERAL (
      SELECT coalesce(e.event_data, '{}'::jsonb) -> k.key AS val
    ) AS v
    WHERE v.val IS NOT NULL AND v.val <> 'null'::jsonb
  ), '{}'::jsonb) AS data
FROM public.analytics_events e
WHERE e.created_at > now() - interval '72 hours'
  -- Breadcrumbs are sealed-only forensic material (Area G): the route
  -- shape itself never enters the readable surface.
  AND e.event_type <> 'route_breadcrumb';

-- World-readable by design, like the rollups: safe by construction.
-- Deliberately NO access to analytics_events itself is granted here.
GRANT SELECT ON public.analytics_recent_events TO anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES
  ON public.analytics_recent_events FROM anon, authenticated;
