-- Auth owns credentials. The editorial angle never grants privileges.
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text check (char_length(display_name) between 1 and 100),
  preferred_role text not null default 'CEO' check (preferred_role in ('CEO', 'DSI')),
  created_at timestamptz not null default now()
);

create function public.signal_init_profile() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end;
$$;
revoke all on function public.signal_init_profile() from public, anon, authenticated;
create trigger signal_user_created after insert on auth.users
  for each row execute function public.signal_init_profile();

insert into public.profiles (id) select id from auth.users on conflict do nothing;

create table public.sources (
  publisher text primary key check (btrim(publisher) <> ''),
  feed_url text unique check (feed_url ~ '^https://[^[:space:]]+$'),
  enabled boolean not null default false,
  check (not enabled or feed_url is not null)
);

create table public.articles (
  id text primary key check (id ~ '^[A-Za-z0-9_-]+$'),
  publisher text not null references public.sources(publisher) on update cascade,
  url text not null check (url ~ '^https://[^[:space:]]+$'),
  topic text not null check (topic in ('ai', 'models', 'cloud', 'cyber')),
  published_on date not null,
  created_at timestamptz not null default now()
);
create unique index articles_url_key on public.articles (rtrim(url, '/'));
create index articles_by_date on public.articles (published_on desc, id);
create index articles_by_topic on public.articles (topic, published_on desc);
create index articles_by_source on public.articles (publisher, published_on desc);

-- One current rendition per article, including the original manually written cards.
create table public.ai_analysis (
  article_id text primary key references public.articles(id) on delete cascade,
  title text not null check (btrim(title) <> ''),
  summary text not null check (btrim(summary) <> ''),
  impact_ceo text not null check (btrim(impact_ceo) <> ''),
  impact_dsi text not null check (btrim(impact_dsi) <> ''),
  generated boolean not null default true,
  model text,
  reviewed boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.likes (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  article_id text not null references public.articles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, article_id)
);
create index likes_by_article on public.likes (article_id);
create index likes_by_user_date on public.likes (user_id, created_at desc);

create table public.bookmarks (
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  article_id text not null references public.articles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, article_id)
);
create index bookmarks_by_article on public.bookmarks (article_id);
create index bookmarks_by_user_date on public.bookmarks (user_id, created_at desc);

alter table public.sources enable row level security;
alter table public.articles enable row level security;
alter table public.ai_analysis enable row level security;
alter table public.profiles enable row level security;
alter table public.likes enable row level security;
alter table public.bookmarks enable row level security;

revoke all on public.sources, public.articles, public.ai_analysis,
  public.profiles, public.likes, public.bookmarks from public, anon, authenticated;
grant select on public.sources, public.articles, public.ai_analysis to anon, authenticated;
grant select on public.profiles, public.likes, public.bookmarks to authenticated;
grant update (display_name, preferred_role) on public.profiles to authenticated;
grant insert (article_id), delete on public.likes, public.bookmarks to authenticated;
grant select, insert, update, delete on public.sources, public.articles, public.ai_analysis,
  public.profiles, public.likes, public.bookmarks to service_role;

-- The existing "À relire" tab is public. Only a trusted backend may edit or approve.
create policy read_sources on public.sources for select to anon, authenticated using (true);
create policy read_articles on public.articles for select to anon, authenticated using (true);
create policy read_analysis on public.ai_analysis for select to anon, authenticated using (true);
create policy own_profile on public.profiles for select to authenticated
  using (id = (select auth.uid()));
create policy edit_profile on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
create policy own_likes on public.likes for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy own_bookmarks on public.bookmarks for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create view public.signal_feed with (security_invoker = true) as
select a.id, a.publisher, a.url, a.topic, a.published_on as date,
       s.title, s.summary, s.impact_ceo as "CEO", s.impact_dsi as "DSI",
       s.generated, s.reviewed, (s.generated and not s.reviewed) as pending
from public.articles a join public.ai_analysis s on s.article_id = a.id;
revoke all on public.signal_feed from public, anon, authenticated;
grant select on public.signal_feed to anon, authenticated, service_role;
