CREATE TABLE short_ids (
  project TEXT NOT NULL REFERENCES projects(id),
  kind TEXT NOT NULL CHECK (kind IN ('page','session')),
  short_id TEXT NOT NULL CHECK (length(short_id)=8 AND short_id NOT GLOB '*[^0-9a-f]*'),
  entity TEXT NOT NULL,
  PRIMARY KEY (project,kind,short_id),
  UNIQUE (project,kind,entity)
);
--> statement-breakpoint
INSERT OR IGNORE INTO short_ids(project,kind,short_id,entity)
SELECT project,'page',substr(id,1,8),id FROM pages ORDER BY project,created_at,id;
--> statement-breakpoint
INSERT OR IGNORE INTO short_ids(project,kind,short_id,entity)
SELECT project,'session',substr(id,1,8),id FROM sessions ORDER BY project,seen_at,id;
--> statement-breakpoint
CREATE TABLE resume_seen (
  project TEXT NOT NULL,
  actor TEXT NOT NULL,
  revision INTEGER NOT NULL,
  PRIMARY KEY (project,actor,revision),
  FOREIGN KEY (project,actor) REFERENCES sessions(project,id),
  FOREIGN KEY (project,revision) REFERENCES events(project,revision)
);
--> statement-breakpoint
CREATE INDEX events_actor_checkpoints ON events(project,actor,revision) WHERE page_version IS NOT NULL;
--> statement-breakpoint
CREATE INDEX messages_project_kind_revision ON messages(project,kind,revision);
