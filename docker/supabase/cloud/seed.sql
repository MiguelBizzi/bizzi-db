-- Mock data for a throwaway Supabase project. Never run it on a project that holds real data.
begin;

-- The cloud tests refuse to run unless this row equals the project ref they were given. Put that
-- ref in place of YOUR-PROJECT-REF below; the check makes an unedited run fail and change nothing.
create table public.bizzi_test_marker (ref text primary key check (ref <> 'YOUR-PROJECT-REF'));
alter table public.bizzi_test_marker enable row level security;
insert into public.bizzi_test_marker values ('YOUR-PROJECT-REF');

create table public.users (
  id bigint generated always as identity primary key,
  email text not null unique,
  full_name text not null,
  role text not null default 'customer',
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.users enable row level security;
insert into public.users (email, full_name, role, metadata)
select 'user' || n || '@example.com', 'Mock User ' || n,
       case when n = 1 then 'admin' else 'customer' end, jsonb_build_object('n', n)
from generate_series(1, 25) n;

create table public.todos (
  id bigint generated always as identity primary key,
  user_id bigint not null references public.users (id) on delete cascade,
  title text not null,
  done boolean not null default false,
  tags text[] not null default '{}',
  due_on date
);
alter table public.todos enable row level security;
create policy "own rows" on public.todos for all to authenticated
  using (user_id = 1) with check (user_id = 1);
create policy "read finished" on public.todos for select to authenticated using (done);
insert into public.todos (user_id, title, done, tags, due_on)
select 1 + n % 25, 'Mock todo ' || n, n % 3 = 0, array['mock', 't' || n % 4],
       date '2026-01-01' + n
from generate_series(1, 200) n;

-- Deliberately without RLS: the overview must report it.
create table public.open_notes (id bigint generated always as identity primary key, body text);
insert into public.open_notes (body) values ('Mock note'), (''), (null);

-- Deliberately without security_invoker: the overview must report it.
create view public.todo_titles as select id, title from public.todos;

create table public.big_events (
  id bigint generated always as identity primary key,
  kind text not null,
  payload jsonb not null,
  created_at timestamptz not null
);
alter table public.big_events enable row level security;
insert into public.big_events (kind, payload, created_at)
select (array['click', 'view', 'buy'])[1 + n % 3], jsonb_build_object('n', n),
       timestamptz '2026-01-01' + n * interval '1 minute'
from generate_series(1, 50000) n;
create index big_events_kind_idx on public.big_events (kind);

create function public.count_open_todos() returns bigint language sql stable
  set search_path = '' as $$ select count(*) from public.todos where not done $$;

alter publication supabase_realtime add table public.todos;

-- Auth and Storage rows. The three files are uploaded in the dashboard: two to mock-public, one to mock-private.
insert into auth.users (instance_id, id, aud, role, email, email_confirmed_at, is_anonymous,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change, email_change_token_new)
select '00000000-0000-0000-0000-000000000000', gen_random_uuid(), 'authenticated', 'authenticated',
       email, case when email is null then null else now() end, email is null, '{}', '{}', now(), now(),
       '', '', '', ''
from (values ('mock1@example.com'), ('mock2@example.com'), (null)) as mock (email);
insert into storage.buckets (id, name, public)
values ('mock-public', 'mock-public', true), ('mock-private', 'mock-private', false);

commit;
