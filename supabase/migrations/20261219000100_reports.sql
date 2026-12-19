-- Only the message is supplied by the reader. No account or device identifier is recorded.
create table public.signal_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  message text not null check (char_length(message) between 1 and 2000 and message ~ '[^[:space:]]')
);

-- Resolve the current account server-side. Never trust user-editable profile fields.
create function public.signal_is_report_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from auth.users u
    join auth.identities i on i.user_id = u.id and i.provider = 'azure'
    where u.id = auth.uid() and u.email_confirmed_at is not null
      and lower(u.email) in ('joe.bejjani@epita.fr', 'louis.bertrand@epita.fr')
      and lower(i.identity_data->>'email') = lower(u.email)
  )
$$;
revoke all on function public.signal_is_report_admin() from public, anon, authenticated;
grant execute on function public.signal_is_report_admin() to authenticated;

alter table public.signal_reports enable row level security;
revoke all on public.signal_reports from public, anon, authenticated;
grant insert (message) on public.signal_reports to anon, authenticated;
grant select on public.signal_reports to authenticated;
create policy submit_report on public.signal_reports
  for insert to anon, authenticated with check (true);
create policy read_reports on public.signal_reports
  for select to authenticated using ((select public.signal_is_report_admin()));

notify pgrst, 'reload schema';
