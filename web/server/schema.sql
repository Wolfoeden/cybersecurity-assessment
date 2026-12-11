CREATE TABLE IF NOT EXISTS portal_users (
 id text PRIMARY KEY, tenant text NOT NULL, email text UNIQUE NOT NULL, name text NOT NULL,
 role text NOT NULL CHECK(role IN ('customer','senior')), secret text NOT NULL, UNIQUE(tenant,id)
);
CREATE TABLE IF NOT EXISTS portal_sessions (
 token text PRIMARY KEY, user_id text NOT NULL REFERENCES portal_users(id), expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_sessions_user ON portal_sessions(user_id);
CREATE TABLE IF NOT EXISTS portal_cases (
 id uuid PRIMARY KEY, tenant text NOT NULL, customer text NOT NULL, senior text NOT NULL,
 name text NOT NULL, profile jsonb NOT NULL, answers jsonb NOT NULL DEFAULT '{}', reviews jsonb NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','submitted','released')),
 revision integer NOT NULL DEFAULT 0, reference text NOT NULL UNIQUE,
 chain jsonb NOT NULL DEFAULT '{}', pdf bytea, digest text, released timestamptz,
 FOREIGN KEY(tenant,customer) REFERENCES portal_users(tenant,id),
 FOREIGN KEY(tenant,senior) REFERENCES portal_users(tenant,id),
 CHECK(customer <> senior), CHECK ((status = 'released') = (pdf IS NOT NULL AND digest IS NOT NULL AND released IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS portal_cases_customer ON portal_cases(tenant,customer);
CREATE INDEX IF NOT EXISTS portal_cases_senior ON portal_cases(tenant,senior);
CREATE TABLE IF NOT EXISTS portal_payment (
 case_id uuid PRIMARY KEY REFERENCES portal_cases(id), hash text NOT NULL, unsigned text NOT NULL, signed text
);
