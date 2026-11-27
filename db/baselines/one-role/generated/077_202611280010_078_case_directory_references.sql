-- New directory references only. Refuse existing case pins; never migrate old schools.
ALTER TABLE cases_candidate_school_list_items NO FORCE ROW LEVEL SECURITY;
ALTER TABLE cases_school_targets NO FORCE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF EXISTS (SELECT 1 FROM cases_candidate_school_list_items) OR EXISTS (SELECT 1 FROM cases_school_targets) THEN
  RAISE EXCEPTION 'Existing case school references require an explicitly approved migration';
 END IF;
 IF current_user='tianxing_app' THEN GRANT REFERENCES ON schools_directory_schools TO tianxing_app; END IF;
END $$;
ALTER TABLE cases_candidate_school_list_items FORCE ROW LEVEL SECURITY;
ALTER TABLE cases_school_targets FORCE ROW LEVEL SECURITY;
CREATE TABLE schools_directory_references (
 id uuid PRIMARY KEY,
 organization_id uuid NOT NULL,
 school_id uuid NOT NULL,
 directory_version bigint NOT NULL,
 fields_json jsonb NOT NULL,
 resolution_sha256 char(64) NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(id,organization_id,school_id),
 FOREIGN KEY(school_id,organization_id) REFERENCES schools_directory_schools(id,organization_id),
 CHECK (directory_version>0 AND jsonb_typeof(fields_json)='object'),
 CHECK (resolution_sha256=encode(sha256(convert_to(fields_json::text,'UTF8')),'hex'))
);
ALTER TABLE schools_directory_references ENABLE ROW LEVEL SECURITY;
ALTER TABLE schools_directory_references FORCE ROW LEVEL SECURITY;
CREATE POLICY tianxing_tenant_boundary ON schools_directory_references FOR ALL TO tianxing_app
 USING (organization_id::text=current_setting('app.organization_id',true))
 WITH CHECK (organization_id::text=current_setting('app.organization_id',true));
REVOKE ALL ON schools_directory_references FROM PUBLIC;
GRANT SELECT,INSERT ON schools_directory_references TO tianxing_app;
CREATE FUNCTION schools_directory_reference_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Directory references are immutable'; END $$;
CREATE TRIGGER directory_reference_immutable BEFORE UPDATE OR DELETE OR TRUNCATE
 ON schools_directory_references FOR EACH STATEMENT EXECUTE FUNCTION schools_directory_reference_immutable();
-- Read-only option token: UUID v4-shaped digest of identity plus exact directory version.
CREATE FUNCTION schools_directory_reference_options() RETURNS TABLE
 (school_id uuid,organization_id uuid,id uuid,directory_version bigint,fields_json jsonb,resolution_sha256 text)
 LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT s.id,s.organization_id,
 (substr(h,1,8)||'-'||substr(h,9,4)||'-4'||substr(h,14,3)||'-8'||substr(h,18,3)||'-'||substr(h,21,12))::uuid,
 s.record_version,f,encode(sha256(convert_to(f::text,'UTF8')),'hex')
 FROM schools_directory_schools s
 CROSS JOIN LATERAL (SELECT s.fields || jsonb_build_object('is_closed',s.is_closed) AS f,
 md5(s.id::text||':'||s.record_version::text) AS h) v;
$$;
-- Called inside the existing candidate command transaction, before item insert.
CREATE FUNCTION cases_capture_directory_references(items jsonb) RETURNS void
 LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE item record; current_ref record;
