-- Cultural Winner Rewards: one scratch-card voucher per winner.
-- Winners find theirs with name + phone; organisers manage them from
-- /rewards/admin. Only the server (service role) reads or writes this table.

create table if not exists public.reward_vouchers (
  id uuid primary key default gen_random_uuid(),
  winner_name text not null check (char_length(winner_name) between 1 and 120),
  -- digits only, last 10 digits of an Indian number (see normalisePhone in the app)
  phone text not null check (phone ~ '^[0-9]{10}$'),
  competition text not null default '' check (char_length(competition) <= 120),
  position smallint check (position between 1 and 3),
  reward text not null check (char_length(reward) between 1 and 500),
  note text check (char_length(note) <= 500),
  code text not null unique,
  revealed_at timestamptz,        -- first time the winner scratched the card
  claimed_at timestamptz,         -- organiser handed the reward over
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists reward_vouchers_phone_idx on public.reward_vouchers (phone);

alter table public.reward_vouchers enable row level security;
-- no policies: browsers can never read it directly; the app's server does.

grant all privileges on public.reward_vouchers to service_role;
