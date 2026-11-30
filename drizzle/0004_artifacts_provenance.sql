CREATE TABLE artifacts (
  number INTEGER PRIMARY KEY AUTOINCREMENT,
  project TEXT NOT NULL,
  page TEXT NOT NULL,
  artifact_type TEXT NOT NULL CHECK (artifact_type IN ('formal_proof','program','dataset','research_material','other')),
  registered_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(project,page),
  FOREIGN KEY (project,page) REFERENCES pages(project,id),
  FOREIGN KEY (project,registered_by) REFERENCES sessions(project,id)
);
--> statement-breakpoint
CREATE INDEX artifacts_project_number ON artifacts(project,number);
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN origin TEXT NOT NULL DEFAULT 'legacy_unknown'
  CHECK (origin IN ('legacy_unknown','user_directive','agent_proposal','agent_report','system_notice'));
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN original_text TEXT;
--> statement-breakpoint
ALTER TABLE messages ADD COLUMN summary TEXT;
--> statement-breakpoint
CREATE TABLE message_receipts (
  project TEXT NOT NULL,
  message_id TEXT NOT NULL,
  actor TEXT NOT NULL,
  retrieved_at TEXT NOT NULL,
  acknowledged_at TEXT,
  PRIMARY KEY(project,message_id,actor),
  FOREIGN KEY(project,message_id) REFERENCES messages(project,id),
  FOREIGN KEY(project,actor) REFERENCES sessions(project,id)
);
--> statement-breakpoint
CREATE INDEX message_receipts_actor_time ON message_receipts(project,actor,retrieved_at);