BEGIN
 FOR item IN SELECT * FROM jsonb_to_recordset(items) AS x(school_id uuid,pinned_resolved_revision_id uuid,pinned_resolution_sha256 text) LOOP
  PERFORM 1 FROM schools_directory_schools WHERE id=item.school_id
   AND organization_id::text=current_setting('app.organization_id',true) FOR SHARE;
  SELECT * INTO current_ref FROM schools_directory_reference_options() o WHERE o.school_id=item.school_id
   AND o.organization_id::text=current_setting('app.organization_id',true)
   AND o.id=item.pinned_resolved_revision_id AND o.resolution_sha256=item.pinned_resolution_sha256;
  IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='23514',CONSTRAINT='cases_candidate_list_items_pin_check',MESSAGE='Directory option changed; reload before selecting'; END IF;
  INSERT INTO schools_directory_references(id,organization_id,school_id,directory_version,fields_json,resolution_sha256)
   VALUES(current_ref.id,current_ref.organization_id,current_ref.school_id,current_ref.directory_version,current_ref.fields_json,current_ref.resolution_sha256)
   ON CONFLICT(id) DO NOTHING;
 END LOOP;
END $$;
CREATE FUNCTION schools_directory_reference_validate() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM schools_directory_reference_options() r WHERE r.id=NEW.id
  AND r.organization_id=NEW.organization_id AND r.school_id=NEW.school_id
  AND r.directory_version=NEW.directory_version AND r.fields_json=NEW.fields_json
  AND r.resolution_sha256=NEW.resolution_sha256) THEN
  RAISE EXCEPTION 'Reference must capture the current directory facts';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER directory_reference_validate BEFORE INSERT ON schools_directory_references
 FOR EACH ROW EXECUTE FUNCTION schools_directory_reference_validate();
REVOKE ALL ON FUNCTION schools_directory_reference_validate() FROM PUBLIC;
REVOKE ALL ON FUNCTION schools_directory_reference_options(), cases_capture_directory_references(jsonb),schools_directory_reference_immutable() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION schools_directory_reference_options(),cases_capture_directory_references(jsonb) TO tianxing_app;
ALTER TABLE cases_candidate_school_list_items DROP CONSTRAINT cases_candidate_list_items_pin_fk;
ALTER TABLE cases_candidate_school_list_items ADD CONSTRAINT cases_candidate_list_items_pin_fk
 FOREIGN KEY(pinned_resolved_revision_id,organization_id,school_id) REFERENCES schools_directory_references(id,organization_id,school_id);
ALTER TABLE cases_school_targets DROP CONSTRAINT cases_targets_pinned_resolution_fk;
ALTER TABLE cases_school_targets ADD CONSTRAINT cases_targets_pinned_resolution_fk
 FOREIGN KEY(pinned_resolved_revision_id,organization_id,school_id) REFERENCES schools_directory_references(id,organization_id,school_id);

