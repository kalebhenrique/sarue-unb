ALTER TABLE courses ADD COLUMN documents TEXT;

ALTER TABLE feed_items ADD COLUMN semester TEXT;
ALTER TABLE feed_items ADD COLUMN manually_unarchived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE feed_items ADD COLUMN attachments TEXT;

CREATE TABLE IF NOT EXISTS course_document_notifications (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  course_code TEXT NOT NULL,
  course_name TEXT NOT NULL,
  turma_id TEXT NOT NULL,
  sigaa_id TEXT,
  document_id TEXT NOT NULL,
  document_title TEXT NOT NULL,
  topic_title TEXT,
  detected_at TEXT NOT NULL,
  dismissed INTEGER NOT NULL DEFAULT 0
);
