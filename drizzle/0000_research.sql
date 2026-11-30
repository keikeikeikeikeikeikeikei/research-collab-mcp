CREATE TABLE projects (
  id TEXT PRIMARY KEY NOT NULL,
  owner TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0,
  state_hash TEXT NOT NULL,
  message_hash TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE sessions (
  project TEXT NOT NULL REFERENCES projects(id),
  id TEXT NOT NULL,
  fetched INTEGER NOT NULL DEFAULT 0,
  seen_at TEXT NOT NULL,
  PRIMARY KEY (project,id)
);
--> statement-breakpoint
CREATE TABLE pages (
  project TEXT NOT NULL REFERENCES projects(id),
  id TEXT NOT NULL,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  version INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  details TEXT NOT NULL,
  PRIMARY KEY (project,id)
);
--> statement-breakpoint
CREATE INDEX pages_project_updated ON pages(project,updated_at,id);
--> statement-breakpoint
CREATE TABLE events (
  project TEXT NOT NULL REFERENCES projects(id),
  revision INTEGER NOT NULL,
  actor TEXT NOT NULL,
  request_id TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  kind TEXT NOT NULL,
  entity TEXT NOT NULL,
  page_version INTEGER,
  target TEXT,
  important INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  payload TEXT NOT NULL,
  PRIMARY KEY (project,revision),
  UNIQUE (project,actor,request_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX events_page_versions ON events(project,entity,page_version) WHERE page_version IS NOT NULL;
--> statement-breakpoint
CREATE INDEX events_important ON events(project,revision) WHERE important=1;
--> statement-breakpoint
CREATE TABLE links (
  project TEXT NOT NULL,
  source TEXT NOT NULL,
  target TEXT NOT NULL,
  relation TEXT NOT NULL,
  target_version INTEGER NOT NULL,
  PRIMARY KEY (project,source,target,relation,target_version),
  FOREIGN KEY (project,source) REFERENCES pages(project,id),
  FOREIGN KEY (project,target) REFERENCES pages(project,id)
);
--> statement-breakpoint
CREATE INDEX links_incoming ON links(project,target,relation,target_version,source);
--> statement-breakpoint
CREATE TABLE messages (
  project TEXT NOT NULL REFERENCES projects(id),
  id TEXT NOT NULL,
  revision INTEGER NOT NULL,
  page TEXT,
  actor TEXT NOT NULL,
  target TEXT,
  reply_to TEXT,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY(project,id),
  UNIQUE(project,revision),
  FOREIGN KEY(project,page) REFERENCES pages(project,id),
  FOREIGN KEY(project,reply_to) REFERENCES messages(project,id)
);
--> statement-breakpoint
CREATE INDEX messages_page_revision ON messages(project,page,revision);
--> statement-breakpoint
CREATE TABLE claims (
  project TEXT NOT NULL,
  page TEXT NOT NULL,
  actor TEXT NOT NULL,
  started_at TEXT NOT NULL,
  PRIMARY KEY(project,page,actor),
  FOREIGN KEY(project,page) REFERENCES pages(project,id),
  FOREIGN KEY(project,actor) REFERENCES sessions(project,id)
);
--> statement-breakpoint
CREATE TABLE receipts (
  project TEXT NOT NULL,
  actor TEXT NOT NULL,
  revision INTEGER NOT NULL,
  acknowledged_at TEXT NOT NULL,
  PRIMARY KEY(project,actor,revision),
  FOREIGN KEY(project,actor) REFERENCES sessions(project,id),
  FOREIGN KEY(project,revision) REFERENCES events(project,revision)
);
