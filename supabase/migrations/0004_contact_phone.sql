-- HuntX 0004: contact numbers collected at registration
alter table public.teams add column if not exists contact_phone text;
alter table public.team_members add column if not exists phone text;
