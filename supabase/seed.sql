-- PPGA local-stack seed (applied by `supabase db reset` after the migrations):
-- the PRIVATE submissions bucket. Bucket creation does not ride a versioned
-- migration (`insert into storage.buckets` is not a supported provisioning
-- path there and would break re-runs); the storage RLS policies live in
-- 20260926001000_practical_missions_submissions.sql. Hosted environments
-- create this bucket once in the dashboard with the same id + private flag.
insert into storage.buckets (id, name, public)
values ('ppg-submissions', 'ppg-submissions', false)
on conflict (id) do nothing;

-- Learning Arcade local-only D7 bypass: migrations seed the three games as
-- `draft` so applying migrations never exposes unreviewed content. Local
-- development and seam/UI tests need playable games after `supabase db reset`;
-- production publication requires a separate owner-approved migration or
-- admin step after D7/D8/D9 sign-off.
update public.ppg_games
   set publication_state = 'published', updated_at = now()
 where game_key in (
   'chapter-04-text-doctor',
   'chapter-06-chart-match',
   'chapter-08-timing-director'
 );
