CREATE INDEX IF NOT EXISTS idx_feed_items_hidden_created
  ON feed_items(is_hidden, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_courses_platform_name
  ON courses(platform, name);

CREATE INDEX IF NOT EXISTS idx_saved_grades_semester_updated
  ON saved_grades(semester, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_doc_notifications_dismissed_detected
  ON course_document_notifications(dismissed, detected_at DESC);

CREATE INDEX IF NOT EXISTS idx_doc_notifications_course_id
  ON course_document_notifications(course_id);

CREATE INDEX IF NOT EXISTS idx_user_calendar_events_date_start
  ON user_calendar_events(date, start_time);
