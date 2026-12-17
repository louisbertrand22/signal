-- Only checked analysis or attributed source material is written to brief.
-- The old summary and the dossier have independent review paths.
alter table public.ai_analysis
  add column if not exists brief jsonb check (jsonb_typeof(brief) = 'object'),
  add column if not exists image_url text check (image_url like 'https://%');


alter table public.ai_analysis
  add column if not exists coverage jsonb,
  add column if not exists importance int not null default 0,
  add column if not exists grouped_into text references public.articles(id) on delete set null;

create table if not exists public.signal_watch (
  publisher text primary key references public.sources(publisher) on delete cascade,
  checked_at timestamptz not null default now(),
  report jsonb not null
);
alter table public.signal_watch enable row level security;
revoke all on public.signal_watch from public, anon, authenticated;
grant select on public.signal_watch to anon, authenticated;
drop policy if exists read_watch on public.signal_watch;
create policy read_watch on public.signal_watch for select to anon, authenticated
  using (exists (select 1 from public.sources s where s.publisher = signal_watch.publisher and s.enabled));

create or replace view public.signal_feed with (security_invoker = true) as
select a.id, a.publisher, a.url, a.topic, a.published_on as date,
       case when status.pending then coalesce(s.source_title, 'Lire la source · ' || a.publisher)
            else s.title end as title,
       case when not status.pending then s.summary end as summary,
       case when not status.pending then s.impact_ceo end as "CEO",
       case when not status.pending then s.impact_dsi end as "DSI",
       s.generated, s.reviewed, status.pending, a.published_at,
       case when not status.pending then s.meaning end as meaning,
       case when not status.pending then s.impact_board end as board,
       s.ai_checked, s.source_title, s.brief, s.image_url, s.coverage, s.importance, s.grouped_into
from public.articles a join public.ai_analysis s on s.article_id = a.id
cross join lateral (select s.generated and not s.reviewed and not s.ai_checked as pending) status;
notify pgrst, 'reload schema';
