SET ROLE postgres;

CREATE TABLE public.users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE,
  full_name text NOT NULL,
  role text NOT NULL DEFAULT 'customer',
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
INSERT INTO public.users (email, full_name, role, metadata, created_at)
SELECT 'user' || n || '@example.com', 'Mock User ' || n,
       CASE WHEN n = 1 THEN 'admin' ELSE 'customer' END, jsonb_build_object('n', n),
       timestamptz '2026-01-01 00:00+00' + n * interval '1 day'
FROM generate_series(1, 25) n;

CREATE TABLE public.todos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES public.users (id) ON DELETE CASCADE,
  title text NOT NULL,
  done boolean NOT NULL DEFAULT false,
  tags text[] NOT NULL DEFAULT '{}',
  due_on date
);
ALTER TABLE public.todos ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own rows" ON public.todos FOR ALL TO authenticated
  USING (user_id = 1) WITH CHECK (user_id = 1);
CREATE POLICY "read finished" ON public.todos FOR SELECT TO authenticated USING (done);
INSERT INTO public.todos (user_id, title, done, tags, due_on)
SELECT 1 + n % 25, 'Mock todo ' || n, n % 3 = 0, ARRAY['mock', 't' || n % 4],
       date '2026-01-01' + n
FROM generate_series(1, 200) n;

-- Deliberately without RLS: the overview must report it.
CREATE TABLE public.open_notes (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, body text);
INSERT INTO public.open_notes (body) VALUES ('Mock note'), (''), (NULL);

-- Deliberately without security_invoker: the overview must report it.
CREATE VIEW public.todo_titles AS SELECT id, title FROM public.todos;

CREATE FUNCTION public.count_open_todos() RETURNS bigint LANGUAGE sql STABLE
  SET search_path = '' AS $$ SELECT count(*) FROM public.todos WHERE NOT done $$;

CREATE PUBLICATION supabase_realtime FOR TABLE public.todos;

GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public
  TO anon, authenticated, service_role;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO limited;

ANALYZE public.users, public.todos, public.open_notes;

RESET ROLE;
