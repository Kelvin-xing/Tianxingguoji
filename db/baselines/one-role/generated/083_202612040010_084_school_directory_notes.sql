-- Directory notes are independent of the school's field history and version.
DO $$ BEGIN
 IF current_user='tianxing_app' THEN
   GRANT REFERENCES ON schools_directory_schools, identity_users TO tianxing_app;
 END IF;
END $$;
CREATE TABLE schools_directory_notes (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 school_id uuid NOT NULL,
 author_user_id uuid NOT NULL REFERENCES identity_users(id),
 body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
 pinned boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 edited_at timestamptz,
 deleted_at timestamptz,
 deleted_by_user_id uuid REFERENCES identity_users(id),
 record_version int NOT NULL DEFAULT 1 CHECK (record_version > 0),
 FOREIGN KEY(school_id,organization_id) REFERENCES schools_directory_schools(id,organization_id),
 CHECK ((deleted_at IS NULL) = (deleted_by_user_id IS NULL))
);
CREATE INDEX schools_directory_notes_visible ON schools_directory_notes
 (organization_id,school_id,pinned DESC,created_at DESC,id) WHERE deleted_at IS NULL;
ALTER TABLE schools_directory_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools_directory_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY schools_directory_notes_internal ON schools_directory_notes TO tianxing_app
 USING (organization_id::text=current_setting('app.organization_id',true) AND schools_directory_member_allowed())
 WITH CHECK (organization_id::text=current_setting('app.organization_id',true) AND schools_directory_member_allowed());
-- Keep the original response scoped to its requester even if the note changes before retry.
CREATE TABLE schools_directory_note_receipts (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 actor_user_id uuid NOT NULL REFERENCES identity_users(id),
 response jsonb NOT NULL
);
ALTER TABLE schools_directory_note_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools_directory_note_receipts FORCE ROW LEVEL SECURITY;
CREATE POLICY schools_directory_note_receipts_internal ON schools_directory_note_receipts TO tianxing_app
 USING (organization_id::text=current_setting('app.organization_id',true)
    AND actor_user_id::text=current_setting('app.actor_user_id',true) AND schools_directory_member_allowed());
REVOKE ALL ON schools_directory_notes,schools_directory_note_receipts FROM PUBLIC,tianxing_app;
GRANT SELECT,INSERT,UPDATE ON schools_directory_notes TO tianxing_app;
GRANT SELECT,INSERT ON schools_directory_note_receipts TO tianxing_app;
DO $$ BEGIN
 IF current_user='tianxing_app' THEN
   REVOKE REFERENCES ON schools_directory_schools, identity_users FROM tianxing_app;
 END IF;
END $$;
-- The immutable audit envelope stores the note as resource_id. Permit just its school UUID.
DO $$
DECLARE definition text; anchor text := 'IF metadata_key NOT IN (';
BEGIN
 SELECT pg_get_functiondef('audit_validate_event_write()'::regprocedure) INTO definition;
 IF position(anchor IN definition)=0 THEN RAISE EXCEPTION 'audit metadata anchor missing'; END IF;
 EXECUTE replace(definition,anchor,$new$
    IF metadata_key='school_id' AND NEW.resource_type='school_note'
        AND NEW.event_type IN ('schools.note.create','schools.note.edit','schools.note.pin','schools.note.unpin','schools.note.delete')
        AND (NEW.metadata->>'school_id')::uuid IS NOT NULL THEN
      CONTINUE;
    END IF;
    IF metadata_key NOT IN ($new$);
END $$;
