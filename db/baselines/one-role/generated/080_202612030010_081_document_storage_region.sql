-- Existing versions retain the region recorded when their objects were created.
ALTER TABLE documents_document_versions
  DROP CONSTRAINT documents_document_versions_region_check,
  ADD CONSTRAINT documents_document_versions_region_check
    CHECK (object_storage_region IN ('ap-east-1', 'cn-hongkong', 'local-fake'));
