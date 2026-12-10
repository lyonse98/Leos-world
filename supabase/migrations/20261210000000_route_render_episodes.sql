-- ============================================================
-- Miles route background render — schema paste (Dec 10, 2026)
-- Run ONCE in the Supabase SQL editor for the Miles project
-- (yejpouwceyxgjptsemtg), the same place as the swap pastes.
--
-- ONE THING TO FILL IN FIRST: replace <ANON_KEY> near the
-- bottom with the project's anon (public) key — Supabase
-- dashboard → Project Settings → API Keys → anon public.
-- It is the same public key already in the app bundle; the
-- cron sweeper uses it to call the route-render function.
--
-- What this creates:
--   route_render_episodes     one durable row per route episode
--   route_push_subscriptions  Web Push subscriptions per device
--   route_render_secrets      VAPID keys (server-only)
--   a pg_cron job every minute that sweeps stuck renders,
--   finalizes past-deadline color, and expires episodes
--   after their 7-day lifetime.
-- All three tables are service-role only (RLS on, no anon
-- policies): the app reaches them only through the function.
-- ============================================================

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.route_render_episodes (
  id uuid primary key default gen_random_uuid(),
  device_key text not null,
  destination_name text not null default '',
  state text not null default 'rendering'
    check (state in ('rendering', 'ready', 'failed')),
  plan jsonb not null,
  manifest jsonb,
  meta jsonb,
  pieces jsonb not null default '[]'::jsonb,
  color_pending boolean not null default false,
  color_deadline timestamptz,
  push_sent boolean not null default false,
  driven_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

create index if not exists route_render_episodes_device_idx
  on public.route_render_episodes (device_key, created_at desc);
create index if not exists route_render_episodes_state_idx
  on public.route_render_episodes (state, updated_at);

create table if not exists public.route_push_subscriptions (
  endpoint text primary key,
  device_key text not null,
  p256dh text not null,
  auth text not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists route_push_subscriptions_device_idx
  on public.route_push_subscriptions (device_key) where active;

create table if not exists public.route_render_secrets (
  name text primary key,
  value text not null,
  created_at timestamptz not null default now()
);

alter table public.route_render_episodes enable row level security;
alter table public.route_push_subscriptions enable row level security;
alter table public.route_render_secrets enable row level security;
-- No anon policies on purpose: only the Edge Function's
-- service role touches these tables.

-- The sweeper: every minute, resume stuck renders, finalize
-- color past its deadline, expire old episodes. Idempotent —
-- safe to run this paste again; the schedule is replaced.
select cron.unschedule('route-render-sweep')
where exists (select 1 from cron.job where jobname = 'route-render-sweep');

select cron.schedule(
  'route-render-sweep',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://yejpouwceyxgjptsemtg.supabase.co/functions/v1/route-render',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'apikey', '<ANON_KEY>',
      'Authorization', 'Bearer <ANON_KEY>'
    ),
    body := '{"action":"sweep"}'::jsonb
  );
  $$
);

-- Verification: expect three table names and one cron job.
select table_name
from information_schema.tables
where table_schema = 'public'
  and table_name in (
    'route_render_episodes',
    'route_push_subscriptions',
    'route_render_secrets'
  )
order by table_name;

select jobname, schedule, active from cron.job where jobname = 'route-render-sweep';
