alter table public.signal_reports add column category text not null default 'problem'
  check (category in ('problem', 'suggestion'));
grant insert (category) on public.signal_reports to anon, authenticated;
notify pgrst, 'reload schema';
