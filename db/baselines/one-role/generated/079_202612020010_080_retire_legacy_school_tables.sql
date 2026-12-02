-- BR-051 v72 J1/J2: retired school tables and their exclusive guards.
-- No CASCADE: an unexpected dependency must abort the installation transaction.
DROP TABLE schools_change_review_receipts;
DROP TABLE schools_overlay_fields;
DROP TABLE schools_overlay_review_queue;
DROP TABLE schools_resolved_revisions;
DROP TABLE schools_provisional_records;
DROP TABLE schools_overlay_revisions;
DROP TABLE schools_snapshot_records;
DROP TABLE schools_snapshots;
DROP TABLE schools_schools;

DROP FUNCTION schools_validate_change_review_receipt();
DROP FUNCTION schools_validate_overlay_field_write();
DROP FUNCTION schools_validate_overlay_approval();
DROP FUNCTION schools_validate_resolved_revision_write();
DROP FUNCTION schools_validate_review_queue_write();
DROP FUNCTION schools_validate_school_write();
DROP FUNCTION schools_validate_snapshot_record_write();
DROP FUNCTION schools_validate_snapshot_write();
DROP FUNCTION schools_reject_immutable_delete();
