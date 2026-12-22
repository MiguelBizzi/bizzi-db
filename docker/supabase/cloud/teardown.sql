-- Removes what seed.sql created in the database. The mock users and buckets stay: the platform
-- refuses SQL deletes in Storage, and the anonymous user has no name to match. Remove them in the
-- dashboard.
begin;

do $$
begin
  if to_regclass('public.bizzi_test_marker') is null then
    raise exception 'public.bizzi_test_marker is missing: this is not the seeded test project';
  end if;
end
$$;

drop function public.count_open_todos();
drop view public.todo_titles;
drop table public.todos;
drop table public.users;
drop table public.open_notes;
drop table public.big_events;
drop table public.bizzi_test_marker;

commit;
