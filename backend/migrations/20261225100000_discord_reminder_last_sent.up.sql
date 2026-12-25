-- Date of the last delivered digest, so a restart neither skips nor repeats it.
ALTER TABLE discord_reminder_configs ADD COLUMN last_sent_on DATE;
