-- Only expose totals. Individual reactions stay behind the owner's RLS policy.
create or replace function public.signal_like_counts()
returns table (article_id text, like_count bigint)
language sql stable security definer set search_path = ''
as $$
  select coalesce(s.grouped_into, l.article_id), count(distinct l.user_id)
  from public.likes l
  join public.ai_analysis s on s.article_id = l.article_id
  group by 1
$$;
revoke all on function public.signal_like_counts() from public;
grant execute on function public.signal_like_counts() to anon, authenticated;
notify pgrst, 'reload schema';
