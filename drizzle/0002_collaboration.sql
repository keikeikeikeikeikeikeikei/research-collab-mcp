CREATE TABLE research_numbers (
  project TEXT NOT NULL REFERENCES projects(id),
  number INTEGER NOT NULL,
  page TEXT NOT NULL,
  PRIMARY KEY(project,number),
  UNIQUE(project,page),
  FOREIGN KEY(project,page) REFERENCES pages(project,id)
);
--> statement-breakpoint
CREATE TABLE research_focus (
  project TEXT NOT NULL,
  actor TEXT NOT NULL,
  page TEXT,
  target TEXT NOT NULL,
  method TEXT NOT NULL,
  obstacle TEXT,
  related TEXT NOT NULL,
  revision INTEGER NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY(project,actor),
  FOREIGN KEY(project,actor) REFERENCES sessions(project,id)
);
--> statement-breakpoint
CREATE TABLE notice_receipts (
  project TEXT NOT NULL,
  actor TEXT NOT NULL,
  view_id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  delivered_at TEXT NOT NULL,
  acknowledged_at TEXT,
  PRIMARY KEY(project,actor,view_id,revision),
  FOREIGN KEY(project,actor) REFERENCES sessions(project,id),
  FOREIGN KEY(project,revision) REFERENCES events(project,revision)
);
--> statement-breakpoint
CREATE INDEX messages_replies ON messages(project,reply_to,revision);
--> statement-breakpoint
CREATE INDEX pages_status ON pages(project,status,kind,updated_at);
--> statement-breakpoint
CREATE TABLE research_operations (
  trace_id TEXT PRIMARY KEY NOT NULL,
  project TEXT REFERENCES projects(id),
  session_key TEXT,
  api TEXT NOT NULL,
  release TEXT NOT NULL,
  started_ms INTEGER NOT NULL,
  finished_ms INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL,
  db_ms INTEGER NOT NULL,
  db_calls INTEGER NOT NULL,
  stages TEXT NOT NULL,
  request_bytes INTEGER NOT NULL,
  response_bytes INTEGER NOT NULL,
  page_refs TEXT NOT NULL,
  search_hash TEXT,
  result_count INTEGER,
  error_code TEXT,
  request_key TEXT,
  upstream_trace TEXT,
  write_attempt INTEGER,
  write_revision INTEGER,
  replayed INTEGER NOT NULL
);
--> statement-breakpoint
CREATE INDEX research_ops_time ON research_operations(project,started_ms DESC,trace_id DESC);
--> statement-breakpoint
CREATE INDEX research_ops_expiration ON research_operations(started_ms);
