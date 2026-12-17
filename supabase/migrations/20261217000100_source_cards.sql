alter table public.ai_analysis
  add column if not exists source_title text check (btrim(source_title) <> ''),
  alter column summary drop not null,
  alter column impact_ceo drop not null,
  alter column impact_dsi drop not null;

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
       s.ai_checked, s.source_title
from public.articles a join public.ai_analysis s on s.article_id = a.id
cross join lateral (select s.generated and not s.reviewed and not s.ai_checked as pending) status;
