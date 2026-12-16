CREATE TABLE garage_locks (
  owner TEXT PRIMARY KEY,
  salt TEXT NOT NULL,
  digest TEXT NOT NULL,
  recovery_digest TEXT NOT NULL,
  failures INTEGER NOT NULL DEFAULT 0,
  retry_at INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE garage_sessions (
  token TEXT PRIMARY KEY,
  owner TEXT NOT NULL REFERENCES garage_locks(owner),
  expires INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX garage_sessions_owner ON garage_sessions(owner);
--> statement-breakpoint
CREATE TABLE garage_workspaces (
  owner TEXT PRIMARY KEY,
  revision INTEGER NOT NULL DEFAULT 0,
  profile TEXT NOT NULL DEFAULT '{}',
  serials TEXT NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
CREATE TABLE garage_documents (
  owner TEXT NOT NULL REFERENCES garage_workspaces(owner),
  id TEXT NOT NULL,
  number TEXT,
  updated TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (owner, id),
  UNIQUE (owner, number)
);
--> statement-breakpoint
CREATE INDEX garage_documents_updated ON garage_documents(owner, updated DESC);
--> statement-breakpoint
CREATE TABLE garage_entries (
  owner TEXT NOT NULL REFERENCES garage_workspaces(owner),
  id TEXT NOT NULL,
  created TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (owner, id)
);
--> statement-breakpoint
CREATE INDEX garage_entries_created ON garage_entries(owner, created, id);
--> statement-breakpoint
CREATE TABLE garage_operations (
  owner TEXT NOT NULL REFERENCES garage_workspaces(owner),
  id TEXT NOT NULL,
  expected INTEGER NOT NULL,
  PRIMARY KEY (owner, id)
);
--> statement-breakpoint
CREATE TRIGGER garage_guard_revision
BEFORE INSERT ON garage_operations
FOR EACH ROW
WHEN (SELECT revision FROM garage_workspaces WHERE owner = NEW.owner) <> NEW.expected
BEGIN
  SELECT RAISE(ABORT, 'STALE_REVISION');
END;
