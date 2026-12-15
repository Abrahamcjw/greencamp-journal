-- Stage 03: server-side authentication sessions, separate from business data.
CREATE TABLE auth_sessions (
  token_hash TEXT PRIMARY KEY NOT NULL,
  csrf_token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
) STRICT;
CREATE INDEX idx_auth_sessions_expiry ON auth_sessions(expires_at);
