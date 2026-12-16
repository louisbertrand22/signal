-- Only source-provided timestamps go here. Dates without a time stay day-only.
alter table public.articles add column if not exists published_at timestamptz;
alter table public.articles drop constraint if exists articles_topic_check;
alter table public.articles add constraint articles_topic_check
  check (topic in ('ai', 'models', 'cloud', 'cyber', 'tech'));

alter table public.ai_analysis
  add column if not exists meaning text,
  add column if not exists impact_board text,
  add column if not exists ai_checked boolean not null default false;

insert into public.sources (publisher, feed_url, enabled) values
  ('Cloudflare', 'https://blog.cloudflare.com/rss/', true),
  ('NVIDIA', 'https://blogs.nvidia.com/feed/', true),
  ('Ars Technica', 'https://feeds.arstechnica.com/arstechnica/index', true)
on conflict (publisher) do nothing;

create or replace view public.signal_feed with (security_invoker = true) as
select a.id, a.publisher, a.url, a.topic, a.published_on as date,
       s.title, s.summary, s.impact_ceo as "CEO", s.impact_dsi as "DSI",
       s.generated, s.reviewed, (s.generated and not s.reviewed and not s.ai_checked) as pending,
       a.published_at, s.meaning, s.impact_board as board, s.ai_checked
from public.articles a join public.ai_analysis s on s.article_id = a.id;

-- Subscribe to public editorial changes only. Some local databases have no Realtime.
do $$
begin
  if exists (select from pg_publication where pubname = 'supabase_realtime' and not puballtables)
     and not exists (select from pg_publication_tables where pubname = 'supabase_realtime'
                     and schemaname = 'public' and tablename = 'ai_analysis') then
    alter publication supabase_realtime add table public.ai_analysis;
  end if;
end $$;
