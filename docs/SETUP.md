# One-time setup

## 1. GitHub ✓

Done: personal account `abarron87` is logged in, and this folder is set to commit and push as it (`git config --local`). Your professional account `alexfips18` is still logged in; `gh auth switch` flips which one is active for other projects.

## 2. Supabase

You do the account bits; Claude does the database.

1. Create a free project at supabase.com (any name, e.g. `vietnamese-challenge`). Save the database password it generates in your password manager. Nothing here needs it.
2. Fill in `.env.local` (already created from `.env.example`, and git-ignored):
   - `SUPABASE_PROJECT_REF`: Project Settings → General → **Project ID**.
   - `SUPABASE_ACCESS_TOKEN`: supabase.com/dashboard/account/tokens → **Generate new token**. This lets Claude create tables and configure sign-in for you. It has full access to your Supabase account, so it only ever lives in `.env.local`.
   - `APP_EMAIL`: the email you'll sign in with.
3. Tell Claude. It runs `node scripts/supabase-setup.mjs`, which:
   - creates the tables with per-user security,
   - turns on passwordless sign-in (6-digit code by email) and turns off public sign-ups,
   - creates your account for `APP_EMAIL`,
   - writes the URL and publishable key into `.env.local` and generates `js/config.js`.

Notes:
- Supabase's built-in email sender is limited to a few emails per hour. That's plenty: you stay signed in on each device, so you'll only need a code when you set up a device.
- Free projects go to sleep after 7 days with no use. Daily practice keeps it awake; if it does sleep, there's a **Restore** button in the dashboard and your data is kept.
