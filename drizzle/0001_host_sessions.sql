CREATE TABLE garage_host_codes (
  token TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  audience TEXT NOT NULL,
  challenge TEXT NOT NULL,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX garage_host_codes_expiration ON garage_host_codes(expires);
--> statement-breakpoint
CREATE TABLE garage_host_sessions (
  token TEXT PRIMARY KEY,
  owner TEXT NOT NULL,
  audience TEXT NOT NULL,
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX garage_host_sessions_expiration ON garage_host_sessions(expires);
