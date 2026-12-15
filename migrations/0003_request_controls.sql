CREATE TABLE auth_attempts (
  client_key TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 5),
  PRIMARY KEY (client_key, window_start)
) STRICT;
CREATE INDEX idx_auth_attempts_window ON auth_attempts(window_start);

CREATE TABLE request_receipts (
  request_key TEXT PRIMARY KEY NOT NULL,
  fingerprint TEXT NOT NULL,
  response_json TEXT NOT NULL CHECK (json_valid(response_json)),
  response_status INTEGER NOT NULL CHECK (response_status BETWEEN 200 AND 299)
) STRICT;
