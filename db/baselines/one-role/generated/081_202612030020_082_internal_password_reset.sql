-- Current credentials only. New issuance replaces the previous hash for a user.
CREATE TABLE identity_password_resets (
  user_id uuid PRIMARY KEY,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash)=32),
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz
);
CREATE TABLE identity_password_reset_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL CHECK (kind IN ('requested','limited','completed','invalid_link','password','delivery_failed')),
  email_digest bytea,
  ip_digest bytea
);
CREATE INDEX identity_reset_email_window ON identity_password_reset_events(email_digest,occurred_at) WHERE kind='requested';
CREATE INDEX identity_reset_ip_window ON identity_password_reset_events(ip_digest,occurred_at) WHERE kind='requested';
REVOKE ALL ON identity_password_resets,identity_password_reset_events FROM PUBLIC;
GRANT SELECT,INSERT,UPDATE ON identity_password_resets TO tianxing_app;
GRANT SELECT,INSERT ON identity_password_reset_events TO tianxing_app;
ALTER TABLE email_templates DROP CONSTRAINT email_templates_kind_check,
  ADD CONSTRAINT email_templates_kind_check CHECK (template_kind IN ('internal_user_invitation','password_reset','password_changed'));
