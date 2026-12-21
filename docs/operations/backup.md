# Production backup

The Supabase free plan does not include automated backups. PPGA takes a
logical snapshot through the Supabase Management API and keeps it on the local
machine, outside the repository (the repository is public, so backup data
must never be committed or uploaded as a public artifact).

## Run it

Confirm the project ref in the Supabase dashboard or Vercel Production scope
before each release backup; never trust a remembered ref.

```bash
node scripts/backup-production.mjs <project-ref>
# or:
PPGA_PROJECT_REF=<project-ref> npm run backup
```

The script has a built-in fallback ref so the installed daily timer keeps
working, and plain `npm run backup` uses it. Pass the confirmed ref explicitly
for release backups; the fallback is not a substitute for the dashboard check.

Credentials come from `SUPABASE_ACCESS_TOKEN` or `~/.supabase/access-token`
(`npx supabase login` writes the latter). Each run writes:

- every `public` table as JSON
- `auth_users.json` and `auth_identities.json` (login accounts; sensitive)
- `migrations.json` (applied migration history)
- `manifest.json` with row counts, sizes and SHA-256 checksums

Files go to `~/ppga-backups/auto/<timestamp>/` with mode `700`/`600`. The
newest 14 snapshots are kept (`PPGA_BACKUP_KEEP` changes this).

## Schedule it

```bash
scripts/install-backup-timer.sh        # daily at 03:30, systemd user timer
scripts/install-backup-timer.sh 04:15  # or another time
```

The installer copies `scripts/backup-production.mjs` into
`~/.local/share/ppga-backup/` (mode `700`/`600`) so the timer does not depend
on any git checkout or worktree staying on disk. Re-run the installer after
changing the script. The timer is `Persistent=true`, so a run missed while the
machine was off happens after the next start. Check it with:

```bash
systemctl --user list-timers ppga-backup.timer
journalctl --user -u ppga-backup.service -n 20
```

## Restore drill

1. Pick a snapshot directory and check `manifest.json` row counts.
2. For a restore of application data into a fresh database, apply every
   migration in `supabase/migrations/` in order (the migration list in the
   snapshot records the version that was live).
3. Re-import `public` tables in foreign-key order (courses, skill domains,
   modules, lessons, steps/options, badges, then learner data), then the auth
   accounts if needed. Keep the restored files mode `600` and delete temporary
   copies after the drill.
4. Run `scripts/verify-production.sh` and the test suite against the restored
   environment.

Backups are only useful if they are tested: do one restore drill per term on
a local Supabase stack, never against production.