CREATE OR REPLACE FUNCTION cases_create_candidate_list_version(
  target_case_id uuid,
  target_version_id uuid,
  previous_version_id uuid,
  expected_case_record_version bigint,
  expected_school_set_sha256 text,
  change_summary text,
  items_json jsonb,
  submitted_time timestamptz
)
RETURNS TABLE (decision text, result_version_number bigint, result_record_version bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  tenant_id uuid := nullif(current_setting('app.organization_id', true), '')::uuid;
  actor_id uuid := nullif(current_setting('app.actor_user_id', true), '')::uuid;
  service_case public.cases_service_cases%ROWTYPE;
  next_version bigint;
  actual_previous uuid;
  actual_hash text;
  inserted_count integer;
BEGIN
  SELECT candidate.* INTO service_case FROM public.cases_service_cases AS candidate
   WHERE candidate.id = target_case_id AND candidate.organization_id = tenant_id FOR UPDATE;
  IF NOT FOUND OR NOT public.cases_actor_has_active_case_role(target_case_id, 'advisor', true) THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_NOT_FOUND'::text, NULL::bigint, NULL::bigint; RETURN;
  END IF;
  IF service_case.record_version <> expected_case_record_version THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_STALE_VERSION'::text, NULL::bigint,
      service_case.record_version; RETURN;
  END IF;
  IF service_case.workflow_status <> 'active' OR service_case.stage <> 'background_collection' THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_CASE_NOT_ACTIVE'::text, NULL::bigint,
      service_case.record_version; RETURN;
  END IF;
  PERFORM 1 FROM public.cases_assessments AS assessment
   WHERE assessment.service_case_id = service_case.id AND assessment.organization_id = tenant_id
     AND assessment.status = 'background_complete' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_BACKGROUND_INCOMPLETE'::text, NULL::bigint,
      service_case.record_version; RETURN;
  END IF;
  SELECT version.id, version.version_number INTO actual_previous, next_version
    FROM public.cases_candidate_school_list_versions AS version
   WHERE version.service_case_id = service_case.id AND version.organization_id = tenant_id
   ORDER BY version.version_number DESC LIMIT 1 FOR UPDATE;
  next_version := COALESCE(next_version, 0) + 1;
  IF previous_version_id IS DISTINCT FROM actual_previous OR jsonb_typeof(items_json) <> 'array'
     OR jsonb_array_length(items_json) = 0 OR jsonb_array_length(items_json) > 50
     OR change_summary IS NULL OR btrim(change_summary) = '' THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_INVALID'::text, NULL::bigint,
      service_case.record_version; RETURN;
  END IF;

  PERFORM public.cases_capture_directory_references(items_json);

  INSERT INTO public.cases_candidate_school_list_versions
    (id,organization_id,service_case_id,version_number,previous_version_id,school_set_sha256,
     status,created_by_user_id,change_summary,submitted_at,record_version,created_at,updated_at)
  VALUES (target_version_id,tenant_id,service_case.id,next_version,previous_version_id,
    expected_school_set_sha256,'draft',actor_id,btrim(change_summary),NULL,1,
    submitted_time,submitted_time);

  INSERT INTO public.cases_candidate_school_list_items
    (id,organization_id,service_case_id,list_version_id,school_id,
     pinned_resolved_revision_id,pinned_resolution_sha256,ordinal,created_at)
  SELECT item.id,tenant_id,service_case.id,target_version_id,item.school_id,
    item.pinned_resolved_revision_id,item.pinned_resolution_sha256,item.ordinal,submitted_time
    FROM jsonb_to_recordset(items_json) AS item(
      id uuid, school_id uuid, pinned_resolved_revision_id uuid,
      pinned_resolution_sha256 text, ordinal integer);
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> jsonb_array_length(items_json) OR EXISTS (
    SELECT 1 FROM public.cases_candidate_school_list_items AS item
    JOIN public.schools_directory_references AS revision
      ON revision.id = item.pinned_resolved_revision_id
     AND revision.organization_id = item.organization_id AND revision.school_id = item.school_id
   WHERE item.list_version_id = target_version_id
     AND revision.resolution_sha256 IS DISTINCT FROM item.pinned_resolution_sha256
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      CONSTRAINT = 'cases_candidate_list_items_pin_check',
      MESSAGE = 'Candidate list pins do not match immutable School revisions';
  END IF;
  SELECT encode(sha256(convert_to(string_agg(
      item.ordinal::text || ':' || item.school_id::text || ':'
      || item.pinned_resolved_revision_id::text || ':' || item.pinned_resolution_sha256,
      '|' ORDER BY item.ordinal),'UTF8')),'hex') INTO actual_hash
    FROM public.cases_candidate_school_list_items AS item
   WHERE item.list_version_id = target_version_id AND item.organization_id = tenant_id;
  IF actual_hash IS DISTINCT FROM expected_school_set_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      CONSTRAINT = 'cases_candidate_lists_hash_check',
      MESSAGE = 'Candidate list canonical hash mismatch';
  END IF;
  UPDATE public.cases_candidate_school_list_versions
     SET status='submitted',submitted_at=submitted_time,record_version=2,updated_at=submitted_time
   WHERE id=target_version_id AND organization_id=tenant_id;
  RETURN QUERY SELECT 'allowed'::text, next_version, 2::bigint;
END;
$$;

CREATE OR REPLACE FUNCTION public.cases_create_candidate_list_version_v2(
  target_case_id uuid,
  target_version_id uuid,
  previous_version_id uuid,
  expected_case_record_version bigint,
  expected_school_set_sha256 text,
  change_summary text,
  items_json jsonb,
  submitted_time timestamptz
)
RETURNS TABLE (decision text, result_version_number bigint, result_record_version bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  tenant_id uuid := nullif(current_setting('app.organization_id', true), '')::uuid;
  actor_id uuid := nullif(current_setting('app.actor_user_id', true), '')::uuid;
  service_case public.cases_service_cases%ROWTYPE;
  next_version bigint;
  actual_previous uuid;
  actual_hash text;
  inserted_count integer;
BEGIN
  SELECT candidate.* INTO service_case FROM public.cases_service_cases AS candidate
   WHERE candidate.id = target_case_id AND candidate.organization_id = tenant_id FOR UPDATE;
  IF NOT FOUND OR NOT public.cases_actor_has_active_case_role(target_case_id, 'advisor', true) THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_NOT_FOUND'::text, NULL::bigint, NULL::bigint; RETURN;
  END IF;
  IF service_case.record_version <> expected_case_record_version THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_STALE_VERSION'::text, NULL::bigint,
      service_case.record_version; RETURN;
  END IF;
  IF service_case.workflow_status <> 'active' OR service_case.stage <> 'background_collection' THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_CASE_NOT_ACTIVE'::text, NULL::bigint,
      service_case.record_version; RETURN;
  END IF;
  PERFORM 1 FROM public.cases_assessments AS assessment
   WHERE assessment.service_case_id = service_case.id AND assessment.organization_id = tenant_id
     AND assessment.status = 'background_complete' FOR UPDATE;
  IF NOT FOUND THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_BACKGROUND_INCOMPLETE'::text, NULL::bigint,
      service_case.record_version; RETURN;
  END IF;
  SELECT version.id, version.version_number INTO actual_previous, next_version
    FROM public.cases_candidate_school_list_versions AS version
   WHERE version.service_case_id = service_case.id AND version.organization_id = tenant_id
   ORDER BY version.version_number DESC LIMIT 1 FOR UPDATE;
  next_version := COALESCE(next_version, 0) + 1;
  IF previous_version_id IS DISTINCT FROM actual_previous OR jsonb_typeof(items_json) <> 'array'
     OR jsonb_array_length(items_json) = 0 OR jsonb_array_length(items_json) > 50
     OR change_summary IS NULL OR btrim(change_summary) = '' THEN
    RETURN QUERY SELECT 'CANDIDATE_LIST_INVALID'::text, NULL::bigint,
      service_case.record_version; RETURN;
  END IF;

  PERFORM public.cases_capture_directory_references(items_json);

  INSERT INTO public.cases_candidate_school_list_versions
    (id,organization_id,service_case_id,version_number,previous_version_id,school_set_sha256,
     status,created_by_user_id,change_summary,submitted_at,record_version,created_at,updated_at)
  VALUES (target_version_id,tenant_id,service_case.id,next_version,previous_version_id,
    expected_school_set_sha256,'draft',actor_id,btrim(change_summary),NULL,1,
    submitted_time,submitted_time);

  INSERT INTO public.cases_candidate_school_list_items
    (id,organization_id,service_case_id,list_version_id,school_id,
     pinned_resolved_revision_id,pinned_resolution_sha256,ordinal,application_deadline,created_at)
  SELECT item.id,tenant_id,service_case.id,target_version_id,item.school_id,
    item.pinned_resolved_revision_id,item.pinned_resolution_sha256,item.ordinal,
    item.application_deadline,submitted_time
    FROM jsonb_to_recordset(items_json) AS item(
      id uuid, school_id uuid, pinned_resolved_revision_id uuid,
      pinned_resolution_sha256 text, ordinal integer, application_deadline timestamptz)
   WHERE item.application_deadline IS NOT NULL;
  GET DIAGNOSTICS inserted_count = ROW_COUNT;
  IF inserted_count <> jsonb_array_length(items_json) OR EXISTS (
    SELECT 1 FROM public.cases_candidate_school_list_items AS item
    JOIN public.schools_directory_references AS revision
      ON revision.id = item.pinned_resolved_revision_id
     AND revision.organization_id = item.organization_id AND revision.school_id = item.school_id
   WHERE item.list_version_id = target_version_id
     AND revision.resolution_sha256 IS DISTINCT FROM item.pinned_resolution_sha256
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      CONSTRAINT = 'cases_candidate_list_items_pin_check',
      MESSAGE = 'Candidate list pins or application deadlines are invalid';
  END IF;
  SELECT encode(sha256(convert_to(string_agg(
      item.ordinal::text || ':' || item.school_id::text || ':'
      || item.pinned_resolved_revision_id::text || ':' || item.pinned_resolution_sha256 || ':'
      || to_char(item.application_deadline AT TIME ZONE 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
      '|' ORDER BY item.ordinal),'UTF8')),'hex') INTO actual_hash
    FROM public.cases_candidate_school_list_items AS item
   WHERE item.list_version_id = target_version_id AND item.organization_id = tenant_id;
  IF actual_hash IS DISTINCT FROM expected_school_set_sha256 THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      CONSTRAINT = 'cases_candidate_lists_hash_check',
      MESSAGE = 'Candidate list canonical hash mismatch';
  END IF;
  UPDATE public.cases_candidate_school_list_versions
     SET status='submitted',submitted_at=submitted_time,record_version=2,updated_at=submitted_time
   WHERE id=target_version_id AND organization_id=tenant_id;
  RETURN QUERY SELECT 'allowed'::text, next_version, 2::bigint;
END;
$$;

CREATE OR REPLACE FUNCTION schools_validate_resolution_pin()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  expected_sha256 char(64);
BEGIN
  IF NEW.pinned_resolved_revision_id IS NULL THEN
    IF NEW.pinned_resolution_sha256 IS NOT NULL THEN
      RAISE EXCEPTION USING
        ERRCODE = '23514',
        CONSTRAINT = 'cases_targets_pinned_resolution_pair_check',
        MESSAGE = 'resolution hash requires a pinned resolution';
    END IF;
    RETURN NEW;
  END IF;

  SELECT resolution_sha256
    INTO expected_sha256
    FROM schools_directory_references
   WHERE id = NEW.pinned_resolved_revision_id
     AND organization_id = NEW.organization_id
     AND school_id = NEW.school_id;
  IF expected_sha256 IS NULL OR NEW.pinned_resolution_sha256 IS DISTINCT FROM expected_sha256 THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      CONSTRAINT = 'cases_targets_pinned_resolution_hash_check',
      MESSAGE = 'pinned resolution hash does not match the immutable resolution';
  END IF;
  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION cases_create_candidate_school_target(uuid,uuid,uuid,uuid,text,timestamptz) TO tianxing_app;
CREATE OR REPLACE FUNCTION cases_create_candidate_school_target(
 p_case_id uuid,p_target_id uuid,p_school_id uuid,p_resolved_revision_id uuid,
 p_expected_resolution_sha256 text,p_created_at timestamptz)
RETURNS TABLE(decision text,target_id uuid,school_id uuid,intake_year integer,admission_type text,state text,
 record_version bigint,resolved_revision_id uuid,resolution_sha256 text,created_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 RAISE EXCEPTION USING ERRCODE='42501',CONSTRAINT='cases_candidate_school_target_decommissioned_check',
 MESSAGE='Targets must be created from a confirmed candidate list';
END $$;
REVOKE EXECUTE ON FUNCTION cases_create_candidate_school_target(uuid,uuid,uuid,uuid,text,timestamptz) FROM tianxing_app;
DO $$ BEGIN
 IF current_user='tianxing_app' THEN REVOKE REFERENCES ON schools_directory_schools FROM tianxing_app; END IF;
END $$;
