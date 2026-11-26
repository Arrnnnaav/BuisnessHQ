-- Bootstrap extensions and restricted roles before tenant tables are created.
CREATE EXTENSION IF NOT EXISTS citext;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['businessos_app', 'businessos_readonly'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('CREATE ROLE %I NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE NOREPLICATION', role_name);
    ELSIF EXISTS (
      SELECT 1 FROM pg_roles r WHERE r.rolname = role_name AND
        (r.rolsuper OR r.rolbypassrls OR r.rolcanlogin OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication
          OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid))
    ) THEN
      RAISE EXCEPTION 'BusinessOS database role % has unsafe privileges or memberships', role_name;
    END IF;
  END LOOP;
END;
$$;
