CREATE TABLE schools_directory_sync_receipts (
 organization_id uuid NOT NULL, crawl_id text NOT NULL, edb_number text NOT NULL,
 outcome text NOT NULL CHECK(outcome IN ('created','updated','unchanged','rejected')),
 PRIMARY KEY(organization_id,crawl_id,edb_number)
);
ALTER TABLE schools_directory_sync_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools_directory_sync_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY directory_worker_receipts ON schools_directory_sync_receipts TO tianxing_app
 USING (organization_id::text=current_setting('app.organization_id',true)
        AND current_setting('app.actor_user_id',true)='51adc7e2-99ae-4e36-a683-a831f9939790');
REVOKE ALL ON schools_directory_sync_receipts FROM PUBLIC,tianxing_app;
GRANT SELECT,INSERT ON schools_directory_sync_receipts TO tianxing_app;

-- Scope is limited to directory data and the service identity. No trial level.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['schools_directory_schools','schools_directory_campuses','schools_directory_field_modes','schools_directory_history'] LOOP
   EXECUTE format('CREATE POLICY directory_crawler_write ON %I TO tianxing_app
     USING (organization_id::text=current_setting(''app.organization_id'',true)
     AND current_setting(''app.actor_user_id'',true)=''51adc7e2-99ae-4e36-a683-a831f9939790'')',t);
 END LOOP;
END $$;
