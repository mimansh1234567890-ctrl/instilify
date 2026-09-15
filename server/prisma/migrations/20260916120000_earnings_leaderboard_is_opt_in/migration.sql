-- The earnings leaderboard named creators and printed their exact lifetime
-- earnings. No setting granted that; it ranked every wallet and joined the
-- names on. This is the setting, and it starts off for everyone, including
-- accounts that already have a preference row — nobody has been asked yet.
ALTER TABLE "PrivacyPreference" ADD COLUMN "showEarnings" BOOLEAN NOT NULL DEFAULT false;
