CREATE TABLE oauth_codes (
  code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL,
  resource TEXT NOT NULL, scope TEXT NOT NULL, subject TEXT NOT NULL, expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE oauth_grants (id TEXT PRIMARY KEY, client_id TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE oauth_tokens (
  token_hash TEXT PRIMARY KEY, resource TEXT NOT NULL, scope TEXT NOT NULL,
  subject TEXT NOT NULL, expires INTEGER NOT NULL, grant_id TEXT NOT NULL REFERENCES oauth_grants(id)
);
--> statement-breakpoint
CREATE TABLE oauth_code_receipts (id TEXT PRIMARY KEY, code_hash TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE oauth_refresh (
  refresh_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, resource TEXT NOT NULL,
  scope TEXT NOT NULL, subject TEXT NOT NULL, expires INTEGER NOT NULL,
  grant_id TEXT NOT NULL REFERENCES oauth_grants(id), used_at INTEGER
);
