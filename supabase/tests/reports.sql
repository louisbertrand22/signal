-- Run as postgres in an isolated test database after applying the reports migration.
begin;
insert into auth.users (id, email, email_confirmed_at) values
  ('00000000-0000-4000-8000-000000000001', 'joe.bejjani@epita.fr', now()),
  ('00000000-0000-4000-8000-000000000002', 'LOUIS.BERTRAND@epita.fr', now()),
  ('00000000-0000-4000-8000-000000000003', 'other@epita.fr', now());
insert into auth.identities(user_id, provider_id, provider, identity_data)
select id, id::text, 'azure', jsonb_build_object('email', lower(email), 'sub', id)
from auth.users where id::text like '00000000-0000-4000-8000-00000000000%';

set local role anon;
insert into public.signal_reports(message, category) values ('Guest report', 'suggestion');
do $$
begin
  begin
    insert into public.signal_reports(message, category) values ('Invalid', 'other');
    raise exception 'unknown category accepted';
  exception when check_violation then null;
  end;
  assert not has_table_privilege('public.signal_reports', 'select');
  assert not has_column_privilege('public.signal_reports', 'created_at', 'insert');
  assert not has_function_privilege('public.signal_is_report_admin()', 'execute');
  begin
    insert into public.signal_reports(message) values (E' \n ');
    raise exception 'blank message accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.signal_reports(message) values (repeat('x', 2001));
    raise exception 'oversize message accepted';
  exception when check_violation then null;
  end;
end $$;

set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000003';
insert into public.signal_reports(message) values ('Member report');
do $$
begin
  assert not public.signal_is_report_admin();
  assert not exists (select from public.signal_reports);
  assert not has_table_privilege('public.signal_reports', 'update');
  assert not has_table_privilege('public.signal_reports', 'delete');
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$ begin
  assert public.signal_is_report_admin();
  assert (select count(*) from public.signal_reports) = 2;
end $$;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000002';
do $$ begin
  assert public.signal_is_report_admin();
  assert (select count(*) from public.signal_reports) = 2;
end $$;
reset role;
update auth.users set email_confirmed_at = null where id = '00000000-0000-4000-8000-000000000002';
set local role authenticated;
do $$ begin assert not exists (select from public.signal_reports); end $$;
reset role;
delete from auth.identities where user_id = '00000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-4000-8000-000000000001';
do $$ begin assert not exists (select from public.signal_reports); end $$;
rollback;
