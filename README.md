# SARAS Award Desk 2026 (TRLM)
Judge and admin web app for the 21st Regional SARAS Fair awards. GitHub Pages serves the app; Supabase holds all data.

This repository holds code only. Never commit names, marks, photos, passwords, backups or secret keys.

## Set up
1. Supabase (free plan): run `supabase/01` to `04` in order; deploy the `admin-users` function.
2. Authentication > turn **off** public sign-ups.
3. Create the first admin: Authentication > Add user `admin@saras.invalid` with a strong password, then run
   `insert into profiles(user_id,login_id,display_name,role) select id,'admin','Administrator','admin' from auth.users where email='admin@saras.invalid';`
4. GitHub: Settings > Pages > Source = GitHub Actions. Settings > Variables: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (the publishable key, never the service key).
5. Admin URL is the app URL followed by `#/admin`.

## Test
`bash test/run.sh` (local PostgreSQL 16) checks the calculations and access rules.

## Rollback
Revert the commit and push; the previous app is redeployed. Data is not affected.
