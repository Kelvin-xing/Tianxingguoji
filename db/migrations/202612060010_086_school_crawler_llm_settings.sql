CREATE TABLE schools_crawler_llm_settings (
 organization_id uuid PRIMARY KEY,
 id uuid NOT NULL UNIQUE,
 config jsonb NOT NULL CHECK (jsonb_typeof(config)='object' AND NOT config ? 'api_key'),
 ciphertext bytea NOT NULL, iv bytea NOT NULL, auth_tag bytea NOT NULL, key_version text NOT NULL,
 api_key_last4 text NOT NULL CHECK(length(api_key_last4)=4),
 record_version integer NOT NULL CHECK(record_version>0),
 updated_at timestamptz NOT NULL DEFAULT statement_timestamp(),
 updated_by uuid NOT NULL
);
ALTER TABLE schools_crawler_llm_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools_crawler_llm_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY school_crawler_settings_org ON schools_crawler_llm_settings TO tianxing_app
 USING(organization_id::text=current_setting('app.organization_id',true))
 WITH CHECK(organization_id::text=current_setting('app.organization_id',true));
REVOKE ALL ON schools_crawler_llm_settings FROM PUBLIC,tianxing_app;
GRANT SELECT,INSERT,UPDATE ON schools_crawler_llm_settings TO tianxing_app;
-- Per-user rolling-minute budget, shared by every application process.
CREATE TABLE schools_crawler_llm_probe_budget (
 organization_id uuid NOT NULL, user_id uuid NOT NULL, attempts timestamptz[] NOT NULL DEFAULT '{}',
 PRIMARY KEY(organization_id,user_id), CHECK(cardinality(attempts)<=6)
);
ALTER TABLE schools_crawler_llm_probe_budget ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools_crawler_llm_probe_budget FORCE ROW LEVEL SECURITY;
CREATE POLICY crawler_probe_actor ON schools_crawler_llm_probe_budget TO tianxing_app
 USING(organization_id::text=current_setting('app.organization_id',true) AND user_id::text=current_setting('app.actor_user_id',true));
REVOKE ALL ON schools_crawler_llm_probe_budget FROM PUBLIC,tianxing_app;
GRANT SELECT,INSERT,UPDATE ON schools_crawler_llm_probe_budget TO tianxing_app;
