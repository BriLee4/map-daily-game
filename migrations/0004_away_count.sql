-- Lockdown quizzes: how many times each student left the quiz tab / full screen.
ALTER TABLE game_players ADD COLUMN away_count INTEGER NOT NULL DEFAULT 0;
