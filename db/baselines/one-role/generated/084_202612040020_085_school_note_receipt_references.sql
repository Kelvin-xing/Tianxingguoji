-- Convert all historic receipts, including rows hidden by RLS, without a privileged data query.
ALTER TABLE schools_directory_note_receipts RENAME COLUMN response TO note_id;
ALTER TABLE schools_directory_note_receipts ALTER COLUMN note_id TYPE uuid
 USING ((note_id->>'id')::uuid);
-- Old responses did not distinguish an edit from a pin. Preserve that uncertainty.
ALTER TABLE schools_directory_note_receipts ADD COLUMN operation text NOT NULL DEFAULT 'legacy_write'
 CHECK (operation IN ('create','edit','pin','unpin','delete','legacy_write'));
ALTER TABLE schools_directory_note_receipts ALTER COLUMN operation DROP DEFAULT;
