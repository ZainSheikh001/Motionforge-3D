-- 015: one account per email address, whatever the letter case (QA defect D-7).
-- The app now stores and looks up emails lower-cased and trimmed; this index makes the
-- database enforce it. If accounts that differ only in case already exist, the migration
-- stops and lists them (nothing is deleted or merged — resolve them by hand first).
-- Checked on Supabase 2026-10-17: 28 users, 0 mixed-case emails, 0 case duplicates.
DO $$
DECLARE
  dup text;
BEGIN
  SELECT string_agg(e || ' ×' || n, ', ') INTO dup
  FROM (SELECT lower(trim(email)) AS e, count(*) AS n FROM public.users GROUP BY 1 HAVING count(*) > 1) d;
  IF dup IS NOT NULL THEN
    RAISE EXCEPTION 'Case-duplicate accounts exist, resolve them first: %', dup;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_key ON public.users (lower(email));
