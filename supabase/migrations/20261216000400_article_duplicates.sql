create table if not exists public.article_duplicates (
  source_url text primary key check (source_url ~ '^https://[^[:space:]]+$'),
  article_id text not null references public.articles(id) on delete cascade
);
create index if not exists article_duplicates_by_article on public.article_duplicates (article_id);
alter table public.article_duplicates enable row level security;
revoke all on public.article_duplicates from public, anon, authenticated;
