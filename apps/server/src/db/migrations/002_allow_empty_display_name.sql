-- Migration 002: Allow empty display_name during onboarding
-- User sets their name after verification, so it starts empty.

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_display_name_check;
ALTER TABLE users ADD CONSTRAINT users_display_name_check
  CHECK (char_length(display_name) <= 64);
