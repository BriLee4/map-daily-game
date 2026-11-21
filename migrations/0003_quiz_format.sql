-- "live" (teacher-paced rounds) or "quiz" (students answer at their own pace).
ALTER TABLE games ADD COLUMN format TEXT NOT NULL DEFAULT 'live';
