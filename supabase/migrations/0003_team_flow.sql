-- =====================================================================
-- HuntX 0003
--   * team approval (new 'pending' team status)
--   * a separate clue set + order per team (team_clues)
--   * photo AND video tasks (clues.capture_mode, photo_submissions.media_kind)
--   * protected clue view (server-counted reveals, "burned" clues)
--   * live team locations for the admin campus map (team_live_locations)
-- Safe to run more than once.
-- =====================================================================

-- ---------- team approval ----------
alter type public.team_status add value if not exists 'pending';

-- ---------- per-team clue sets ----------
create table if not exists public.team_clues (
  team_id     uuid not null references public.teams(id) on delete cascade,
  clue_id     uuid not null references public.clues(id) on delete cascade,
  position    integer not null check (position >= 1),
  created_at  timestamptz not null default now(),
  primary key (team_id, clue_id)
);
create index if not exists team_clues_team_idx on public.team_clues (team_id, position);
alter table public.team_clues enable row level security;
drop policy if exists team_clues_admin on public.team_clues;
create policy team_clues_admin on public.team_clues for select to authenticated using (public.is_admin());

-- ---------- photo / video tasks ----------
alter table public.clues add column if not exists capture_mode text not null default 'photo';
do $$ begin
  alter table public.clues add constraint clues_capture_mode_check check (capture_mode in ('photo', 'video', 'both'));
exception when duplicate_object then null; end $$;

alter table public.photo_submissions add column if not exists media_kind text not null default 'photo';
alter table public.photo_submissions add column if not exists duration_s double precision;
do $$ begin
  alter table public.photo_submissions add constraint photo_submissions_media_kind_check check (media_kind in ('photo', 'video'));
exception when duplicate_object then null; end $$;

-- one live submission per team + clue + kind (a "both" clue has one photo and one video)
drop index if exists public.submissions_one_live;
create unique index if not exists submissions_one_live_kind
  on public.photo_submissions (team_id, clue_id, media_kind) where status in ('pending', 'approved', 'flagged');

alter table public.scoring_records drop constraint if exists scoring_records_kind_check;
alter table public.scoring_records add constraint scoring_records_kind_check check (kind in (
  'photo', 'video', 'location', 'hint', 'late', 'tab_switch', 'bonus', 'deduction', 'completion', 'adjustment'));
drop index if exists public.scoring_once;
create unique index if not exists scoring_once
  on public.scoring_records (team_id, clue_id, kind)
  where kind in ('photo', 'video', 'location', 'hint', 'late') and clue_id is not null;

update storage.buckets
   set file_size_limit = 52428800,
       allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm', 'video/quicktime']
 where id = 'submissions';

-- ---------- protected clue view ----------
alter table public.team_progress add column if not exists reveal_count integer not null default 0;
alter table public.team_progress add column if not exists burned_at timestamptz;
alter table public.team_progress add column if not exists burned_reason text;

alter table public.anti_cheat_events drop constraint if exists anti_cheat_events_type_check;
alter table public.anti_cheat_events add constraint anti_cheat_events_type_check check (type in (
  'tab_hidden', 'tab_visible', 'window_blur', 'window_focus',
  'fullscreen_exit', 'fullscreen_enter', 'page_unload', 'page_reload', 'suspicious_submission',
  'clue_reveal', 'clue_burned', 'screenshot_attempt', 'location_denied', 'left_campus'));

-- ---------- live locations ----------
create table if not exists public.team_live_locations (
  team_id         uuid primary key references public.teams(id) on delete cascade,
  event_id        uuid not null references public.events(id) on delete cascade,
  lat             double precision not null,
  lng             double precision not null,
  accuracy        double precision,
  speed           double precision,
  heading         double precision,
  outside_campus  boolean not null default false,
  updated_at      timestamptz not null default now()
);
create index if not exists live_loc_event_idx on public.team_live_locations (event_id);
alter table public.team_live_locations enable row level security;
drop policy if exists live_loc_admin on public.team_live_locations;
create policy live_loc_admin on public.team_live_locations for select to authenticated using (public.is_admin());

do $$ begin
  alter publication supabase_realtime add table public.team_live_locations;
exception when duplicate_object then null; end $$;

grant all privileges on public.team_clues, public.team_live_locations to service_role;
grant select on public.team_clues, public.team_live_locations to authenticated;
