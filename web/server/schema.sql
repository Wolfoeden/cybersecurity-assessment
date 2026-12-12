CREATE TABLE IF NOT EXISTS portal_users (
 id text PRIMARY KEY, tenant text NOT NULL, email text UNIQUE NOT NULL, name text NOT NULL,
 role text NOT NULL CHECK(role IN ('customer','senior')), secret text NOT NULL, UNIQUE(tenant,id)
);
CREATE TABLE IF NOT EXISTS portal_sessions (
 token text PRIMARY KEY, user_id text NOT NULL REFERENCES portal_users(id), expires timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS portal_sessions_user ON portal_sessions(user_id);
CREATE TABLE IF NOT EXISTS portal_tab_sessions (
 browser_id text NOT NULL, tab_id text NOT NULL,
 session_hash text REFERENCES portal_sessions(token) ON DELETE SET NULL,
 expires timestamptz NOT NULL, PRIMARY KEY(browser_id,tab_id)
);
CREATE INDEX IF NOT EXISTS portal_tab_expiry ON portal_tab_sessions(expires);
CREATE INDEX IF NOT EXISTS portal_tab_login ON portal_tab_sessions(session_hash);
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
ALTER TABLE portal_users ADD COLUMN IF NOT EXISTS auth_subject text;
CREATE UNIQUE INDEX IF NOT EXISTS portal_users_subject ON portal_users(auth_subject);
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='portal_users_entry_role') THEN
   ALTER TABLE portal_users DROP CONSTRAINT IF EXISTS portal_users_role_check;
   ALTER TABLE portal_users ADD CONSTRAINT portal_users_entry_role CHECK(role IN ('customer','senior','pioneer'));
 END IF;
END $$;
CREATE TABLE IF NOT EXISTS portal_login_flows(token text PRIMARY KEY, flow jsonb NOT NULL, expires timestamptz NOT NULL);
CREATE INDEX IF NOT EXISTS portal_login_flow_expiry ON portal_login_flows(expires);
ALTER TABLE portal_login_flows ADD COLUMN IF NOT EXISTS browser_hash text;
CREATE INDEX IF NOT EXISTS portal_flow_browser ON portal_login_flows(browser_hash);
CREATE TABLE IF NOT EXISTS portal_entry_details(user_id text PRIMARY KEY REFERENCES portal_users(id), details text NOT NULL);
ALTER TABLE portal_cases ADD COLUMN IF NOT EXISTS scope_confirmed timestamptz;
ALTER TABLE portal_sessions ADD COLUMN IF NOT EXISTS case_session text;
CREATE TABLE IF NOT EXISTS portal_fee (
 case_id text PRIMARY KEY, payer text NOT NULL, lovelace text NOT NULL,
 hash text NOT NULL, unsigned text NOT NULL, signed text, signed_at timestamptz, paid timestamptz
);
CREATE TABLE IF NOT EXISTS portal_report (
 case_id text PRIMARY KEY, report_id text NOT NULL, pdf bytea NOT NULL, fingerprint text NOT NULL,
 signer text, hash text, unsigned text, signed text, signed_at timestamptz, anchored timestamptz,
 created timestamptz NOT NULL DEFAULT now()
);

-- An invoice and its receipt are inserted once. The issued bytes, price and
-- customer details must not change when the business configuration changes.
CREATE SEQUENCE IF NOT EXISTS portal_invoice_number;
CREATE TABLE IF NOT EXISTS portal_invoice (
  number text PRIMARY KEY, tenant_id text NOT NULL,
  case_id text NOT NULL UNIQUE REFERENCES portal_report(case_id),
  report_id text NOT NULL, fingerprint text NOT NULL,
  customer_id text NOT NULL, customer_name text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(), due_date date NOT NULL,
  gross_cents integer NOT NULL CHECK (gross_cents > 0),
  test boolean NOT NULL, pdf bytea NOT NULL,
  pdf_hash text NOT NULL, pdf_consent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS portal_invoice_tenant ON portal_invoice(tenant_id, issued_at DESC);
CREATE TABLE IF NOT EXISTS portal_invoice_receipt (
  number text PRIMARY KEY REFERENCES portal_invoice(number),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  bank_reference_hash text NOT NULL UNIQUE,
  received date NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now(),
  recorded_by text NOT NULL
);

-- A successful HTTP transfer is not proof of storage on the recipient's device.
CREATE TABLE IF NOT EXISTS portal_report_access (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id text NOT NULL, case_id text NOT NULL REFERENCES portal_report(case_id),
  report_id text NOT NULL,
  action text NOT NULL CHECK(action IN ('requested','sent')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS portal_report_access_case ON portal_report_access(tenant_id,case_id,report_id,id);
CREATE OR REPLACE FUNCTION portal_reject_access_edit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Report access events are append-only';
END $$;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='portal_report_access'::regclass AND tgname='portal_report_access_immutable') THEN
   CREATE TRIGGER portal_report_access_immutable BEFORE UPDATE OR DELETE ON portal_report_access
     FOR EACH ROW EXECUTE FUNCTION portal_reject_access_edit();
 END IF;
END $$;
