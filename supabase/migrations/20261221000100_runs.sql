-- One row per successful collection, whichever machine ran it. Backend only.
create table if not exists public.signal_runs (
  id bigint generated always as identity primary key,
  completed_at timestamptz not null default now()
);
create index if not exists signal_runs_by_date on public.signal_runs (completed_at desc);
alter table public.signal_runs enable row level security;
revoke all on public.signal_runs from public, anon, authenticated;
