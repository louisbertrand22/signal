-- Run as postgres in a test database after all migrations.
begin;
insert into auth.users (id) values
  ('00000000-0000-4000-8000-000000000001'),
  ('00000000-0000-4000-8000-000000000002');
insert into public.articles (id, publisher, url, topic, published_on)
values ('signal-test', 'OpenAI', 'https://example.org/signal-test', 'models', current_date),
       ('signal-other', 'OpenAI', 'https://example.org/signal-other', 'models', current_date);
insert into public.ai_analysis (article_id, title, summary, impact_ceo, impact_dsi, grouped_into)
values ('signal-test', 'Test', 'Résumé', 'Direction', 'DSI', null),
       ('signal-other', 'Reprise', 'Résumé', 'Direction', 'DSI', 'signal-test');

set local role anon;
do $$
begin
  assert exists (select from public.signal_feed where id = 'signal-test' and pending);
  assert not has_table_privilege('public.bookmarks', 'select');
  assert not has_table_privilege('public.profiles', 'select');
  assert not has_table_privilege('public.likes', 'select');
  assert not exists (select from public.signal_like_counts() where article_id = 'signal-test');
  assert not has_table_privilege('public.articles', 'insert');
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
update public.profiles set preferred_role = 'DSI';
insert into public.likes (article_id) values ('signal-test');
insert into public.bookmarks (article_id) values ('signal-test');
insert into public.bookmarks (article_id) values ('signal-test') on conflict do nothing;
do $$
begin
  assert (select count(*) from public.profiles where preferred_role = 'DSI') = 1;
  assert (select count(*) from public.bookmarks) = 1;
  assert (select count(*) from public.likes) = 1;
  assert not has_column_privilege('public.ai_analysis', 'reviewed', 'update');
  assert not has_column_privilege('public.ai_analysis', 'ai_checked', 'update');
  assert not has_column_privilege('public.likes', 'user_id', 'insert');
  assert not has_column_privilege('public.bookmarks', 'user_id', 'insert');
end $$;

set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$
begin
  assert (select like_count from public.signal_like_counts() where article_id = 'signal-test') = 1;
  assert (select count(*) from public.profiles) = 1;
  assert (select preferred_role from public.profiles) = 'CEO';
  assert not exists (select from public.likes);
  assert not exists (select from public.bookmarks);
  delete from public.likes;
  assert not found;
  delete from public.bookmarks;
  assert not found;
end $$;
insert into public.likes (article_id) values ('signal-test'), ('signal-other');
set local role anon;
do $$
begin
  assert (select like_count from public.signal_like_counts() where article_id = 'signal-test') = 2;
  assert not exists (select from public.signal_like_counts() where article_id = 'signal-other');
end $$;
reset role;
update public.ai_analysis set ai_checked = true where article_id = 'signal-test';
do $$
begin
  assert exists (select from public.signal_feed where id = 'signal-test' and not pending and not reviewed);
end $$;
delete from auth.users where id = '00000000-0000-4000-8000-000000000001';
do $$
begin
  assert not exists (select from public.bookmarks where article_id = 'signal-test');
  assert (select like_count from public.signal_like_counts() where article_id = 'signal-test') = 1;
  assert (select count(*) from public.likes where article_id = 'signal-test') = 1;
  delete from public.articles where id = 'signal-test';
  assert not exists (select from public.likes where article_id = 'signal-test');
  assert not exists (select from public.ai_analysis where article_id = 'signal-test');
end $$;
rollback;
