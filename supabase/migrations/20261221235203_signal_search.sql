-- Search the public feed without transferring unrelated articles to each reader.
create or replace function public.signal_search(
  search_text text,
  search_topic text default 'all',
  search_rank_likes boolean default false,
  search_offset integer default 0
)
returns jsonb
language sql stable security invoker set search_path = ''
as $$
  with terms as (
    select term
    from pg_catalog.regexp_split_to_table(
      pg_catalog.regexp_replace(lower(normalize(coalesce(search_text, ''), NFD)),
        U&'[\0300-\036f\1ab0-\1aff\1dc0-\1dff\20d0-\20ff\fe20-\fe2f]', '', 'g'), '\s+'
    ) as term
    where term <> ''
  ), candidates as (
    select f as article,
      case when f.generated and not f.reviewed
             and f.brief->>'origin' in ('archive', 'ai') and coalesce(f.brief->>'titre', '') <> ''
             and (f.brief->>'origin' = 'archive' or not f.ai_checked)
        then f.brief->>'titre'
        when f.generated and not f.reviewed and not f.ai_checked
        then coalesce(nullif(f.source_title, ''), 'Lire la source · ' || f.publisher)
        else f.title end as displayed_title,
      case when f.generated and not f.reviewed and f.brief->>'origin' = 'archive'
             and coalesce(f.brief->>'titre', '') <> ''
        then f.brief->>'faits'
        when f.generated and not f.reviewed and not f.ai_checked then null
        else f.summary end as displayed_summary,
      case when f.generated and not f.reviewed and f.brief->>'origin' = 'archive'
             and coalesce(f.brief->>'titre', '') <> '' then f.brief->>'valeur'
        when f.generated and not f.reviewed and not f.ai_checked then null
        else f.meaning end as displayed_meaning,
      case when f.generated and not f.reviewed and
        (not f.ai_checked or (f.brief->>'origin' = 'archive' and coalesce(f.brief->>'titre', '') <> ''))
        then null else concat_ws(' ', f."CEO", f.board, f."DSI") end as recommendations,
      coalesce(v.like_count, 0) as vote_count
    from public.signal_feed f
    left join public.signal_like_counts() v
      on v.article_id = f.id and (search_rank_likes or search_topic = 'popular')
    where char_length(search_text) between 1 and 200
      and search_offset >= 0
      and exists (select 1 from terms)
      and (f.grouped_into is null or not exists (
        select 1 from public.signal_feed parent where parent.id = f.grouped_into))
      and (search_topic = 'all' or search_topic = f.topic
        or (search_topic = 'ai' and f.topic = 'models')
        or (search_topic = 'popular' and v.like_count > 0))
  ), documents as (
    select article, vote_count,
      pg_catalog.regexp_replace(lower(normalize(coalesce(displayed_title, ''), NFD)),
        U&'[\0300-\036f\1ab0-\1aff\1dc0-\1dff\20d0-\20ff\fe20-\fe2f]', '', 'g') as title_text,
      pg_catalog.regexp_replace(lower(normalize(concat_ws(' ', displayed_title, (article).source_title,
        displayed_summary, (article).publisher, displayed_meaning, recommendations,
        case (article).topic when 'ai' then 'IA' when 'models' then 'Modèles IA'
          when 'cloud' then 'Cloud' when 'cyber' then 'Cybersécurité' when 'tech' then 'Tech' end,
        (article).brief->>'faits', (article).brief->>'analyse', (article).brief->>'messages',
        (article).brief->>'synthese', (article).brief->>'entreprise', (article).brief->>'secteur',
        (article).brief->>'objectifs', (article).brief->>'technologie', (article).brief->>'valeur',
        (article).brief->>'si', (article).brief->>'metiers', (article).brief->>'historique',
        (article).brief->>'strategie', (article).brief->>'critique',
        (select string_agg(source->>'publisher', ' ')
          from jsonb_array_elements(case when jsonb_typeof((article).coverage->'sources') = 'array'
            then (article).coverage->'sources' else '[]'::jsonb end) source)), NFD)),
        U&'[\0300-\036f\1ab0-\1aff\1dc0-\1dff\20d0-\20ff\fe20-\fe2f]', '', 'g') as search_document
    from candidates
  ), matches as (
    select article, vote_count,
      (select count(*) from terms where strpos(title_text, term) > 0) as title_hits
    from documents
    where not exists (select 1 from terms where strpos(search_document, term) = 0)
  ), page as (
    select * from matches
    order by title_hits desc, vote_count desc, (article).date desc, (article).importance desc,
      (article).published_at desc nulls last, (article).id asc
    offset greatest(search_offset, 0) limit 20
  ), result_count as (select count(*) as total from matches)
  select jsonb_build_object(
      'rows', coalesce((select jsonb_agg(to_jsonb(article) order by title_hits desc, vote_count desc,
        (article).date desc, (article).importance desc, (article).published_at desc nulls last, (article).id asc)
        from page), '[]'::jsonb),
      'total', total,
      'next', case when search_offset >= 0 and search_offset::bigint + 20 < total
        then search_offset::bigint + 20 else null end)
    from result_count;
$$;

revoke all on function public.signal_search(text, text, boolean, integer) from public;
grant execute on function public.signal_search(text, text, boolean, integer) to anon, authenticated;
notify pgrst, 'reload schema';
