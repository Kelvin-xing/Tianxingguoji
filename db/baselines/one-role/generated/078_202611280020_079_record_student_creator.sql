-- Unknown creators on existing records stay NULL; no inferred/backfilled ownership.
DO $$ BEGIN
  IF current_user='tianxing_app' THEN
    GRANT REFERENCES ON identity_users TO tianxing_app;
  END IF;
END $$;
ALTER TABLE crm_students ADD COLUMN created_by_user_id uuid NULL
  REFERENCES identity_users(id);
CREATE INDEX crm_students_creator_idx ON crm_students(organization_id,created_by_user_id)
  WHERE created_by_user_id IS NOT NULL;
CREATE FUNCTION crm_student_creator_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.created_by_user_id IS DISTINCT FROM OLD.created_by_user_id THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Student creator is immutable';
  END IF;
  IF TG_OP='INSERT' AND NEW.created_by_user_id IS NOT NULL AND (
    NEW.created_by_user_id IS DISTINCT FROM nullif(current_setting('app.actor_user_id',true),'')::uuid
    OR NOT EXISTS (SELECT 1 FROM access_organization_memberships m
      JOIN identity_users u ON u.id=m.user_id AND u.status='active'
      WHERE m.organization_id=NEW.organization_id AND m.user_id=NEW.created_by_user_id AND m.status='active')
  ) THEN
    RAISE EXCEPTION USING ERRCODE='23514',MESSAGE='Student creator must be the current active organization actor';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_students_creator_guard BEFORE INSERT OR UPDATE ON crm_students
  FOR EACH ROW EXECUTE FUNCTION crm_student_creator_guard();
REVOKE ALL ON FUNCTION crm_student_creator_guard() FROM PUBLIC;
DO $$ BEGIN
  IF current_user='tianxing_app' THEN
    REVOKE REFERENCES ON identity_users FROM tianxing_app;
  END IF;
END $$;
