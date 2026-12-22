CREATE ROLE postgres LOGIN PASSWORD 'postgres' CREATEROLE BYPASSRLS;
CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
GRANT anon, authenticated, service_role TO postgres;

CREATE ROLE limited LOGIN PASSWORD 'limited';

CREATE ROLE supabase_auth_admin NOLOGIN;
CREATE ROLE supabase_storage_admin NOLOGIN;
CREATE ROLE supabase_realtime_admin NOLOGIN;

-- Gives postgres the public schema, new schemas and publications, as on the platform.
ALTER DATABASE postgres OWNER TO postgres;
