-- Remove dados legados do MoodleMat (plataforma descontinuada), banners antigos do Teams e ruídos antigos do SIGAA
DELETE FROM courses WHERE platform = 'moodlemat';
DELETE FROM feed_items WHERE platform = 'moodlemat';

DELETE FROM courses
WHERE platform = 'teams'
  AND (
    name LIKE '%language%'
    OR name LIKE '%restart%'
    OR name LIKE '%notifica%'
    OR name LIKE '%announcement%'
    OR name LIKE '%join or create%'
    OR name LIKE '%classes%'
    OR name LIKE '%equipes%'
    OR name = 'TEAMS'
  );

DELETE FROM feed_items
WHERE platform = 'teams'
  AND (
    title LIKE '%desktop notifications%'
    OR title LIKE '%Apply and restart%'
    OR title LIKE '%Stay in the know%'
    OR title LIKE '%restart for change language%'
    OR content LIKE '%Stay in the know%'
    OR title LIKE '%Aviso: OAC Prof Ricardo Jacobi%'
  );

DELETE FROM feed_items
WHERE platform = 'teams'
  AND id LIKE 'teams-dom-%'
  AND EXISTS (
    SELECT 1 FROM feed_items api
    WHERE api.platform = 'teams'
      AND api.id LIKE 'teams-post-%'
      AND LOWER(api.course_name) = LOWER(feed_items.course_name)
  );

DELETE FROM feed_items
WHERE platform = 'teams'
  AND rowid NOT IN (
    SELECT MIN(rowid)
    FROM feed_items
    WHERE platform = 'teams'
    GROUP BY LOWER(course_name), LOWER(title), SUBSTR(created_at, 1, 16)
  );

DELETE FROM feed_items
WHERE platform = 'sigaa'
  AND (title LIKE '%SimpleTogglePanelManager%' OR content LIKE '%SimpleTogglePanelManager%');
