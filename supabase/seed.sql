-- PPGA local-stack seed (applied by `supabase db reset` after the migrations):
-- the PRIVATE submissions bucket. Bucket creation does not ride a versioned
-- migration (`insert into storage.buckets` is not a supported provisioning
-- path there and would break re-runs); the storage RLS policies live in
-- 20260926001000_practical_missions_submissions.sql. Hosted environments
-- create this bucket once in the dashboard with the same id + private flag.
insert into storage.buckets (id, name, public)
values ('ppg-submissions', 'ppg-submissions', false)
on conflict (id) do nothing;

-- Learning Arcade local-only D7 bypass: migrations seed all nine roster games
-- as `draft` so applying migrations never exposes unreviewed content. Local
-- development and seam/UI tests need playable games after `supabase db reset`;
-- production publication requires a separate owner-approved migration or
-- admin step after D7/D8/D9 sign-off.
update public.ppg_games
   set publication_state = 'published', updated_at = now()
 where game_key in (
   'chapter-01-slide-storyline',
   'chapter-02-storyboard-builder',
   'chapter-03-ribbon-rush',
   'chapter-04-text-doctor',
   'chapter-05-object-fixer',
   'chapter-06-chart-match',
   'chapter-07-diagram-detective',
   'chapter-08-timing-director',
   'chapter-09-presentation-day'
 );
