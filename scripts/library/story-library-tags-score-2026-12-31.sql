-- Miles story_library tags + compellingness score (Erik approved Dec 31, 2026).
-- Intrinsic story quality only; distance/heading/heard stay serve-time context.
alter table public.story_library
  add column if not exists tags text[] not null default '{}'::text[],
  add column if not exists compelling_score double precision,
  add column if not exists compelling_score_version text;

create index if not exists story_library_tags_gin_idx
  on public.story_library using gin (tags);
create index if not exists story_library_compelling_score_idx
  on public.story_library (compelling_score desc nulls last);

-- Async generated-story write-back: text rows land first
-- (audio_path = ''), audio attaches on synth. Anon may update
-- only the attach columns, and only on text-only rows.
grant update (audio_path, tags, compelling_score, compelling_score_version)
  on public.story_library to anon, authenticated;
drop policy if exists update_story_library_audio_attach on public.story_library;
create policy update_story_library_audio_attach
  on public.story_library for update to anon, authenticated
  using (audio_path = '')
  with check (audio_path <> '');
